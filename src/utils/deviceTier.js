import { Platform } from "react-native";
import { nativeDeviceInfo } from "../../modules/device-tier/src";
import { fallbackTier } from "./deviceTierFallback";

/**
 * Cihaz sınıfı (`phone` | `tv` | `tvstick`) + donanım ipuçları.
 *
 * Değerler uygulama ömrü boyunca değişmez: native modül bir kez çağrılır,
 * sonuç önbellekte kalır (`getDeviceTierSync` senkron ve ucuzdur).
 * Modül yoksa (iOS, web, modülü içermeyen eski APK) `Platform.isTV`
 * yedeğine düşer.
 */

let cached = null;

/** Önbellekteki cihaz bilgisi; ilk çağrıda native'den okunur. */
export function getDeviceTierSync() {
	if (cached) return cached;
	const native = nativeDeviceInfo();
	cached =
		native && typeof native.tier === "string"
			? native
			: fallbackTier(Platform.isTV);
	return cached;
}

/**
 * Açılışta bir kez çağrılır: önbelleği doldurur ve logcat'e yazar
 * (`adb logcat -s ReactNativeJS` ile saha doğrulaması için).
 */
export function warmDeviceTier() {
	const info = getDeviceTierSync();
	console.log(
		`[cihaz] tier=${info.tier} tv=${info.isTv} lowRam=${info.isLowRam} memoryClassMb=${info.memoryClassMb} cores=${info.cores} maxDecodeHeight=${info.maxDecodeHeight}`,
	);
	return Promise.resolve(info);
}
