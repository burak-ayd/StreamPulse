/*
 * Oynatıcı ayarlarının cihaz sınıfına bağlı varsayılanları — saf modül
 * (I/O ve RN import yok, `node:test` ile doğrudan test edilir).
 *
 * `storage.js` AsyncStorage import ettiği için node altında yüklenemez;
 * bu yüzden "kullanıcı dokunmadıysa ne olmalı" kararı burada durur.
 */

/** Zayıf cihaz (TV stick): performans modu varsayılan AÇIK. */
export function defaultPerformanceMode(tier) {
	return tier === "tvstick";
}

/**
 * Yerel vekil (Faz 4): varsayılan KAPALI (tüm sınıflar).
 *
 * ⚠️ Ölçüm (docs/olcum-sonuclari.md): TV stick'te aynı içerikte TTFF medyanı
 * vekil kapalı 1453 ms → açık 2126 ms (3'te 3 oturumda daha yavaş), rebufferMs
 * ise 1036 → 502 ms. Plan kuralı "regresyon varsa bayrak varsayılanı kapanır";
 * telefon/TV'de kazanç ölçülmedi. Ayar ekranından açılabilir.
 */
export function defaultLocalProxy(tier) {
	return false;
}

/**
 * Diskteki (ham) ayarları varsayılanlarla birleştirir.
 *
 * ⚠️ Kullanıcının kayıtlı değeri HER ZAMAN kazanır; tier yalnızca anahtar
 * hiç yoksa (`undefined`/`null`) devreye girer. `DEFAULT_PLAYER_SETTINGS`
 * localProxy'yi `true` taşıdığı için doğrudan `{...DEFAULT, ...stored}`
 * yapılsaydı tvstick'te kullanıcı hiç dokunmadan `true` görünürdü.
 *
 * @param {object} defaults  Statik varsayılanlar (`DEFAULT_PLAYER_SETTINGS`)
 * @param {object|null} stored  Diskteki ham kayıt
 * @param {string} tier  `tvstick` | `tv` | `phone`
 */
export function resolvePlayerSettings(defaults, stored, tier) {
	const raw = stored && typeof stored === "object" ? stored : {};
	return {
		...defaults,
		...raw,
		localProxy: raw.localProxy ?? defaultLocalProxy(tier),
		performanceMode: raw.performanceMode ?? defaultPerformanceMode(tier),
	};
}

/**
 * Görsel başlangıç kalitesi: tvstick ya da performans modu açıkken "low".
 * İki değerli motor (`imageQuality.js`) için de tek karar noktasıdır.
 */
export function initialQualityFor(tier, performanceMode = false) {
	return tier === "tvstick" || performanceMode === true ? "low" : "high";
}
