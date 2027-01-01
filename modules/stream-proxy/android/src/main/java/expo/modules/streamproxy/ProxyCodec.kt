package expo.modules.streamproxy

import java.io.ByteArrayOutputStream

/**
 * ── Saf kodlama yardımcıları ────────────────────────────────────
 *
 * base64url, başlık JSON'u ve başlık süzgeci. Android API'sine dokunmaz,
 * bu yüzden JVM birim testlerinde doğrudan çalışır.
 *
 * `java.util.Base64` bilinçli olarak kullanılmaz: API 26 öncesi cihazlarda
 * (minSdk daha düşük) yoktur; `android.util.Base64` ise JVM testinde stub'dır.
 */
object ProxyCodec {

  /** Vekile CDN'e taşınmasına izin verilen başlıklar (JS tarafındaki listeyle aynı). */
  val ALLOWED_HEADERS = listOf(
    "Referer",
    "User-Agent",
    "Cookie",
    "Origin",
    "Accept",
    "Accept-Language",
  )

  private const val ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

  /** Dolgusuz base64url (`=` yok, `+`/`/` yerine `-`/`_`): URL sorgusunda kaçış gerekmez. */
  fun b64urlEncode(bytes: ByteArray): String {
    val sb = StringBuilder((bytes.size * 4 + 2) / 3)
    var i = 0
    while (i < bytes.size) {
      val b0 = bytes[i].toInt() and 0xff
      val b1 = if (i + 1 < bytes.size) bytes[i + 1].toInt() and 0xff else -1
      val b2 = if (i + 2 < bytes.size) bytes[i + 2].toInt() and 0xff else -1
      sb.append(ALPHABET[b0 shr 2])
      sb.append(ALPHABET[((b0 and 3) shl 4) or (if (b1 >= 0) b1 shr 4 else 0)])
      if (b1 >= 0) sb.append(ALPHABET[((b1 and 15) shl 2) or (if (b2 >= 0) b2 shr 6 else 0)])
      if (b2 >= 0) sb.append(ALPHABET[b2 and 63])
      i += 3
    }
    return sb.toString()
  }

  /** Geçersiz karakter/uzunluk → `null` (bozuk `u` parametresi isteği çökertmesin). */
  fun b64urlDecode(text: String): ByteArray? {
    val out = ByteArrayOutputStream(text.length * 3 / 4 + 3)
    var acc = 0
    var bits = 0
    for (ch in text) {
      if (ch == '=') break
      val v = when (ch) {
        in 'A'..'Z' -> ch - 'A'
        in 'a'..'z' -> ch - 'a' + 26
        in '0'..'9' -> ch - '0' + 52
        '-' -> 62
        '_' -> 63
        else -> return null
      }
      acc = (acc shl 6) or v
      bits += 6
      if (bits >= 8) {
        bits -= 8
        out.write((acc shr bits) and 0xff)
      }
    }
    // 6 artık bit base64'te olamaz (uzunluk mod 4 == 1).
    if (bits == 6) return null
    return out.toByteArray()
  }

  fun b64urlEncodeText(text: String): String = b64urlEncode(text.toByteArray(Charsets.UTF_8))

  fun b64urlDecodeText(text: String): String? = b64urlDecode(text)?.toString(Charsets.UTF_8)

  /**
   * `h` parametresini (base64url → JSON nesnesi) başlık sözlüğüne çevirir.
   * Yalnız [ALLOWED_HEADERS] içindekiler alınır; `Host`, `Range`, `Connection`
   * gibi başlıklar istemciden CDN'e asla geçmez.
   */
  fun headersFromParam(param: String?): Map<String, String> {
    if (param.isNullOrEmpty()) return emptyMap()
    val json = b64urlDecodeText(param) ?: return emptyMap()
    return parseHeaders(json)
  }

  /**
   * Düz JSON nesnesi (`{"Ad":"değer"}`) ayrıştırır. Bilinmeyen başlıklar atılır,
   * tanınmayan sözdiziminde elde edilen kısımla döner (istek çökmez).
   * `org.json` kullanılmaz: JVM birim testinde stub'dır.
   */
  fun parseHeaders(json: String?): Map<String, String> {
    val out = LinkedHashMap<String, String>()
    if (json.isNullOrBlank()) return out
    val n = json.length
    var i = 0

    fun skipWs() {
      while (i < n && json[i].isWhitespace()) i++
    }

    fun readString(): String? {
      if (i >= n || json[i] != '"') return null
      i++
      val sb = StringBuilder()
      while (i < n) {
        when (val c = json[i++]) {
          '"' -> return sb.toString()
          '\\' -> {
            if (i >= n) return null
            when (val e = json[i++]) {
              '"', '\\', '/' -> sb.append(e)
              'n' -> sb.append('\n')
              'r' -> sb.append('\r')
              't' -> sb.append('\t')
              'b' -> sb.append('\b')
              'f' -> sb.append('\u000C')
              'u' -> {
                if (i + 4 > n) return null
                val code = json.substring(i, i + 4).toIntOrNull(16) ?: return null
                sb.append(code.toChar())
                i += 4
              }
              else -> return null
            }
          }
          else -> sb.append(c)
        }
      }
      return null
    }

    skipWs()
    if (i >= n || json[i] != '{') return out
    i++
    while (i < n) {
      skipWs()
      if (i >= n) break
      if (json[i] == '}' || json[i] == ',') {
        i++
        continue
      }
      val key = readString() ?: break
      skipWs()
      if (i >= n || json[i] != ':') break
      i++
      skipWs()
      val value = readString() ?: break
      val name = canonicalHeader(key)
      if (name != null) out[name] = value
      skipWs()
    }
    return out
  }

  /** Büyük/küçük harf duyarsız izinli başlık adı; izinli değilse `null`. */
  fun canonicalHeader(name: String): String? =
    ALLOWED_HEADERS.firstOrNull { it.equals(name, ignoreCase = true) }
}
