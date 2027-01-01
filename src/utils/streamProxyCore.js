/**
 * ── Yerel vekil (stream-proxy) çekirdeği ────────────────────────
 *
 * React Native'e ve native modüle dokunmayan saf parçalar: base64url,
 * başlık süzme, vekil URL'si kurma. `node:test` ile doğrudan test edilir;
 * native çağrılar `streamProxy.js` içindedir.
 *
 * Vekil URL'si biçimi Kotlin tarafıyla (`modules/stream-proxy`) aynı olmalı:
 * `http://127.0.0.1:<port>/p?u=<base64url(url)>&h=<base64url(json)>`
 */

/** CDN'e taşınacak başlıklar — Kotlin `ProxyCodec.ALLOWED_HEADERS` ile aynı liste. */
const PROXY_HEADERS = ["Referer", "User-Agent", "Cookie", "Origin", "Accept", "Accept-Language"];

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** UTF-8 baytları; `TextEncoder`'a güvenilmez (Hermes'te olmayabilir). */
function utf8Bytes(text) {
	const out = [];
	for (let i = 0; i < text.length; i++) {
		const c = text.codePointAt(i);
		if (c > 0xffff) i++; // vekil çift: tek kod noktası, tek kez kodlanır
		if (c < 0x80) out.push(c);
		else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
		else if (c < 0x10000)
			out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
		else
			out.push(
				0xf0 | (c >> 18),
				0x80 | ((c >> 12) & 63),
				0x80 | ((c >> 6) & 63),
				0x80 | (c & 63),
			);
	}
	return out;
}

/**
 * Dolgusuz base64url. `btoa` kullanılmaz: eski/özel Hermes yapılarında yoktur
 * ve `btoa` yalnız Latin-1 kabul eder (Türkçe karakterli Cookie bozulur).
 */
export function base64url(text) {
	const bytes = utf8Bytes(String(text));
	let out = "";
	for (let i = 0; i < bytes.length; i += 3) {
		const b0 = bytes[i];
		const b1 = bytes[i + 1];
		const b2 = bytes[i + 2];
		out += B64[b0 >> 2];
		out += B64[((b0 & 3) << 4) | (b1 === undefined ? 0 : b1 >> 4)];
		if (b1 === undefined) break;
		out += B64[((b1 & 15) << 2) | (b2 === undefined ? 0 : b2 >> 6)];
		if (b2 === undefined) break;
		out += B64[b2 & 63];
	}
	return out;
}

/** İzinli başlıkları süzer (büyük/küçük harf duyarsız); hiçbiri yoksa `null`. */
export function filterHeaders(headers) {
	if (!headers || typeof headers !== "object") return null;
	const out = {};
	for (const [key, value] of Object.entries(headers)) {
		if (value == null || value === "") continue;
		const name = PROXY_HEADERS.find((h) => h.toLowerCase() === key.toLowerCase());
		if (name) out[name] = String(value);
	}
	return Object.keys(out).length > 0 ? out : null;
}

/** Vekil yalnız http/https hedeflerini taşır; diğerleri (file://, bozuk) `null`. */
export function isValidTarget(url) {
	return typeof url === "string" && /^https?:\/\/[^\s/?#]+/i.test(url);
}

/**
 * Vekil URL'si kurar. Port yoksa veya hedef geçersizse `null` döner —
 * çağıran doğrudan CDN'e düşer.
 */
export function buildProxyUrl(port, url, headers) {
	if (!Number.isInteger(port) || port <= 0 || !isValidTarget(url)) return null;
	const h = filterHeaders(headers);
	const hPart = h ? `&h=${base64url(JSON.stringify(h))}` : "";
	return `http://127.0.0.1:${port}/p?u=${base64url(url)}${hPart}`;
}

/** Vekil bu platformda kullanılabilir mi (Android + native modül var). */
export function proxyAvailable(platformOs, hasModule) {
	return platformOs === "android" && Boolean(hasModule);
}

/**
 * Kaynak vekile çevrilsin mi? Yalnız Android + ayar açık + VOD HLS + port var.
 * Canlı yayın, MP4, `file://`, iOS/web ve port yok → doğrudan CDN.
 */
export function shouldProxySource({
	platformOS,
	localProxyEnabled,
	isLive,
	uri,
	isHls,
	port,
}) {
	if (platformOS !== "android") return false;
	if (!localProxyEnabled || isLive) return false;
	if (!Number.isInteger(port) || port <= 0) return false;
	if (!isValidTarget(uri)) return false;
	// HLS kararı çağıranın algısından gelir; gerçek kaynakların çoğu `.m3u8`
	// uzantısı taşımaz. Verilmediyse eski dar kurala (uzantı) düşülür.
	if (isHls !== undefined) return Boolean(isHls);
	const uriPath = uri.split(/[?#]/)[0];
	return /\.m3u8/i.test(uriPath);
}
