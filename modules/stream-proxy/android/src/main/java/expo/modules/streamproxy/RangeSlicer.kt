package expo.modules.streamproxy

/**
 * ── `Range: bytes=...` çözümü (saf) ────────────────────────────
 *
 * Segment RAM'den sunulurken istenen aralık bellekteki gövdeden dilimlenir.
 * Aralık `toExclusive` (hariç) tutulur: `subarray`/`copyOfRange` ile birebir uyar.
 */
object RangeSlicer {

  data class Slice(val from: Int, val toExclusive: Int)

  /**
   * Başlığı [total] baytlık gövdeye göre çözer.
   *
   * - `null` → başlık yok / anlaşılmadı / çoklu aralık: tüm gövde (200) verilir.
   * - `from == toExclusive` → aralık karşılanamaz (çağıran 416 döner).
   * - Sondaki aralık (`bytes=-N`) ve taşan uçlar kırpılır (`bytes=400-999` → sona kadar).
   */
  fun resolve(header: String?, total: Int): Slice? {
    if (header.isNullOrBlank() || total <= 0) return null
    val h = header.trim()
    if (!h.startsWith("bytes=", ignoreCase = true)) return null
    val spec = h.substring(6).trim()
    if (spec.contains(",")) return null
    val dash = spec.indexOf('-')
    if (dash < 0) return null
    val a = spec.substring(0, dash).trim()
    val b = spec.substring(dash + 1).trim()
    val totalL = total.toLong()
    return try {
      if (a.isEmpty()) {
        val n = b.toLong()
        if (n <= 0) return Slice(total, total)
        Slice(maxOf(0L, totalL - n).toInt(), total)
      } else {
        val from = a.toLong()
        if (from < 0) return null
        // Aralık gövdenin dışında: boş dilim (çağıran 416 döner).
        if (from >= totalL) return Slice(total, total)
        val toInclusive = if (b.isEmpty()) totalL - 1 else b.toLong()
        if (toInclusive < from) return null
        Slice(from.toInt(), minOf(toInclusive + 1, totalL).toInt())
      }
    } catch (_: NumberFormatException) {
      null
    }
  }
}
