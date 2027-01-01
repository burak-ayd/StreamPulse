package expo.modules.streamproxy

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * ── StreamProxy ─────────────────────────────────────────────────
 *
 * JS köprüsü: `start()` → dinlenen port (Int), `stop()`, `isRunning()` → Boolean.
 * Vekil `127.0.0.1:47800-47820` aralığında ilk boş portu dinler; hepsi doluysa
 * `start()` reddeder ve JS bayrağı otomatik kapanır (çağıran doğrudan CDN'e düşer).
 *
 * ⚠️ Sunucu tek örnektir ve companion'da tutulur: JS bağlamı yenilenince (OTA,
 * Fast Refresh) modül yeniden kurulur; ikinci bir sunucu aynı portu bulamaz ya da
 * eski soketi sızdırır.
 */
class StreamProxyModule : Module() {

  companion object {
    private val lock = Any()

    @Volatile
    private var server: StreamProxyServer? = null

    private fun shared(): StreamProxyServer = synchronized(lock) {
      server ?: StreamProxyServer().also { server = it }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("StreamProxy")

    // Soket bağlama kısa bir iş; yine de async: JS thread'i beklemesin.
    AsyncFunction("start") { promise: Promise ->
      try {
        promise.resolve(shared().start())
      } catch (e: Exception) {
        promise.reject("ERR_STREAM_PROXY_START", e.message ?: "vekil baslatilamadi", e)
      }
    }

    AsyncFunction("stop") { promise: Promise ->
      try {
        server?.stop()
        promise.resolve(null)
      } catch (e: Exception) {
        promise.reject("ERR_STREAM_PROXY_STOP", e.message ?: "vekil durdurulamadi", e)
      }
    }

    Function("isRunning") { server?.isRunning == true }
  }
}
