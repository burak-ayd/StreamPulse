import { useSyncExternalStore } from "react";
import {
	HURRY_GAP_MS,
	HURRY_HOLD_MS,
	getHurrySnapshot,
	hurryRemainingMs,
	isHurried,
	noteFocusMove as noteFocusMoveCore,
	refreshHurry,
	subscribeHurry,
} from "./focusHurryCore";

/*
 * `focusHurry` — React/RN sarmalayıcısı (saf çekirdek `focusHurryCore.js`).
 * Tek yaptığı: sönme anında store'u uyandıracak timer'ı kurmak ve hook'u
 * sunmak. Zaman hesabı çekirdekte kalır.
 */

let expiryTimer = null;

function armExpiry(now) {
	if (expiryTimer != null) {
		clearTimeout(expiryTimer);
		expiryTimer = null;
	}
	const kalan = hurryRemainingMs(now);
	if (kalan <= 0) return;
	expiryTimer = setTimeout(() => {
		expiryTimer = null;
		refreshHurry();
		// Timer erken tetiklenirse (saat kayması) kalan süreyi tekrar bekle.
		if (getHurrySnapshot()) armExpiry(Date.now());
	}, kalan + 1);
}

export function noteFocusMove(now = Date.now()) {
	const hurried = noteFocusMoveCore(now);
	armExpiry(now);
	return hurried;
}

export function useFocusHurry() {
	return useSyncExternalStore(
		subscribeHurry,
		getHurrySnapshot,
		getHurrySnapshot,
	);
}

/**
 * Odak hızlı akarken (kumanda basılı) arka plan işlerini erteler: hurried
 * bitene kadar en fazla bir kez (≤250 ms) bekler. Hurried değilse hemen döner.
 */
export async function waitWhileHurried() {
	const kalan = hurryRemainingMs();
	if (kalan <= 0) return;
	await new Promise((resolve) => setTimeout(resolve, kalan));
}

export { HURRY_GAP_MS, HURRY_HOLD_MS, isHurried };
