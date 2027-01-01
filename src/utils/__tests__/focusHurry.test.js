const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
	HURRY_GAP_MS,
	HURRY_HOLD_MS,
	getHurrySnapshot,
	hurryRemainingMs,
	isHurried,
	noteFocusMove,
	refreshHurry,
	resetHurry,
	subscribeHurry,
} = require("../focusHurryCore");

test("tek hareket hurried yapmaz", () => {
	resetHurry();
	noteFocusMove(1000);
	assert.equal(isHurried(1000), false);
	assert.equal(isHurried(1200), false);
	assert.equal(getHurrySnapshot(), false);
});

test("120 ms altinda iki hareket hurried", () => {
	resetHurry();
	noteFocusMove(1000);
	noteFocusMove(1000 + HURRY_GAP_MS - 1);
	assert.equal(isHurried(1099), true);
	assert.equal(getHurrySnapshot(), true);
});

test("son hareketten 250 ms sonra soner", () => {
	resetHurry();
	noteFocusMove(1000);
	noteFocusMove(1050);
	assert.equal(isHurried(1050 + HURRY_HOLD_MS - 1), true);
	assert.equal(isHurried(1050 + HURRY_HOLD_MS), false);
	refreshHurry(1050 + HURRY_HOLD_MS);
	assert.equal(getHurrySnapshot(), false);
	assert.equal(hurryRemainingMs(1050 + HURRY_HOLD_MS), 0);
});

test("hizli hareket penceresi uzatir", () => {
	resetHurry();
	noteFocusMove(1000);
	noteFocusMove(1050); // hurry -> 1300
	noteFocusMove(1150); // hizli -> 1400
	assert.equal(isHurried(1350), true);
	assert.equal(isHurried(1400), false);
});

test("yavas hareketler (>= 120 ms) hurried yapmaz", () => {
	resetHurry();
	noteFocusMove(1000);
	noteFocusMove(1000 + HURRY_GAP_MS);
	assert.equal(isHurried(1120), false);
	noteFocusMove(1300);
	assert.equal(isHurried(1300), false);
	// Yavas hareket pencerenin bitisini uzatmaz.
	noteFocusMove(1450);
	assert.equal(isHurried(1450), false);
});

test("abonelik sadece durum degisince bildirir", () => {
	resetHurry();
	let sayac = 0;
	const unsub = subscribeHurry(() => {
		sayac += 1;
	});
	noteFocusMove(0); // false -> false, bildirim yok
	assert.equal(sayac, 0);
	noteFocusMove(50); // false -> true
	assert.equal(sayac, 1);
	noteFocusMove(100); // true -> true (pencere uzar), bildirim yok
	assert.equal(sayac, 1);
	refreshHurry(350); // söndü
	assert.equal(sayac, 2);
	assert.equal(getHurrySnapshot(), false);
	unsub();
});
