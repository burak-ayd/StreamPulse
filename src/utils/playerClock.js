import { useSyncExternalStore } from "react";

/*
 * Oynatıcı saati — `onProgress` (500 ms) her olayda VideoPlayer'ın tamamını
 * render etmesin diye ilerleme durumu bu küçük store'da tutulur. Yalnız
 * ilerleme çubuğu / altyazı / süre etiketleri abone olur.
 */

const SIFIR = { currentTime: 0, playableDuration: 0 };
let anlik = SIFIR;
const dinleyiciler = new Set();

export function getPlayerClock() {
	return anlik;
}

export function subscribePlayerClock(listener) {
	dinleyiciler.add(listener);
	return () => dinleyiciler.delete(listener);
}

/** Değerler değişmediyse yeni snapshot/yeni bildirim yok. */
export function setPlayerClock({ currentTime, playableDuration } = {}) {
	const yeniTime = currentTime === undefined ? anlik.currentTime : currentTime;
	const yeniPlayable =
		playableDuration === undefined ? anlik.playableDuration : playableDuration;
	if (
		yeniTime === anlik.currentTime &&
		yeniPlayable === anlik.playableDuration
	) {
		return;
	}
	anlik = { currentTime: yeniTime, playableDuration: yeniPlayable };
	dinleyiciler.forEach((l) => l());
}

export function resetPlayerClock() {
	if (anlik === SIFIR) return;
	anlik = SIFIR;
	dinleyiciler.forEach((l) => l());
}

export function usePlayerClock() {
	return useSyncExternalStore(
		subscribePlayerClock,
		getPlayerClock,
		getPlayerClock,
	);
}
