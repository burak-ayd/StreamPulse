/*
 * Oynatıcı tampon ayarları — saf modül (I/O yok).
 * ExoPlayer `LoadControl` eşikleri cihaz sınıfına göre seçilir; TV stick
 * daha uzun tampon ister (zayıf bağlantı + yavaş çözücü), TV/telefon dengeli.
 */

const CONFIGS = {
	tvstick: {
		minBufferMs: 30000,
		maxBufferMs: 60000,
		bufferForPlaybackMs: 5000,
		bufferForPlaybackAfterRebufferMs: 8000,
		backBufferDurationMs: 0,
	},
	tv: {
		minBufferMs: 40000,
		maxBufferMs: 75000,
		bufferForPlaybackMs: 2500,
		bufferForPlaybackAfterRebufferMs: 5000,
		backBufferDurationMs: 5000,
	},
	phone: {
		minBufferMs: 30000,
		maxBufferMs: 60000,
		bufferForPlaybackMs: 2500,
		bufferForPlaybackAfterRebufferMs: 5000,
		backBufferDurationMs: 5000,
	},
};

/** Eşikler tutarlı mı: LoadControl geçersiz değerlerde fırlatır. */
function gecerliMi(c) {
	return (
		c.minBufferMs < c.maxBufferMs &&
		c.bufferForPlaybackMs <= c.minBufferMs &&
		c.bufferForPlaybackAfterRebufferMs <= c.maxBufferMs
	);
}

/**
 * Cihaz sınıfına göre `bufferConfig` üretir.
 *
 * `performanceMode` (ayarlardan) açıkken cihaz tier'ı ne olursa olsun
 * tvstick profili kullanılır (daha uzun tampon, back buffer yok).
 * `qualityCap` kabul edilir ama YOK SAYILIR: tampon yalnız cihaz sınıfına
 * bağlıdır (kalite tavanı ileride ayrı bir ayar olursa burada okunur).
 * Geçersiz/bilinmeyen `tier` → telefon değerleri (güvenli varsayılan).
 */
export function bufferConfigFor({
	tier,
	isTv,
	qualityCap,
	performanceMode,
} = {}) {
	void qualityCap;
	// `tier` verilmemişse isTv'ye bak; verilmiş ama tanınmıyorsa telefon.
	let secili = null;
	if (performanceMode === true) secili = CONFIGS.tvstick;
	else if (tier == null) secili = isTv ? CONFIGS.tv : CONFIGS.phone;
	else if (Object.hasOwn(CONFIGS, tier)) secili = CONFIGS[tier];
	const cfg = secili && gecerliMi(secili) ? secili : CONFIGS.phone;
	return { ...cfg };
}
