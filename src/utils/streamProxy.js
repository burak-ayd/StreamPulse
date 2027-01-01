/**
 * ── Yerel vekil (native modül sarmalayıcısı) ────────────────────
 *
 * `modules/stream-proxy` (Android): 127.0.0.1 üzerinde çalışan vekil.
 *   - `startProxy()` bir kez başlatır, portu önbelleğe alır; hata/port yoksa `null`.
 *   - `proxyUrl(url, headers)` vekil URL'si kurar; port yoksa `null` → çağıran
 *     doğrudan CDN'e düşer (vekil hiçbir zaman oynatmayı bloke etmez).
 *   - iOS/web/eski APK: `isAvailable() === false`, `proxyUrl` her zaman `null`.
 *
 * Saf hesap `streamProxyCore.js` içinde (RN importu yok, node:test ile test edilir).
 */
import { Platform } from "react-native";
import { nativeStreamProxy } from "../../modules/stream-proxy/src";
import { buildProxyUrl, proxyAvailable } from "./streamProxyCore";

let cachedPort = null;
// Uçuştaki başlatma: eşzamanlı iki çağrı iki kez start() demesin.
let starting = null;

/** Vekil bu cihazda kullanılabilir mi (Android + native modül yüklü). */
export function isAvailable() {
	return proxyAvailable(Platform.OS, nativeStreamProxy() != null);
}

/**
 * Vekili başlatır ve portu döner (zaten çalışıyorsa önbellekteki port).
 * Başlatılamazsa `null` — hata fırlatmaz, çağıran doğrudan CDN'e düşer.
 */
export function startProxy() {
	if (!isAvailable()) return Promise.resolve(null);
	if (cachedPort != null) return Promise.resolve(cachedPort);
	if (starting) return starting;
	starting = (async () => {
		try {
			const port = await nativeStreamProxy().start();
			if (!Number.isInteger(port) || port <= 0) return null;
			cachedPort = port;
			console.log(`[vekil] port=${port}`);
			return port;
		} catch (e) {
			console.warn(`[vekil] başlatılamadı: ${e?.message ?? e}`);
			return null;
		} finally {
			starting = null;
		}
	})();
	return starting;
}

/** Vekili durdurur ve port önbelleğini temizler. */
export async function stopProxy() {
	cachedPort = null;
	starting = null;
	const mod = nativeStreamProxy();
	if (!mod) return;
	try {
		await mod.stop();
	} catch (e) {
		console.warn(`[vekil] durdurulamadı: ${e?.message ?? e}`);
	}
}

/** Önbellekteki vekil portu (henüz başlatılmadıysa `null`). */
export function proxyPort() {
	return cachedPort;
}

/**
 * Hedef URL için vekil URL'si. Vekil kapalıysa, hedef http(s) değilse veya
 * modül yoksa `null` döner: çağıran URL'yi olduğu gibi CDN'e vermelidir.
 */
export function proxyUrl(url, headers) {
	return buildProxyUrl(cachedPort, url, headers);
}
