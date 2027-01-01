package expo.modules.streamproxy

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ön okuma planı: istenen segmentten sonraki 2-3 segment. */
class ReadAheadTest {

  private fun segments(n: Int) = (1..n).map { "https://cdn.example.com/seg-$it.ts" }

  @Test
  fun nextForReturnsFollowingSegments() {
    val list = segments(10)
    val ra = ReadAhead(3)
    ra.note(list)
    assertEquals(listOf(list[3], list[4], list[5]), ra.nextFor(list[2]))
  }

  @Test
  fun nextForIsClampedAtPlaylistEnd() {
    val list = segments(5)
    val ra = ReadAhead(3)
    ra.note(list)
    assertEquals(listOf(list[4]), ra.nextFor(list[3]))
    assertEquals(emptyList<String>(), ra.nextFor(list[4]))
  }

  @Test
  fun unknownUrlGetsNothingAndNoteReplacesList() {
    val ra = ReadAhead(2)
    ra.note(segments(6))
    assertTrue(ra.contains("https://cdn.example.com/seg-1.ts"))
    assertEquals(emptyList<String>(), ra.nextFor("https://cdn.example.com/baska.ts"))

    ra.note(listOf("https://cdn.example.com/a.ts", "https://cdn.example.com/b.ts"))
    assertFalse(ra.contains("https://cdn.example.com/seg-1.ts"))
    assertEquals(listOf("https://cdn.example.com/b.ts"), ra.nextFor("https://cdn.example.com/a.ts"))
  }
}
