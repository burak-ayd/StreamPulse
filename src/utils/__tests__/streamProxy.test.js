/* global Buffer */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
	base64url,
	buildProxyUrl,
	filterHeaders,
	isValidTarget,
	proxyAvailable,
	shouldProxySource,
} = require("../streamProxyCore");

/** Node'un kendi base64url'ü ile bağımsız doğrulama. */
const decodeB64 = (text) => Buffer.from(text, "base64url").toString("utf8");

/** Vekil URL'sinden `u`/`h` parametrelerini ayırır. */
function paramsOf(proxyUrl) {
	const query = proxyUrl.split("/p?")[1];
	const out = {};
	for (const part of query.split("&")) {
		const eq = part.indexOf("=");
		out[part.slice(0, eq)] = part.slice(eq + 1);
	}
	return out;
}

test("vekil URL'si port + /p + base64url(url) kurar, baslik yoksa h eklemez", () => {
	const url = buildProxyUrl(47800, "https://cdn.example.com/a/b.m3u8");
	assert.equal(
		url,
		"http://127.0.0.1:47800/p?u=aHR0cHM6Ly9jZG4uZXhhbXBsZS5jb20vYS9iLm0zdTg",
	);
	const params = paramsOf(url);
	assert.deepEqual(Object.keys(params), ["u"]);
	assert.equal(decodeB64(params.u), "https://cdn.example.com/a/b.m3u8");
});

test("base64url ASCII disi karakterleri bozmaz ve dolgu/ozel karakter uretmez", () => {
	const target = "https://cdn.example.com/türkçe/ä.mp4";
	const encoded = base64url(target);
	assert.equal(encoded, "aHR0cHM6Ly9jZG4uZXhhbXBsZS5jb20vdMO8cmvDp2Uvw6QubXA0");
	assert.equal(decodeB64(encoded), target);
	assert.ok(!/[=+/]/.test(encoded));
	// Vekil URL'sinde de hedef aynen cozulur.
	assert.equal(decodeB64(paramsOf(buildProxyUrl(47800, target)).u), target);
});

test("basliklar suzulur: yalniz izinli 4'u (case-insensitive) h'ye girer", () => {
	const headers = {
		referer: "https://site.example/watch",
		"USER-AGENT": "SP/1.0",
		Cookie: "a=1; b=2",
		Origin: "https://site.example",
		Host: "evil.example",
		Range: "bytes=0-",
		"X-Extra": "1",
		"Accept-Encoding": "gzip",
	};
	const params = paramsOf(buildProxyUrl(47800, "https://cdn.example.com/a/b.m3u8", headers));
	assert.deepEqual(JSON.parse(decodeB64(params.h)), {
		Referer: "https://site.example/watch",
		"User-Agent": "SP/1.0",
		Cookie: "a=1; b=2",
		Origin: "https://site.example",
	});
});

test("sadece izinsiz/bos basliklar varsa h parametresi eklenmez", () => {
	const url = buildProxyUrl(47800, "https://cdn.example.com/a/b.m3u8", {
		Host: "evil.example",
		Range: "bytes=0-",
		Referer: "",
	});
	assert.ok(!url.includes("&h="));
	assert.equal(paramsOf(url).h, undefined);
});

test("filterHeaders izinli olmayani null ile doner, Accept/Accept-Language kabul edilir", () => {
	assert.equal(filterHeaders(null), null);
	assert.equal(filterHeaders({}), null);
	assert.equal(filterHeaders({ Host: "x", Range: "bytes=0-" }), null);
	assert.deepEqual(filterHeaders({ accept: "*/*", "accept-language": "tr-TR" }), {
		Accept: "*/*",
		"Accept-Language": "tr-TR",
	});
});

