/**
 * ── stream-proxy ───────────────────────────────────────────────
 *
 * Yerel HLS vekili (127.0.0.1, 47800–47820): playlist'leri vekil URL'lerine
 * çevirir, segmentleri okuma-ahead ile RAM'de tutar ve `Range` isteklerini
 * bellekten dilimler. Native taraf: android/…/StreamProxyModule.kt.
 *
 * ⚠️ Bu modül Android'e özeldir; diğer platformlarda `nativeStreamProxy()`
 * `null` döner ve çağıran (`src/utils/streamProxy.js`) `isAvailable() === false`
 * ile doğrudan CDN yoluna düşer.
 */
import { requireOptionalNativeModule } from "expo-modules-core";

export type StreamProxyNative = {
	/** Dinlemeye başlar ve seçilen portu döner (zaten çalışıyorsa mevcut port). */
	start(): Promise<number>;
	stop(): Promise<void>;
	isRunning(): boolean;
};

const mod = requireOptionalNativeModule("StreamProxy") as {
	start(): Promise<number>;
	stop(): Promise<void>;
	isRunning(): boolean;
} | null;

let wrapper: StreamProxyNative | null | undefined;

/** Native modül sarmalayıcısı; modül yoksa `null` (iOS, web, modülü içermeyen eski APK). */
export function nativeStreamProxy(): StreamProxyNative | null {
	if (wrapper !== undefined) return wrapper;
	wrapper = mod
		? {
				start: () => mod.start(),
				stop: () => mod.stop(),
				isRunning: () => Boolean(mod.isRunning()),
			}
		: null;
	return wrapper;
}
