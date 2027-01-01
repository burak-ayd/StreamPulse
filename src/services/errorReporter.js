/**
 * İstemci Hata Raporlayıcı — admin panelin "İstemci hataları" sekmesini besler.
 *
 * Sunucu ucu: `POST {API_BASE_URL}/api/errors` (kimlik gerekmez, 202).
 * Şema: MovieAppNew/api/routes/istemci_hata.py → IstemciHatasiGovde
 *
 * ── Neyi yakalar? ────────────────────────────────────────────────
 *   1. `fetch` sarmalayıcısı → /api/ isteklerinin HTTP >= 400 ve ağ
 *      hataları. `endpoint` + `request_id` (sunucunun X-Request-ID'si)
 *      düşülür; panelde sunucu loguyla korelasyon bu sayede kurulur.
 *   2. Global JS hata yakalayıcı (`ErrorUtils`) → yakalanmayan istisnalar.
 *   3. Ekranların açıkça çağırdığı `reportError` (oynatma hataları vb.).
 *
 * ── "Ne yaparken?" ───────────────────────────────────────────────
 * `setAction()` geçerli ekranı/eylemi yazar; her rapora `action` olarak
 * girer. `breadcrumbs` son 20 olayı (ekran + istek) taşır.
 *
 * ── Neden kuyruk? ────────────────────────────────────────────────
 * Sunucu 503 dönerse ("şu anda kaydedilemiyor") rapor kaybolmamalı;
 * AsyncStorage'da en fazla 20 rapor bekler, bir sonraki raporda/uygulama
 * açılışında tekrar gönderilir. Sunucu sınırı 60 rapor/10 dk (IP başına),
 * istemci kendini 30/10 dk ile kısıtlar.
 *
 * ⚠️ Raporlama ASLA uygulama akışını bozmaz: tüm giriş noktaları hata yutar.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";
import { getAccessToken } from "./token";

const API_BASE_URL =
	Constants.expoConfig?.extra?.API_URL ??
	Constants.manifest?.extra?.API_URL ??
	"https://api.example.com";

const ENDPOINT = "/api/errors";
const QUEUE_KEY = "streampulse_error_queue";

const MAX_QUEUE = 20;
const MAX_CRUMBS = 20;
const MAX_SENT_PER_WINDOW = 30;
const SEND_WINDOW_MS = 10 * 60 * 1000;
const DEDUPE_MS = 30 * 1000;
const FLUSH_DELAY_MS = 1200;

const PLATFORM = `${Platform.OS}${Platform.isTV ? "-tv" : ""}`;
const APP_VERSION = String(Constants.expoConfig?.version ?? "").slice(0, 64);
const OS_VERSION = String(Device.osVersion ?? "").slice(0, 64);
const DEVICE_NAME = [Device.brand, Device.modelName]
	.filter(Boolean)
	.join(" ")
	.slice(0, 128);

/** @type {Array<{t: string, kind: string, msg: string}>} */
const _crumbs = [];
/**
 * Son `/api/` çağrıları — hata raporuna "hangi istekler atıldı" olarak
 * eklenir (`extra.istekler`). İstek sırası ve durumu panelde görünür.
 * @type {Array<{method: string, path: string, status: number|null, ms: number}>}
 */
const _apiCalls = [];
let _action = null;
let _queuePromise = null;
let _flushing = false;
let _flushTimer = null;
let _lastSig = { sig: "", at: 0 };
/** @type {number[]} son gönderim damgaları (istemci tarafı hız sınırı) */
let _sentAt = [];
/**
 * Raporlama zinciri çalışırken `console.warn/error` köprüsünün tekrar
 * rapor üretmesini engeller (sonsuz döngü koruması).
 */
let _icCalisma = 0;

function uuid() {
	return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
		const r = (Math.random() * 16) | 0;
		const v = c === "x" ? r : (r & 0x3) | 0x8;
		return v.toString(16);
	});
}

