package expo.modules.devicetier

/**
 * Cihaz siniflandirmasi — Android API'sine dokunmayan saf mantik, bu yuzden
 * birim testte (JVM) dogrudan cagrilir.
 *
 * `tvstick`: TV + (low-RAM cihaz | memoryClass <= 192 MB | <= 4 cekirdek).
 * Esik degerler eski/ucuz TV box'larini ayirmak icin: 192 MB heap sinifi
 * Android'in "low memory" esigi, 4 cekirdek alti box'lar yazilim cozucuye
 * dusuyor.
 */
object DeviceTier {
  const val TVSTICK = "tvstick"
  const val TV = "tv"
  const val PHONE = "phone"

  const val LOW_MEMORY_MB = 192
  const val LOW_CORES = 4

  fun classify(isTv: Boolean, isLowRam: Boolean, memoryClassMb: Int, cores: Int): String = when {
    !isTv -> PHONE
    isLowRam || memoryClassMb <= LOW_MEMORY_MB || cores <= LOW_CORES -> TVSTICK
    else -> TV
  }
}
