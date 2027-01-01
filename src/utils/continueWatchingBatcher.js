/*
 * "Kaldığın yerden devam et" mikro-batch'i — saf modül (RN/AsyncStorage yok).
 *
 * Oynatma sırasında ilerleme her 5 sn'de bir gelir; her seferinde tüm listeyi
 * AsyncStorage'a yazmak + dinleyicileri tetiklemek ana sayfayı sürekli yeniden
 * çizdiriyordu. Burada yalnız bellekte en son değer tutulur, yazma seyrek
 * noktalarda (`flush`: duraklatma / kapanış / arka plan / 30 sn) yapılır ve
 * dinleyiciler flush başına TEK kez tetiklenir.
 */

const PERIYOT_MS = 30000;

/**
 * @param {{write: (item) => Promise<any>, notify?: () => void, now?: () => number, periodMs?: number}} deps
 */
export function createContinueWatchingBatcher({
	write,
	notify,
	now = Date.now,
	periodMs = PERIYOT_MS,
} = {}) {
	/** @type {Map<string, object>} id → en son kayıt (son yazan kazanır) */
	const bekleyen = new Map();
	let zamanlayici = null;
	let sonYazma = now();
	let zincir = Promise.resolve();

	const zamanlayiciyiDurdur = () => {
		if (zamanlayici) {
			clearTimeout(zamanlayici);
			zamanlayici = null;
		}
	};

	const zamanla = () => {
		if (zamanlayici || !bekleyen.size) return;
		const kalan = Math.max(0, periodMs - (now() - sonYazma));
		zamanlayici = setTimeout(() => {
			zamanlayici = null;
			flush();
		}, kalan);
	};

	function flush() {
		zamanlayiciyiDurdur();
		if (!bekleyen.size) return zincir;
		const ogeler = [...bekleyen.values()];
		bekleyen.clear();
		sonYazma = now();
		// Yazmalar sıraya girer; aynı id için daima en son değer yazılır.
		zincir = zincir
			.then(async () => {
				for (const oge of ogeler) {
					await write(oge);
				}
				notify?.();
			})
			.catch(() => {});
		return zincir;
	}

	function queue(item) {
		if (!item?.id) return;
		bekleyen.set(item.id, item);
		zamanla();
	}

	function hasPending() {
		return bekleyen.size > 0;
	}

	function cancel() {
		zamanlayiciyiDurdur();
		bekleyen.clear();
	}

	return { queue, flush, hasPending, cancel };
}