function saat() {
	const d = new Date();
	return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

/** Son olaylara bir satır ekler (en fazla 20). */
export function addCrumb(kind, msg) {
	try {
		_crumbs.push({ t: saat(), kind, msg: String(msg).slice(0, 200) });
		while (_crumbs.length > MAX_CRUMBS) _crumbs.shift();
	} catch {
		/* yut */
	}
}

/** Geçerli ekran/eylem — raporlarda `action` alanına yazılır. */
export function setAction(name) {
	const temiz = name ? String(name).slice(0, 128) : null;
	if (!temiz || temiz === _action) return;
	_action = temiz;
	addCrumb("nav", `ekran: ${temiz}`);
}

function stackFields(stack) {
	if (!stack) return {};
	const m = String(stack).match(/(?:at\s+)?([^\s()]+):(\d+):(\d+)/);
	if (!m) return {};
	return {
		file: m[1].slice(-500),
		line: Number(m[2]) || null,
		column_no: Number(m[3]) || null,
	};
}

/** `extra` alanını sunucunun kabul ettiği sade biçime indirger. */
function sanitizeExtra(extra) {
	if (!extra || typeof extra !== "object") return {};
	const out = {};
	for (const [k, v] of Object.entries(extra).slice(0, 20)) {
		if (v == null) continue;
		if (typeof v === "number" || typeof v === "boolean") out[k] = v;
		else if (typeof v === "string") out[k] = v.slice(0, 500);
		else {
			try {
				out[k] = JSON.stringify(v).slice(0, 500);
			} catch {
				out[k] = String(v).slice(0, 500);
			}
		}
	}
	return out;
}

/** `/api/` çağrısını halka tamponuna yazar (en fazla 10). */
function apiCagrisiKaydet(method, path, status, ms) {
	try {
		_apiCalls.push({ method, path, status, ms });
		while (_apiCalls.length > 10) _apiCalls.shift();
	} catch {
		/* yut */
	}
}

function istekSatiri(c) {
	return `${c.method} ${c.path} → ${c.status == null ? "ağ hatası" : c.status} (${c.ms}ms)`;
}

function buildPayload(input) {
	const err = input.error instanceof Error ? input.error : null;
	const stack = err?.stack
		? String(err.stack).slice(0, 6000)
		: input.stack
			? String(input.stack).slice(0, 6000)
			: null;
	const { file, line, column_no } = stackFields(stack);

	// "Hangi istekte hata geldi": açıkça verilmediyse son API çağrısı.
	const sonCagri = _apiCalls[_apiCalls.length - 1] || null;
	const endpoint = input.endpoint
		? String(input.endpoint).slice(0, 512)
		: sonCagri
			? sonCagri.path.slice(0, 512)
			: null;

	// İstek listesi: son 6 çağrı tek satırda (sunucu extra değerini 512'de kırpar).
	const istekler = _apiCalls.slice(-6).map(istekSatiri).join(" | ").slice(0, 500);

	return {
		event_id: uuid(),
		level: input.level || "error",
		message: String(input.message || err?.message || "Bilinmeyen hata").slice(
			0,
			1000,
		),
		file: file ?? null,
		line: line ?? null,
		column_no: column_no ?? null,
		stack,
		action: input.action ?? _action ?? null,
		endpoint,
		plugin: input.plugin ? String(input.plugin).slice(0, 128) : null,
		platform: PLATFORM,
		app_version: APP_VERSION,
		os_version: OS_VERSION,
		device: DEVICE_NAME,
		request_id: input.request_id ?? null,
		occurred_at: new Date().toISOString(),
		breadcrumbs: _crumbs.slice(-MAX_CRUMBS),
		// `istekler` önce: extra 20 anahtarla sınırlı, istek listesi kesilmesin.
		extra: sanitizeExtra({
			...(istekler ? { istekler } : {}),
			...(input.extra || {}),
		}),
	};
}

async function readQueue() {
	try {
		const ham = await AsyncStorage.getItem(QUEUE_KEY);
		const liste = ham ? JSON.parse(ham) : [];
		return Array.isArray(liste) ? liste : [];
	} catch {
		return [];
	}
}

/** Kuyruk mutasyonlarını sıraya sokar (yarış koşulu olmasın). */
function mutateQueue(fn) {
	_queuePromise = (_queuePromise || Promise.resolve())
		.then(async () => {
			const mevcut = await readQueue();
			const yeni = (await fn(mevcut)) || [];
			const kirpilmis = yeni.slice(-MAX_QUEUE);
			try {
				await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(kirpilmis));
			} catch {
				/* depo dolu/bozuksa akış devam eder */
			}
			return kirpilmis;
		})
		.catch(() => []);
	return _queuePromise;
}

/**
 * Bir hatayı raporlar. Asla throw etmez, asla beklenmez.
 *
 * @param {{
 *   message?: string,
 *   error?: Error,
 *   level?: "warning"|"error"|"fatal",
 *   action?: string,
 *   endpoint?: string,
 *   plugin?: string,
 *   request_id?: string,
 *   extra?: object,
 * }} input
 */
