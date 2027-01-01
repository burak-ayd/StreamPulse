/**
 * ── "Tuş basılı" (hurry) çekirdeği ──────────────────────────────
 *
 * Kumandada yön tuşunu basılı tutmak odak değişimlerini ~50–100 ms
 * aralıkla art arda üretir. Bu sırada her odak değişiminde yeni görsel
 * indirmek / listeyi yeniden ortalamak gereksiz iş yığar; kullanıcı
 * zaten ekrandan hızla geçiyordur. İki odak hareketi arası < 120 ms ise
 * 250 ms boyunca "hurried" (hızlı akış) kabul edilir.
 *
 * ⚠️ Neden saf, zaman tabanlı çekirdek: React dışındaki async döngüler
 * (`waitWhileHurried`) ve testler aynı durumu `now` parametresiyle
 * deterministik okuyabilsin. Timer/React bu dosyada YOK; zamanlayıcı
 * `focusHurry.js` sarmalayıcısındadır.
 */

/** Ardışık odak hareketi bu aralıktan (ms) kısaysa "hızlı akış". */
export const HURRY_GAP_MS = 120;
/** Hızlı akışın son hareketten sonra sürdüğü süre (ms). */
export const HURRY_HOLD_MS = 250;

let lastMoveAt = -Infinity;
let hurryUntil = -Infinity;
let snapshot = false;
const listeners = new Set();

function syncSnapshot(now) {
	const next = now < hurryUntil;
	if (next !== snapshot) {
		snapshot = next;
		for (const l of listeners) l();
	}
	return snapshot;
}

/**
 * Bir odak hareketini kaydeder.
 *
 * @param {number} [now=Date.now()]
 * @returns {boolean} Bu hareketten sonra hurried mi
 */
export function noteFocusMove(now = Date.now()) {
	const fast = now - lastMoveAt < HURRY_GAP_MS;
	lastMoveAt = now;
	// Yalnızca hızlı hareket penceresi uzatır; yavaş hareket durumu kapatmaz
	// (hurried kendi 250 ms dolunca söner).
	if (fast && now + HURRY_HOLD_MS > hurryUntil) {
		hurryUntil = now + HURRY_HOLD_MS;
	}
	return syncSnapshot(now);
}

/** Zamanlayıcı yoklaması: süresi dolduysa snapshot'ı düşürür. */
export function refreshHurry(now = Date.now()) {
	return syncSnapshot(now);
}

/** Kalan hurried süresi (ms). Hurried değilse 0. */
export function hurryRemainingMs(now = Date.now()) {
	const kalan = hurryUntil - now;
	return kalan > 0 ? kalan : 0;
}

/** Anlık hurried durumu (saf, yan etkisiz). */
export function isHurried(now = Date.now()) {
	return now < hurryUntil;
}

/** React aboneliği için: stabilize snapshot (zaman okuyamaz). */
export function getHurrySnapshot() {
	return snapshot;
}

export function subscribeHurry(listener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** Test izolasyonu. */
export function resetHurry() {
	lastMoveAt = -Infinity;
	hurryUntil = -Infinity;
	snapshot = false;
}
