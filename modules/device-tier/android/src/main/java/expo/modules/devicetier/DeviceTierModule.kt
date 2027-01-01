package expo.modules.devicetier

import android.app.ActivityManager
import android.app.UiModeManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.media.MediaCodecList
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * ── DeviceTier ───────────────────────────────────────────────
 *
 * Cihazin kaba sinifini (`phone` | `tv` | `tvstick`) ve donanim ipuclarini
 * JS'e verir. Amac: zayif TV stick'lerde agir gorsel/oynatici ayarlarini
 * bastan kismak. Degerler uygulama omru boyunca degismez; JS tarafi bir kez
 * okuyup onbellege alir (`src/utils/deviceTier.js`).
 *
 * ⚠️ Hicbir izin gerektirmez, tum cagrilar salt okunur.
 * `maxDecodeHeight` hesaplanamazsa 0 doner (= sinir bilinmiyor, kisitlama yok).
 */
class DeviceTierModule : Module() {

  override fun definition() = ModuleDefinition {
    Name("DeviceTier")

    Function("getInfo") {
      val context = appContext.reactContext ?: return@Function emptyMap<String, Any>()

      // TV tespiti: UiMode TELEVISION veya Leanback donanim ozelligi.
      // Ikisi de olmadan TV'de calisan bir box "phone" gorunur.
      val uiMode = context.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
      val isTv = uiMode?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
        context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)

      val activityManager = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
      val isLowRam = activityManager?.isLowRamDevice == true
      val memoryClassMb = activityManager?.memoryClass ?: 0
      val cores = Runtime.getRuntime().availableProcessors()

      mapOf<String, Any>(
        "tier" to DeviceTier.classify(isTv, isLowRam, memoryClassMb, cores),
        "isTv" to isTv,
        "isLowRam" to isLowRam,
        "memoryClassMb" to memoryClassMb,
        "maxDecodeHeight" to maxDecodeHeight(),
        "cores" to cores
      )
    }
  }

  /**
   * AVC (H.264) cozuculerin destekledigi en buyuk yukseklik.
   * `getSupportedHeights()` API 21+; tek bir cozucu sorgulanamazsa atlanir,
   * liste tamamen okunamazsa 0 (= sinir yok).
   */
  private fun maxDecodeHeight(): Int {
    return try {
      var max = 0
      // REGULAR_CODECS: yazilim + donanim cozuculer (encoder'lar asagida elenir).
      for (info in MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos) {
        if (info.isEncoder || "video/avc" !in info.supportedTypes) continue
        try {
          val video = info.getCapabilitiesForType("video/avc").videoCapabilities ?: continue
          val heights = video.supportedHeights
          if (heights.upper > max) max = heights.upper
        } catch (_: Exception) {
          // Bu cozucu sorgulanamiyorsa atla; digerleri hala gecerli.
        }
      }
      max
    } catch (_: Throwable) {
      0
    }
  }
}
