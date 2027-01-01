/**
 * Native modül yokken (iOS, web, eski APK) cihaz sınıfı yedeği.
 * React Native import ETMEZ: `node:test` ile doğrudan test edilir.
 */
export function fallbackTier(isTv) {
	const tv = Boolean(isTv);
	return {
		tier: tv ? "tv" : "phone",
		isTv: tv,
		isLowRam: false,
		memoryClassMb: 0,
		maxDecodeHeight: 0,
		cores: 0,
	};
}
