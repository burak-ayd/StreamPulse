package expo.modules.devicetier

import org.junit.Assert.assertEquals
import org.junit.Test

/** classify() tablo testleri — sinir degerleri: memory 192/193 MB, core 4/5. */
class DeviceTierTest {

  private fun classify(
    isTv: Boolean,
    isLowRam: Boolean = false,
    memoryClassMb: Int = 512,
    cores: Int = 8
  ) = DeviceTier.classify(isTv, isLowRam, memoryClassMb, cores)

  @Test
  fun phoneWhenNotTv() {
    // Guclu donanim bile olsa TV degilse phone.
    assertEquals(DeviceTier.PHONE, classify(isTv = false))
  }

  @Test
  fun phoneStaysPhoneWhenLowRam() {
    // lowRam siniflandirmasi yalnizca TV icin tvstick'e cevirir.
    assertEquals(
      DeviceTier.PHONE,
      classify(isTv = false, isLowRam = true, memoryClassMb = 96, cores = 2)
    )
  }

  @Test
  fun tvWhenStrongTv() {
    assertEquals(
      DeviceTier.TV,
      classify(isTv = true, memoryClassMb = 512, cores = 8)
    )
  }

  @Test
  fun tvWhenAtBoundaryJustAbove() {
    // 193 MB ve 5 cekirdek -> tvstick esiginin ustunde, tv.
    assertEquals(
      DeviceTier.TV,
      classify(isTv = true, memoryClassMb = 193, cores = 5)
    )
  }

  @Test
  fun tvstickWhenMemoryAtBoundary() {
    // 192 MB esigin kendisi -> tvstick.
    assertEquals(
      DeviceTier.TVSTICK,
      classify(isTv = true, memoryClassMb = 192, cores = 8)
    )
  }

  @Test
  fun tvstickWhenCoresAtBoundary() {
    // 4 cekirdek esigin kendisi -> tvstick.
    assertEquals(
      DeviceTier.TVSTICK,
      classify(isTv = true, memoryClassMb = 512, cores = 4)
    )
  }

  @Test
  fun tvstickWhenMemoryBelowBoundary() {
    assertEquals(
      DeviceTier.TVSTICK,
      classify(isTv = true, memoryClassMb = 128, cores = 8)
    )
  }

  @Test
  fun tvstickWhenAlwaysOnLowRamDevice() {
    // isLowRam tek basina yeter (memoryClass 512 ve 8 core olsa bile).
    assertEquals(
      DeviceTier.TVSTICK,
      classify(isTv = true, isLowRam = true, memoryClassMb = 512, cores = 8)
    )
  }
}
