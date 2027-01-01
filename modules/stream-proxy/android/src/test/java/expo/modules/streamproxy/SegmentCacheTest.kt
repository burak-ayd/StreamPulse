package expo.modules.streamproxy

import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Segment belleği: LRU + bellek sınırı + bayatlama + uçuştaki isteği birleştirme. */
class SegmentCacheTest {

  /** Sahte saat: tüm çağrılara `now` elle verilir; ön okuma senkron executor'da koşar. */
  private fun cache(
    maxBytes: Long = 10,
    ttlMs: Long = 1_000,
    executor: Executor = Executor { it.run() },
    fetch: (String) -> ByteArray?,
  ) = SegmentCache(
    maxBytes = maxBytes,
    ttlMs = ttlMs,
    sizeOf = { it.size.toLong() },
    fetch = fetch,
    executor = executor,
  )

  @Test
  fun loadStoresAndSecondLoadSkipsFetch() {
    val calls = AtomicInteger(0)
    val c = cache(maxBytes = 1024, fetch = { calls.incrementAndGet(); byteArrayOf(1, 2, 3) })
    assertArrayEquals(byteArrayOf(1, 2, 3), c.load("seg", 0))
    assertArrayEquals(byteArrayOf(1, 2, 3), c.load("seg", 500))
    assertEquals(1, calls.get())
    assertEquals(3L, c.bytesCached())
    assertEquals(1, c.size())
  }

  @Test
  fun evictsLeastRecentlyUsedWhenBudgetExceeded() {
    val c = cache(maxBytes = 10, fetch = { ByteArray(4) })
    c.load("a", 0)
    c.load("b", 0)
    c.peek("a", 0) // "a" az önce kullanıldı → en eski artık "b"
    c.load("c", 0) // 12 bayt > 10 → "b" silinir
    assertNull(c.peek("b", 0))
    assertNotNull(c.peek("a", 0))
    assertNotNull(c.peek("c", 0))
    assertEquals(8L, c.bytesCached())
    assertEquals(2, c.size())
  }

  @Test
  fun oversizedValueIsReturnedButNotCached() {
    val c = cache(maxBytes = 10, fetch = { ByteArray(11) { 5 } })
    val value = c.load("big", 0)
    assertEquals(11, value?.size)
    assertEquals(0L, c.bytesCached())
    assertEquals(0, c.size())
  }

  @Test
  fun staleEntryIsNotServedAndTrimRemovesIt() {
    val c = cache(maxBytes = 1024, ttlMs = 1_000, fetch = { byteArrayOf(1) })
    c.load("eski", 0)
    c.load("yeni", 500)
    assertEquals(2, c.size())

    // Tam sınırda (yaş == 1000 ms) hâlâ taze; 1001 ms bayat.
    assertNotNull(c.peek("yeni", 1_500))
    c.trim(1_500) // "eski" 1500 ms yaşında → silinir; "yeni" 1000 ms → kalır
    assertEquals(1, c.size())
    assertEquals(1L, c.bytesCached())
    assertNotNull(c.peek("yeni", 1_500))
    assertNull(c.peek("yeni", 1_501))
    assertEquals(0, c.size())
    assertEquals(0L, c.bytesCached())
  }

  @Test
  fun failedFetchIsNotCachedAndIsRetried() {
    val calls = AtomicInteger(0)
    val c = cache(fetch = { calls.incrementAndGet(); null })
    assertNull(c.load("seg", 0))
    assertEquals(0, c.size())
    assertNull(c.load("seg", 10))
    assertEquals(2, calls.get())
  }

  @Test
  fun prefetchWarmsCacheSoNextLoadSkipsFetch() {
    val calls = AtomicInteger(0)
    val c = cache(fetch = { calls.incrementAndGet(); byteArrayOf(4, 5) })
    c.prefetch("seg", 0)
    assertEquals(1, calls.get())
    assertNotNull(c.peek("seg", 100))
    c.load("seg", 200)
    assertEquals(1, calls.get())
    c.prefetch("seg", 300) // taze olan atlanır
    assertEquals(1, calls.get())
  }

  @Test
  fun inFlightFetchIsSharedBetweenCallers() {
    val started = CountDownLatch(1)
    val release = CountDownLatch(1)
    val calls = AtomicInteger(0)
    val c = SegmentCache(
      maxBytes = 1024,
      ttlMs = 60_000,
      sizeOf = { it.size.toLong() },
      fetch = {
        calls.incrementAndGet()
        started.countDown()
        release.await(5, TimeUnit.SECONDS)
        byteArrayOf(7, 8, 9)
      },
      executor = Executor { it.run() },
    )
    val pool = Executors.newFixedThreadPool(2)
    try {
      val leader: Future<ByteArray?> = pool.submit(Callable { c.load("seg", 0) })
      assertTrue(started.await(5, TimeUnit.SECONDS))
      val follower: Future<ByteArray?> = pool.submit(Callable { c.load("seg", 0) })
      // Takipçinin uçuştaki Future'a bağlanması için kısa bekleme.
      Thread.sleep(150)
      release.countDown()
      assertArrayEquals(byteArrayOf(7, 8, 9), leader.get(5, TimeUnit.SECONDS))
      assertArrayEquals(byteArrayOf(7, 8, 9), follower.get(5, TimeUnit.SECONDS))
      assertEquals(1, calls.get())
    } finally {
      pool.shutdownNow()
      c.close()
    }
  }
}