test("gecersiz hedef veya port yoksa null (cagiran dogrudan CDN'e duser)", () => {
	assert.equal(buildProxyUrl(47800, "file:///sdcard/a.mp4"), null);
	assert.equal(buildProxyUrl(47800, "ftp://cdn.example.com/a.ts"), null);
	assert.equal(buildProxyUrl(47800, "not a url"), null);
	assert.equal(buildProxyUrl(47800, ""), null);
	assert.equal(buildProxyUrl(47800, null), null);
	assert.equal(buildProxyUrl(null, "https://cdn.example.com/a.m3u8"), null);
	assert.equal(buildProxyUrl(0, "https://cdn.example.com/a.m3u8"), null);
	assert.equal(buildProxyUrl("47800", "https://cdn.example.com/a.m3u8"), null);
	assert.equal(isValidTarget("https://cdn.example.com/a.m3u8"), true);
	assert.equal(isValidTarget("http://cdn.example.com/a.m3u8?t=1"), true);
	assert.equal(isValidTarget("javascript:alert(1)"), false);
});

test("isAvailable: modul yoksa veya Android degilse false", () => {
	// iOS/web: modul olsa bile vekil kullanilmaz.
	assert.equal(proxyAvailable("ios", true), false);
	assert.equal(proxyAvailable("web", true), false);
	// Android ama modul yok (eski APK): false.
	assert.equal(proxyAvailable("android", false), false);
	assert.equal(proxyAvailable("android", null), false);
	// Android + modul var.
	assert.equal(proxyAvailable("android", true), true);
});

test("shouldProxySource: yalniz android + ayar acik + VOD HLS + port", () => {
	const base = {
		platformOS: "android",
		localProxyEnabled: true,
		isLive: false,
		uri: "https://cdn.example.com/a/b.m3u8",
		port: 47800,
	};
	assert.equal(shouldProxySource(base), true);
	// Sorgu parametreli HLS de vekile girer.
	assert.equal(
		shouldProxySource({ ...base, uri: "https://cdn.example.com/a/b.m3u8?t=1&x=2" }),
		true,
	);
	// http hedef de gecerli (loopback uzerinden http olarak tasinir).
	assert.equal(
		shouldProxySource({ ...base, uri: "http://cdn.example.com/a/b.m3u8" }),
		true,
	);
	// iOS / web / bilinmeyen platform.
	assert.equal(shouldProxySource({ ...base, platformOS: "ios" }), false);
	assert.equal(shouldProxySource({ ...base, platformOS: "web" }), false);
	// Canli yayin.
	assert.equal(shouldProxySource({ ...base, isLive: true }), false);
	// Ayar kapali.
	assert.equal(shouldProxySource({ ...base, localProxyEnabled: false }), false);
	// MP4 ve file:// kapsam disi.
	assert.equal(
		shouldProxySource({ ...base, uri: "https://cdn.example.com/a/b.mp4" }),
		false,
	);
	assert.equal(shouldProxySource({ ...base, uri: "file:///sdcard/a.m3u8" }), false);
	// Port yok / gecersiz.
	assert.equal(shouldProxySource({ ...base, port: null }), false);
	assert.equal(shouldProxySource({ ...base, port: 0 }), false);
	assert.equal(shouldProxySource({ ...base, port: "47800" }), false);
	// Yol disinda (sorguda) .m3u8 gecmesi yetmez.
	assert.equal(
		shouldProxySource({ ...base, uri: "https://cdn.example.com/a/b.mp4?f=.m3u8" }),
		false,
	);
	// HLS karari cagiranin algisindan gelir: uzanti sart degil (or.
	// .../hls-proxy?u=...master.txt).
	assert.equal(
		shouldProxySource({
			...base,
			uri: "https://api.example.com/api/hls-proxy?u=https%3A%2F%2Fcdn%2Fmaster.txt",
			isHls: true,
		}),
		true,
	);
	// isHls false verilirse uzanti olsa bile vekile girmez.
	assert.equal(shouldProxySource({ ...base, isHls: false }), false);
});
