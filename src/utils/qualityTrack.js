/*
 * Kalite seçimi → react-native-video `selectedVideoTrack` prop eşlemesi.
 *
 * Saf modül (RN import etmez): node testinde doğrudan çağrılır.
 *
 * ⚠️ `resolution` değeri YÜKSEKLİKTİR (px), çözünürlük metni değil:
 * native `setSelectedTrack` video dalı `ReactBridgeUtils.safeParseInt(value)`
 * sonucunu `format.height` ile karşılaştırır (ReactExoplayerView.java:2346-2357).
 * "720p" veya "1280x720" eşleşmez.
 *
 * shortcut: aynı yükseklikte birden çok varyant varsa native ilki seçer;
 * gerekirse `index` tipine geç (ReactExoplayerView.java:2334-2345).
 */

/** Varyantın yüksekliği (px); çözülemezse null. "1280x720" → 720 */
export function variantHeight(variant) {
	const parts = String(variant?.resolution || "").split("x");
	if (parts.length < 2) return null;
	const h = Number(parts[1]);
	return Number.isFinite(h) && h > 0 ? h : null;
}

/** En yüksek bitrate'li varyant (yoksa null). */
export function highestVariant(variants) {
	const list = Array.isArray(variants) ? variants : [];
	if (list.length === 0) return null;
	return list.reduce((a, b) =>
		Number(b?.bandwidth || 0) > Number(a?.bandwidth || 0) ? b : a,
	);
}

/**
 * Seçili kaliteyi `selectedVideoTrack` prop'una çevirir.
 *
 * @param {string|null} selectedVariantId  `variant.id`, null = "Otomatik"
 * @param {Array} variants  HLS master varyantları ({id, resolution, bandwidth})
 * @param {{live?: boolean}} [opts]  Canlıda "Otomatik" = gerçek ABR;
 *        VOD'da "Otomatik" = en yüksek kalite (eski davranış korunur).
 * @returns {{type: "resolution"|"auto", value?: string}}
 */
export function qualityTrackFor(
	selectedVariantId,
	variants,
	{ live = false } = {},
) {
	const list = Array.isArray(variants) ? variants : [];
	if (list.length === 0) return { type: "auto" };
	const hedef =
		selectedVariantId == null
			? live
				? null
				: highestVariant(list)
			: list.find((v) => v?.id === selectedVariantId) || null;
	const height = variantHeight(hedef);
	return height
		? { type: "resolution", value: String(height) }
		: { type: "auto" };
}
