package expo.modules.streamproxy

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** `Range: bytes=…` → bellek içi dilim (toExclusive). */
class RangeSlicerTest {

  @Test
  fun startingRange() {
    assertEquals(RangeSlicer.Slice(0, 100), RangeSlicer.resolve("bytes=0-99", 500))
  }

  @Test
  fun middleRange() {
    assertEquals(RangeSlicer.Slice(100, 200), RangeSlicer.resolve("bytes=100-199", 500))
  }

  @Test
  fun openEndedRangeGoesToEnd() {
    assertEquals(RangeSlicer.Slice(400, 500), RangeSlicer.resolve("bytes=400-", 500))
  }

  @Test
  fun endOfRangeIsClampedToBodySize() {
    assertEquals(RangeSlicer.Slice(450, 500), RangeSlicer.resolve("bytes=450-999", 500))
  }

  @Test
  fun suffixRangeReturnsLastBytes() {
    assertEquals(RangeSlicer.Slice(450, 500), RangeSlicer.resolve("bytes=-50", 500))
    // Gövdeden büyük sonek: baştan sona.
    assertEquals(RangeSlicer.Slice(0, 500), RangeSlicer.resolve("bytes=-9999", 500))
  }

  @Test
  fun rangeOutsideBodyIsEmptySlice() {
    val out = RangeSlicer.resolve("bytes=500-", 500)!!
    assertEquals(out.from, out.toExclusive)
    val far = RangeSlicer.resolve("bytes=900-1000", 500)!!
    assertEquals(far.from, far.toExclusive)
  }

  @Test
  fun missingOrInvalidHeaderMeansFullBody() {
    assertNull(RangeSlicer.resolve(null, 500))
    assertNull(RangeSlicer.resolve("", 500))
    assertNull(RangeSlicer.resolve("items=0-10", 500))
    assertNull(RangeSlicer.resolve("bytes=abc-def", 500))
    // Çoklu aralık desteklenmez → tüm gövde.
    assertNull(RangeSlicer.resolve("bytes=0-99, 200-299", 500))
    // Ters aralık geçersiz → tüm gövde.
    assertNull(RangeSlicer.resolve("bytes=300-100", 500))
    // Boyut bilinmiyorsa dilimlenmez.
    assertNull(RangeSlicer.resolve("bytes=0-99", 0))
  }
}