export function reportError(input = {}) {
	_icCalisma += 1;
	try {
		const payload = buildPayload(input);
		const sig = `${payload.level}|${payload.message}|${payload.action || ""}|${payload.endpoint || ""}`;
		const simdi = Date.now();
		// Aynı hata kısa sürede tekrar ediyorsa ikinci rapor gönderme
		// (ör. başarısız isteği her saniye tekrar deneyen ekran).
		if (_lastSig.sig === sig && simdi - _lastSig.at < DEDUPE_MS) return;
		_lastSig = { sig, at: simdi };
		addCrumb("error", payload.message);
		mutateQueue((liste) => [...liste, payload]).then(scheduleFlush);
	} catch {
		/* raporlama akışı bozamaz */
	} finally {
		_icCalisma -= 1;
	}
}

/**
 * Oynatma telemetrisi (T0.1): oturum kapanışında TEK kayıt.
 *
 * Aynı kuyruk + `/api/errors` kanalı kullanılır; `action` sabit
 * `playback_metrics`. `level` sunucu şemasındaki ("warning"|"error"|"fatal")
 * değerlerden biri olmalı. Dedupe uygulanmaz: her oturumun kaydı ayrıdır.
 */
export function reportPlaybackMetrics(payload = {}) {
	_icCalisma += 1;
	try {
		const extra = {
			ttffMs: payload.ttffMs ?? null,
			firstBufferMs: payload.firstBufferMs ?? null,
			rebufferCount: payload.rebufferCount ?? 0,
			rebufferMs: payload.rebufferMs ?? 0,
			sourceIndex: payload.sourceIndex ?? null,
			isTv: Boolean(payload.isTv),
			tier: payload.tier ?? null,
			reason: payload.reason ?? null,
		};
		const body = buildPayload({
			level: "warning",
			message: `oynatma_metrics ttff=${extra.ttffMs ?? "-"}ms rebuffer=${extra.rebufferCount}/${extra.rebufferMs}ms`,
			action: "playback_metrics",
			plugin: payload.plugin,
			extra,
		});
		mutateQueue((liste) => [...liste, body]).then(scheduleFlush);
	} catch {
		/* raporlama akışı bozamaz */
	} finally {
		_icCalisma -= 1;
	}
}

function scheduleFlush() {
	if (_flushTimer) return;
	_flushTimer = setTimeout(() => {
		_flushTimer = null;
		flush();
	}, FLUSH_DELAY_MS);
}

/** Kuyruğu gönderir. Ağ yoksa/429/503 ise raporlar kuyrukta bekler. */
export async function flush() {
	if (_flushing) return;
	_flushing = true;
	try {
		let token = null;
		try {
			token = await getAccessToken();
		} catch {
			token = null;
		}

		for (;;) {
			const kuyruk = await mutateQueue((liste) => liste);
			if (!kuyruk.length) break;

			const simdi = Date.now();
			_sentAt = _sentAt.filter((t) => simdi - t < SEND_WINDOW_MS);
			if (_sentAt.length >= MAX_SENT_PER_WINDOW) break;

			const rapor = kuyruk[0];
			let status = 0;
			try {
				const res = await fetch(`${API_BASE_URL}${ENDPOINT}`, {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						...(token ? { Authorization: `Bearer ${token}` } : {}),
					},
					body: JSON.stringify(rapor),
				});
				status = res.status;
			} catch {
				status = 0;
			}

			if (status >= 200 && status < 300) {
				_sentAt.push(Date.now());
				await mutateQueue((l) => l.filter((x) => x.event_id !== rapor.event_id));
				continue;
			}
			if (status === 0 || status === 429 || status === 503) break;
			// 413/422 gibi kalıcı ret: bu raporu at ki kuyruğu tıkamasın.
			await mutateQueue((l) => l.filter((x) => x.event_id !== rapor.event_id));
		}
	} catch {
		/* yut */
	} finally {
		_flushing = false;
	}
}

/**
 * `fetch`'i sarar: /api/ isteklerinin hatalarını raporlar.
 * Açılış kapısı (splashScreen.js) da `fetch`'i sarar; iki sarma üst üste
 * çalışır, sayaç ile rapor birbirinden bağımsızdır.
 */
