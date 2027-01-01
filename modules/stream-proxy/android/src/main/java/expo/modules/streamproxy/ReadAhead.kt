package expo.modules.streamproxy

/**
 * ── Ön okuma planı (saf) ────────────────────────────────────────
 *
 * Son çevrilen medya playlist'inin segment listesini tutar ve istenen
 * segmentin ardından hangi 2-3 segmentin önceden çekileceğini söyler.
 *
 * Tek liste: oynatıcı aynı anda tek medya listesi tüketir (tek oynatma yolu).
 * Yeni medya listesi çevrilince liste değişir; master playlist listeyi bozmaz
 * (sunucu yalnız medya listesinde `note` çağırır).
 */
class ReadAhead(private val count: Int = 3) {

  @Volatile
  private var segments: List<String> = emptyList()

  /** Mutlak CDN URL'leri, playlist sırasıyla. */
  fun note(segments: List<String>) {
    this.segments = segments
  }

  /** İstenen URL son medya listesinde bir segment mi? */
  fun contains(url: String): Boolean = segments.contains(url)

  /** İstenen segmentten sonra ön okunacak URL'ler (liste sonunda kırpılır). */
  fun nextFor(url: String): List<String> {
    val list = segments
    val i = list.indexOf(url)
    if (i < 0) return emptyList()
    val end = minOf(list.size, i + 1 + count)
    return list.subList(i + 1, end).toList()
  }

  fun clear() {
    segments = emptyList()
  }
}
