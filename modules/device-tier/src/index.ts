/**
 * ── device-tier ───────────────────────────────────────────────
 *
 * Cihazın kaba sınıfı (`phone` | `tv` | `tvstick`) ve donanım ipuçları.
 * Native taraf: android/…/DeviceTierModule.kt (izin gerektirmez).
 *
 * ⚠️ Bu modül Android'e özeldir; diğer platformlarda `nativeDeviceInfo()`
 * `null` döner ve çağıran (`src/utils/deviceTier.js`) Platform fallback'ine düşer.
 */
import { requireOptionalNativeModule } from "expo-modules-core";

const DeviceTier = requireOptionalNativeModule("DeviceTier");

export type DeviceInfo = {
	/** "phone" | "tv" | "tvstick" */
	tier: string;
	isTv: boolean;
	isLowRam: boolean;
	/** ActivityManager.memoryClass (MB); bilinmiyorsa 0. */
	memoryClassMb: number;
	/** H.264 çözücülerin en büyük desteklediği yükseklik; bilinmiyorsa 0 = sınır yok. */
	maxDecodeHeight: number;
	cores: number;
};

/** Native bilgi; modül yoksa veya çağrı hata verirse `null`. */
export function nativeDeviceInfo(): DeviceInfo | null {
	if (!DeviceTier) return null;
	try {
		return DeviceTier.getInfo() as DeviceInfo;
	} catch {
		return null;
	}
}
