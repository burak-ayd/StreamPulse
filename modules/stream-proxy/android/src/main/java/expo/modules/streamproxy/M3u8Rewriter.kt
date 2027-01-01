package expo.modules.streamproxy

import java.net.URI

/**
 * ── m3u8 → vekil URL'si çevirici (saf) ─────────────────────────
 *
 * Master ve medya playlist'lerindeki tüm URI'leri
 * `http://127.0.0.1:<port>/p?u=<b64url(url)>&h=<b64url(başlık json)>`
 * biçimine çevirir:
 *   - `#EXT-X-STREAM-INF` sonrasındaki varyant URI'leri ve segment satırları
 *     (satır `#` ile başlamıyorsa URI'dir),
 *   - `#EXT-X-KEY` / `#EXT-X-MAP` / `#EXT-X-MEDIA` satırlarındaki `URI="..."`
 *     özniteliği (satırın diğer öznitelikleri korunur).
 *
 * Ağ yok, Android yok: JVM testinde doğrudan çağrılır.
 */
object M3u8Rewriter {

  /** Çıktı: çevrilmiş metin, master mı, ve sırayla mutlak CDN URI'leri (ön okuma için). */
  data class Result(val text: String, val isMaster: Boolean, val uris: List<String>)

  private val URI_ATTR = Regex("URI=\"([^\"]*)\"")
  private val SCHEME = Regex("^[a-zA-Z][a-zA-Z0-9+.-]*:")

  /** `URI="..."` özniteliği taşıyan etiketler. */
  private val URI_ATTR_TAGS = listOf("#EXT-X-KEY", "#EXT-X-MAP", "#EXT-X-MEDIA")

  /** Vekil URL'si kurar; `h` parametresi zaten base64url kodludur (kaçış gerekmez). */
  fun proxyUrl(port: Int, target: String, hParam: String?): String {
    val u = ProxyCodec.b64urlEncodeText(target)
    val base = "http://127.0.0.1:$port/p?u=$u"
    return if (hParam.isNullOrEmpty()) base else "$base&h=$hParam"
  }

  /**
   * Playlist metnini çevirir.
   *
   * @param baseUrl playlist'in (redirect sonrası nihai) URL'si — göreli yolların tabanı
   * @param hParam isteğin `h` parametresi; çevrilen her URI'ye aynen taşınır
   */
  fun rewrite(playlist: String, baseUrl: String, port: Int, hParam: String?): Result {
    val out = ArrayList<String>()
    val uris = ArrayList<String>()
    var isMaster = false

    for (raw in playlist.split("\n")) {
      val line = raw.trimEnd('\r')
      val trimmed = line.trim()
      when {
        trimmed.isEmpty() -> out.add(line)

        trimmed.startsWith("#") -> {
          if (trimmed.startsWith("#EXT-X-STREAM-INF")) isMaster = true
          if (URI_ATTR_TAGS.any { isTag(trimmed, it) }) {
            out.add(
              URI_ATTR.replace(trimmed) { m ->
                val abs = resolveUri(baseUrl, m.groupValues[1]) ?: return@replace m.value
                "URI=\"${proxyUrl(port, abs, hParam)}\""
              }
            )
          } else {
            out.add(line)
          }
        }

        else -> {
          val abs = resolveUri(baseUrl, trimmed)
          if (abs == null) {
            out.add(line)
          } else {
            uris.add(abs)
            out.add(proxyUrl(port, abs, hParam))
          }
        }
      }
    }
    return Result(out.joinToString("\n"), isMaster, uris)
  }

  private fun isTag(line: String, tag: String): Boolean =
    line.startsWith(tag) && (line.length == tag.length || line[tag.length] == ':')

  /**
   * Göreli yolu [baseUrl] tabanına göre mutlaklaştırır. http(s) dışındaki
   * şemalar (`data:`, `skd://`, `file:`) vekile alınmaz → `null` (satır aynen kalır).
   */
  fun resolveUri(baseUrl: String, ref: String): String? {
    val r = ref.trim()
    if (r.isEmpty()) return null
    val scheme = SCHEME.find(r)?.value?.lowercase()
    if (scheme != null && scheme != "http:" && scheme != "https:") return null
    return try {
      val resolved = URI(baseUrl).resolve(r).toString()
      if (resolved.startsWith("http://") || resolved.startsWith("https://")) resolved else null
    } catch (_: Exception) {
      null
    }
  }
}
