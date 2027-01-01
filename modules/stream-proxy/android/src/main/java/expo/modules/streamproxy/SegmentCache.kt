package expo.modules.streamproxy

import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executor
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask
import java.util.concurrent.atomic.AtomicLong

/**
 * ── Segment belleği ─────────────────────────────────────────────
 *
 * Ön okuma (read-ahead) ile çekilen segmentleri RAM'de tutar:
 *   - **Sınır:** toplam [maxBytes] (varsayılan 24 MB). Sınır aşılırsa en eski
 *     erişilen (LRU) giriş atılır; tek başına sınırı aşan değer hiç saklanmaz.
 *   - **Yaş:** [ttlMs] (30 s) sonra giriş bayat sayılır ve okunmaz; [trim]
 *     bayatları siler.
 *   - **Uçuştaki isteği birleştirme:** aynı anahtar için indirme TEK kez yapılır;
 *     o sırada isteyen diğer thread'ler liderin `Future`'ını bekler ve aynı
 *     sonucu alır.
 *   - **Ön okuma:** [prefetch] tek thread'li executor'da çalışır, istek
 *     thread'ini bloke etmez.
 *
 * Zaman dışarıdan [now] parametresiyle gelir: testler sahte saatle yaş/sınır
 * davranışını deterministik doğrular, sunucu `System.currentTimeMillis()` geçirir.
 * Android API'sine dokunmaz → JVM testinde koşar.
 */
class SegmentCache<T : Any>(
  private val maxBytes: Long = 24L * 1024 * 1024,
  private val ttlMs: Long = 30_000L,
  private val sizeOf: (T) -> Long,
  private val fetch: (String) -> T?,
  private val executor: Executor = Executors.newSingleThreadExecutor { r ->
    Thread(r, "stream-proxy-prefetch").apply { isDaemon = true }
  },
) {

  private class Entry<T>(val value: T, val at: Long)

  // Erişim sıralı: baş = en eski erişilen (LRU adayı), kuyruk = en yeni.
  private val entries = object : LinkedHashMap<String, Entry<T>>(32, 0.75f, true) {}
  private val cachedBytes = AtomicLong(0L)
  private val inflight = ConcurrentHashMap<String, FutureTask<T?>>()

  /** Önbellekteki değer (bayat değilse); ağa çıkmaz. */
  fun peek(key: String, now: Long): T? = synchronized(entries) {
    val e = entries[key] ?: return null
    if (now - e.at > ttlMs) {
      entries.remove(key)
      cachedBytes.addAndGet(-sizeOf(e.value))
      return null
    }
    e.value
  }

  /** Önbellekte yoksa (veya bayatsa) getirir; aynı anahtar için tek indirme yapılır. */
  fun load(key: String, now: Long): T? {
    peek(key, now)?.let { return it }
    val mine = FutureTask { fetch(key) }
    val running = inflight.putIfAbsent(key, mine)
    if (running != null) {
      // Başka thread indiriyor: tek indirmeyi paylaş.
      return try {
        running.get()
      } catch (_: ExecutionException) {
        null
      } catch (_: InterruptedException) {
        Thread.currentThread().interrupt()
        null
      }
    }
    try {
      mine.run()
      val value = try {
        mine.get()
      } catch (_: Exception) {
        null
      }
      if (value != null) put(key, value, now)
      return value
    } finally {
      // Silme, önbelleğe yazmadan SONRA: araya giren thread ya Future'ı görür ya da değeri.
      inflight.remove(key, mine)
    }
  }

  /** Arka planda (tek thread) ısıtır; zaten taze olan anahtar atlanır. */
  fun prefetch(key: String, now: Long) {
    if (peek(key, now) != null) return
    try {
      executor.execute { load(key, now) }
    } catch (_: Exception) {
      // Executor kapandı (stop): ön okuma atlanır, oynatma etkilenmez.
    }
  }

  /** Bayatlamış girişleri siler. */
  fun trim(now: Long) {
    synchronized(entries) {
      val it = entries.entries.iterator()
      while (it.hasNext()) {
        val e = it.next().value
        if (now - e.at > ttlMs) {
          cachedBytes.addAndGet(-sizeOf(e.value))
          it.remove()
        }
      }
    }
  }

  fun bytesCached(): Long = cachedBytes.get()

  fun size(): Int = synchronized(entries) { entries.size }

  /** Ön okuma executor'ını kapatır (sunucu durunca). */
  fun close() {
    (executor as? ExecutorService)?.shutdownNow()
  }

  private fun put(key: String, value: T, now: Long) {
    val size = sizeOf(value)
    if (size <= 0 || size > maxBytes) return
    synchronized(entries) {
      entries.remove(key)?.let { cachedBytes.addAndGet(-sizeOf(it.value)) }
      entries[key] = Entry(value, now)
      cachedBytes.addAndGet(size)
      while (cachedBytes.get() > maxBytes && entries.isNotEmpty()) {
        val it = entries.entries.iterator()
        val eldest = it.next().value
        cachedBytes.addAndGet(-sizeOf(eldest.value))
        it.remove()
      }
    }
  }
}
