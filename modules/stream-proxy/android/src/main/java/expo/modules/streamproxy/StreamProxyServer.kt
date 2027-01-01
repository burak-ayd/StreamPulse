package expo.modules.streamproxy

import android.util.Log
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * ── Yerel HLS vekili (127.0.0.1) ────────────────────────────────
 *
 * Minimal HTTP/1.1 sunucusu: tek yol `GET /p?u=<base64url(url)>&h=<base64url(json)>`.
 *   - CDN istekleri `HttpURLConnection` ile (ek bağımlılık yok, OkHttp'ye bağımlı değil).
 *   - Playlist (yol `.m3u8` veya `Content-Type: …mpegurl`) ise metin indirilir,
 *     [M3u8Rewriter] ile vekil URL'lerine çevrilir.
 *   - Segmentler [SegmentCache] üzerinden sunulur (okuma-ahead + RAM + Range dilimleme);
 *     önbelleğe giremeyen her şey CDN'den doğrudan aktarılır.
 *   - Bilinmeyen yol → 404, CDN hatası → 502. Hiçbir hata isteği çökertmez.
 */
class StreamProxyServer {

  companion object {
    const val HOST = "127.0.0.1"
    const val PORT_FIRST = 47800
    const val PORT_LAST = 47820
    private const val TAG = "StreamProxy"
    private const val CACHE_BYTES = 24L * 1024 * 1024
    private const val PLAYLIST_MAX_BYTES = 4 * 1024 * 1024
    private const val HEAD_MAX_BYTES = 16 * 1024
  }

  private class Fetched(val contentType: String?, val data: ByteArray)

  private val lock = Any()

  @Volatile
  private var socket: ServerSocket? = null

  @Volatile
  private var clients: ExecutorService? = null

  @Volatile
  private var cache: SegmentCache<Fetched>? = null

  @Volatile
  private var accept: Thread? = null

  private val readAhead = ReadAhead(3)

  @Volatile
  var port: Int = 0
    private set

  val isRunning: Boolean
    get() = port != 0 && socket?.isClosed == false

  /** 47800–47820 arasında ilk boş portu bağlar; zaten çalışıyorsa mevcut portu döner. */
  fun start(): Int = synchronized(lock) {
    if (isRunning) return port
    var bound: ServerSocket? = null
    var chosen = 0
    for (p in PORT_FIRST..PORT_LAST) {
      val s = ServerSocket()
      try {
        s.reuseAddress = true
        s.bind(InetSocketAddress(InetAddress.getByName(HOST), p), 16)
        bound = s
        chosen = p
        break
      } catch (_: IOException) {
        // Port dolu: sıradaki.
        try {
          s.close()
        } catch (_: IOException) {
        }
      }
    }
    val srv = bound ?: throw IOException("$HOST:$PORT_FIRST-$PORT_LAST arasinda bos port yok")
    socket = srv
    port = chosen
    // Bağlantı başına bir thread: ExoPlayer birkaç eşzamanlı istek açabilir, önbellek
    // indirmeleri bu thread'lerde bekler (ön okuma kendi tek thread'inde).
    clients = Executors.newCachedThreadPool { r ->
      Thread(r, "stream-proxy-client").apply { isDaemon = true }
    }
    cache = SegmentCache<Fetched>(
      maxBytes = CACHE_BYTES,
      ttlMs = 30_000L,
      sizeOf = { it.data.size.toLong() },
      fetch = { key -> fetchSegment(key) },
    )
    readAhead.clear()
    accept = Thread({ acceptLoop(srv) }, "stream-proxy-accept").apply {
      isDaemon = true
      start()
    }
    Log.i(TAG, "vekil dinliyor: http://$HOST:$port/p")
    chosen
  }

  /** Soketi kapatır, thread'leri ve önbelleği bırakır. */
  fun stop() = synchronized(lock) {
    port = 0
    try {
      socket?.close()
    } catch (_: IOException) {
    }
    socket = null
    accept?.interrupt()
    accept = null
    clients?.shutdownNow()
    clients = null
    cache?.close()
    cache = null
    readAhead.clear()
    Unit
  }

  private fun acceptLoop(srv: ServerSocket) {
    while (!srv.isClosed) {
      val client = try {
        srv.accept()
      } catch (_: IOException) {
        if (srv.isClosed) break else continue
      }
      val pool = clients
      if (pool == null || pool.isShutdown) {
        closeQuietly(client)
        break
      }
      try {
        pool.execute { handle(client) }
      } catch (_: Exception) {
        closeQuietly(client)
      }
    }
  }

  private fun handle(client: Socket) {
    try {
      client.use { s ->
        s.soTimeout = 15_000
        val head = readHead(BufferedInputStream(s.getInputStream())) ?: return
        val out = s.getOutputStream()
        val lines = head.split("\r\n")
        val parts = lines[0].split(" ")
        if (parts.size < 2) return respondText(out, 400, "Bad Request")
        if (parts[0] != "GET") return respondText(out, 405, "Method Not Allowed")

        // İstemciden yalnız `Range` alınır; Host/Connection vb. CDN'e taşınmaz.
        var range: String? = null
        for (i in 1 until lines.size) {
          val line = lines[i]
          val c = line.indexOf(':')
          if (c <= 0) continue
          if (line.substring(0, c).trim().equals("Range", ignoreCase = true)) {
            range = line.substring(c + 1).trim()
          }
        }

        val target = parts[1]
        val q = target.indexOf('?')
        val path = if (q < 0) target else target.substring(0, q)
        val query = if (q < 0) "" else target.substring(q + 1)
        if (path == "/p") handleProxy(out, query, range)
        else respondText(out, 404, "Not Found")
      }
    } catch (e: Exception) {
      Log.w(TAG, "istek islenemedi: ${e.message}")
    }
  }

  private fun handleProxy(out: OutputStream, query: String, rangeHeader: String?) {
    val params = parseQuery(query)
    val target = params["u"]?.let { ProxyCodec.b64urlDecodeText(it) }
    if (target == null || !(target.startsWith("http://") || target.startsWith("https://"))) {
      return respondText(out, 400, "Bad Request")
    }
    val hParam = params["h"] ?: ""
    val now = System.currentTimeMillis()

    // 1) Son medya listesindeki bir segment: RAM'den sun (yoksa indir/birleştir).
    if (readAhead.contains(target)) {
      val fetched = cache?.load(keyOf(target, hParam), now)
      if (fetched != null) {
        serveFetched(out, fetched, rangeHeader)
        scheduleReadAhead(target, hParam, now)
        return
      }
      // İndirilemedi ya da 24 MB sınırını aştı: aşağıdaki doğrudan geçişe düşer.
    }

    // 2) Doğrudan CDN: playlist ise çevir, değilse gövdeyi aktar.
    val conn = open(target, ProxyCodec.headersFromParam(hParam), rangeHeader)
    if (conn == null) return respondText(out, 502, "Bad Gateway")
    try {
      val code = conn.responseCode
      if (code in 200..299 && looksLikePlaylist(target, conn.contentType)) {
        val text = conn.inputStream.use { readLimited(it, PLAYLIST_MAX_BYTES) }
          ?: return respondText(out, 502, "Bad Gateway")
        val res = M3u8Rewriter.rewrite(
          playlist = text.toString(Charsets.UTF_8),
          // Redirect sonrası nihai adres: göreli yolların tabanı bu olmalı.
          baseUrl = conn.url.toString(),
          port = port,
          hParam = hParam.ifEmpty { null },
        )
        // Master playlist segment listesini bozmaz; medya listesi yeniler.
        if (!res.isMaster) readAhead.note(res.uris)
        respond(out, 200, "OK", "application/vnd.apple.mpegurl", res.text.toByteArray(Charsets.UTF_8))
      } else {
        streamThrough(out, conn, code)
      }
    } finally {
      conn.disconnect()
    }
  }

  /** RAM'deki segmenti (istenirse `Range` dilimiyle) yanıtlar. */
  private fun serveFetched(out: OutputStream, fetched: Fetched, rangeHeader: String?) {
    val data = fetched.data
    val type = fetched.contentType ?: "application/octet-stream"
    val slice = RangeSlicer.resolve(rangeHeader, data.size)
    if (slice == null) return respond(out, 200, "OK", type, data)
    if (slice.from >= slice.toExclusive) {
      return respondText(out, 416, "Range Not Satisfiable", "Content-Range: bytes */${data.size}\r\n")
    }
    respond(
      out = out,
      code = 206,
      reason = "Partial Content",
      contentType = type,
      body = data,
      offset = slice.from,
      count = slice.toExclusive - slice.from,
      extraHeaders = "Content-Range: bytes ${slice.from}-${slice.toExclusive - 1}/${data.size}\r\n",
    )
  }

  /** Sonraki 2-3 segmenti arka planda ısıtır. */
  private fun scheduleReadAhead(target: String, hParam: String, now: Long) {
    val c = cache ?: return
    val next = readAhead.nextFor(target)
    if (next.isEmpty()) return
    c.trim(now)
    for (u in next) c.prefetch(keyOf(u, hParam), now)
  }

  /** Önbellek anahtarı: hedef URL + başlık parametresi (farklı başlık = farklı istek). */
  private fun keyOf(target: String, hParam: String): String = "$target\n$hParam"

  /** Segmenti belleğe indirir (tam gövde; `Range` yok). */
  private fun fetchSegment(key: String): Fetched? {
    val nl = key.indexOf('\n')
    val target = if (nl < 0) key else key.substring(0, nl)
    val hParam = if (nl < 0) "" else key.substring(nl + 1)
    val conn = open(target, ProxyCodec.headersFromParam(hParam), null) ?: return null
    return try {
      val code = conn.responseCode
      if (code != 200) {
        Log.w(TAG, "segment HTTP $code: $target")
        null
      } else {
        val data = conn.inputStream.use { readLimited(it, CACHE_BYTES.toInt()) }
        if (data == null) {
          Log.w(TAG, "segment 24 MB sinirini asti, onbellege alinmadi")
          null
        } else {
          Fetched(conn.contentType, data)
        }
      }
    } catch (e: Exception) {
      Log.w(TAG, "segment indirilemedi: ${e.message}")
      null
    } finally {
      conn.disconnect()
    }
  }

  private fun open(target: String, headers: Map<String, String>, rangeHeader: String?): HttpURLConnection? {
    return try {
      val conn = URL(target).openConnection() as? HttpURLConnection ?: return null
      conn.requestMethod = "GET"
      conn.connectTimeout = 15_000
      conn.readTimeout = 20_000
      conn.instanceFollowRedirects = true
      conn.useCaches = false
      // gzip istemeyiz: HttpURLConnection gövdeyi kendisi açmaz, ham bayt gelir.
      conn.setRequestProperty("Accept-Encoding", "identity")
      for ((k, v) in headers) conn.setRequestProperty(k, v)
      if (!rangeHeader.isNullOrBlank()) conn.setRequestProperty("Range", rangeHeader)
      conn.connect()
      conn
    } catch (e: Exception) {
      Log.w(TAG, "CDN baglantisi kurulamadi: ${e.message}")
      null
    }
  }

  /** CDN yanıtını (durum kodu + ilgili başlıklar + gövde) istemciye aktarır. */
  private fun streamThrough(out: OutputStream, conn: HttpURLConnection, code: Int) {
    val sb = StringBuilder("HTTP/1.1 $code ${reason(code)}\r\n")
    conn.contentType?.let { sb.append("Content-Type: $it\r\n") }
    conn.getHeaderField("Content-Length")?.let { sb.append("Content-Length: $it\r\n") }
    conn.getHeaderField("Content-Range")?.let { sb.append("Content-Range: $it\r\n") }
    sb.append("Accept-Ranges: bytes\r\nConnection: close\r\n\r\n")
    out.write(sb.toString().toByteArray(Charsets.US_ASCII))
    val body = if (code >= 400) conn.errorStream else conn.inputStream
    body?.use { copy(it, out) }
    out.flush()
  }

  private fun respond(
    out: OutputStream,
    code: Int,
    reason: String,
    contentType: String,
    body: ByteArray,
    offset: Int = 0,
    count: Int = body.size,
    extraHeaders: String = "",
  ) {
    val head = "HTTP/1.1 $code $reason\r\n" +
      "Content-Type: $contentType\r\n" +
      "Content-Length: $count\r\n" +
      "Accept-Ranges: bytes\r\n" +
      extraHeaders +
      "Connection: close\r\n\r\n"
    out.write(head.toByteArray(Charsets.US_ASCII))
    if (count > 0) out.write(body, offset, count)
    out.flush()
  }

  private fun respondText(out: OutputStream, code: Int, reason: String, extraHeaders: String = "") =
    respond(out, code, reason, "text/plain", ByteArray(0), extraHeaders = extraHeaders)

  private fun copy(input: InputStream, out: OutputStream) {
    val buf = ByteArray(64 * 1024)
    while (true) {
      val n = input.read(buf)
      if (n < 0) return
      out.write(buf, 0, n)
    }
  }

  private fun readLimited(input: InputStream, limit: Int): ByteArray? {
    val buf = ByteArrayOutputStream()
    val chunk = ByteArray(64 * 1024)
    while (true) {
      val n = input.read(chunk)
      if (n < 0) return buf.toByteArray()
      if (buf.size() + n > limit) return null
      buf.write(chunk, 0, n)
    }
  }

  /** İstek başlıklarını `\r\n\r\n` sonuna kadar okur. */
  private fun readHead(input: InputStream): String? {
    val buf = ByteArrayOutputStream()
    val end = byteArrayOf(13, 10, 13, 10)
    var matched = 0
    while (buf.size() < HEAD_MAX_BYTES) {
      val b = input.read()
      if (b < 0) break
      buf.write(b)
      matched = when {
        b.toByte() == end[matched] -> matched + 1
        b == 13 -> 1
        else -> 0
      }
      if (matched == 4) break
    }
    if (buf.size() == 0) return null
    return buf.toString("UTF-8")
  }

  private fun looksLikePlaylist(target: String, contentType: String?): Boolean =
    contentType?.contains("mpegurl", ignoreCase = true) == true || isPlaylistPath(target)

  private fun isPlaylistPath(target: String): Boolean =
    target.substringBefore('?').substringBefore('#').endsWith(".m3u8", ignoreCase = true)

  /** Sorgu parametreleri; değerler olduğu gibi kalır (base64url'de kaçış gerektiren karakter yok). */
  private fun parseQuery(query: String): Map<String, String> {
    val out = HashMap<String, String>()
    for (part in query.split("&")) {
      val eq = part.indexOf('=')
      if (eq <= 0) continue
      out[part.substring(0, eq)] = part.substring(eq + 1)
    }
    return out
  }

  private fun reason(code: Int): String = when (code) {
    200 -> "OK"
    206 -> "Partial Content"
    301 -> "Moved Permanently"
    302 -> "Found"
    304 -> "Not Modified"
    400 -> "Bad Request"
    403 -> "Forbidden"
    404 -> "Not Found"
    405 -> "Method Not Allowed"
    416 -> "Range Not Satisfiable"
    500 -> "Internal Server Error"
    502 -> "Bad Gateway"
    else -> "Status"
  }

  private fun closeQuietly(socket: Socket) {
    try {
      socket.close()
    } catch (_: IOException) {
    }
  }
}