function installFetchPatch() {
	if (typeof globalThis.fetch !== "function") return;
	if (globalThis.fetch.__streamPulseErrorPatched) return;

	const original = globalThis.fetch;

	function patched(input, init) {
		const url = typeof input === "string" ? input : input?.url || "";
		if (
			typeof url !== "string" ||
			!url.includes("/api/") ||
			url.includes(ENDPOINT)
		) {
			return original.call(this, input, init);
		}

		const method = String(init?.method || input?.method || "GET").toUpperCase();
		const path = url.startsWith(API_BASE_URL)
			? url.slice(API_BASE_URL.length)
			: url;
		const baslangic = Date.now();

		const kaydet = (response, hata) => {
			const ms = Date.now() - baslangic;
			if (hata) {
				apiCagrisiKaydet(method, path, null, ms);
				addCrumb("api", `${method} ${path} → ağ hatası (${ms}ms)`);
				reportError({
					level: "error",
					message: `${method} ${path} isteği başarısız: ${hata?.message || "ağ hatası"}`,
					error: hata instanceof Error ? hata : undefined,
					endpoint: path,
					extra: { method, sure_ms: ms, http: null },
				});
				return;
			}

			const status = response.status;
			apiCagrisiKaydet(method, path, status, ms);
			addCrumb("api", `${method} ${path} → ${status} (${ms}ms)`);
			if (status >= 400) {
				reportError({
					level: status >= 500 ? "error" : "warning",
					message: `${method} ${path} → HTTP ${status}`,
					endpoint: path,
					request_id: response.headers?.get?.("x-request-id") ?? null,
					extra: { method, sure_ms: ms, http: status },
				});
			}
		};

		let sonuc;
		try {
			sonuc = original.call(this, input, init);
		} catch (hata) {
			kaydet(null, hata);
			throw hata;
		}

		return Promise.resolve(sonuc).then(
			(response) => {
				kaydet(response, null);
				return response;
			},
			(hata) => {
				kaydet(null, hata);
				throw hata;
			},
		);
	}

	patched.__streamPulseErrorPatched = true;
	globalThis.fetch = patched;
}

/** Yakalanmayan JS istisnalarını raporlar (önceki handler korunur). */
function installGlobalHandler() {
	const EU = globalThis.ErrorUtils;
	if (!EU?.setGlobalHandler || EU.__streamPulseErrorPatched) return;

	const onceki = EU.getGlobalHandler?.();
	EU.setGlobalHandler((error, isFatal) => {
		try {
			reportError({
				level: isFatal ? "fatal" : "error",
				message: error?.message || String(error),
				error: error instanceof Error ? error : undefined,
			});
			flush();
		} catch {
			/* yut */
		}
		onceki?.(error, isFatal);
	});
	EU.__streamPulseErrorPatched = true;
}

/**
 * `console.warn` / `console.error`'ı rapora bağlar.
 *
 * ── Neden? ────────────────────────────────────────────────────────
 * "Ekrana hata basmayan hatalar" (ör. kaynak düştü → sıradaki kaynağa
 * sessizce geçildi, senkron yazılamadı, önbellek bozuk) kodda
 * `console.warn` ile geçiyor; kullanıcı hiçbir şey görmediği için panelde
 * de hiçbir şey görünmüyordu. Ekran ÇIKMAYAN her hata buradan panele düşer.
 *
 * Gürültü `reportError`'daki 30 sn dedupe + kuyruk/hız sınırıyla kesilir;
 * React'in geliştirme uyarıları ("Warning: ...") bilerek atlanır.
 */
function installConsoleBridge() {
	if (globalThis.__streamPulseConsolePatched) return;
	globalThis.__streamPulseConsolePatched = true;

	const atla = (metin) =>
		!metin ||
		metin.length < 4 ||
		/^(Warning:|Each child in a |Cannot update a component|Found screens with the same name|An update to )/.test(
			metin,
		);

	const metneCevir = (deger) => {
		if (typeof deger === "string") return deger;
		if (deger instanceof Error) return deger.message || String(deger);
		if (deger == null) return "";
		try {
			return JSON.stringify(deger).slice(0, 300);
		} catch {
			return String(deger).slice(0, 300);
		}
	};

	const kur = (metod, seviye) => {
		const orijinal = console?.[metod];
		if (typeof orijinal !== "function") return;
		console[metod] = function (...args) {
			try {
				if (_icCalisma === 0) {
					const metin = args
						.map(metneCevir)
						.filter(Boolean)
						.join(" ")
						.trim();
					if (!atla(metin)) {
						const hata = args.find((a) => a instanceof Error);
						reportError({
							level: seviye,
							message: metin.slice(0, 1000),
							error: hata,
						});
					}
				}
			} catch {
				/* köprü asla console'u bozamaz */
			}
			return orijinal.apply(console, args);
		};
	};

	kur("warn", "warning");
	kur("error", "error");
}

let _installed = false;

/** Modül yüklenirken bir kez kurulur; tekrar çağrı etkisizdir. */
export function initErrorReporter() {
	if (_installed) return;
	_installed = true;
	installFetchPatch();
	installGlobalHandler();
	installConsoleBridge();
	// Önceki oturumdan kalan raporlar varsa gönder.
	scheduleFlush();
}

initErrorReporter();
