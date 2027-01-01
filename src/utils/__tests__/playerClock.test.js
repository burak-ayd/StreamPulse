const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
	getPlayerClock,
	setPlayerClock,
	resetPlayerClock,
	subscribePlayerClock,
} = require("../playerClock");

test("baslangic sifir", () => {
	resetPlayerClock();
	assert.deepEqual(getPlayerClock(), { currentTime: 0, playableDuration: 0 });
});

test("ayni degerler snapshot degistirmez ve bildirim yok", () => {
	resetPlayerClock();
	let bildirim = 0;
	const unsubscribe = subscribePlayerClock(() => {
		bildirim += 1;
	});
	setPlayerClock({ currentTime: 12, playableDuration: 30 });
	const ilk = getPlayerClock();
	assert.equal(bildirim, 1);
	setPlayerClock({ currentTime: 12, playableDuration: 30 });
	assert.equal(getPlayerClock(), ilk);
	assert.equal(bildirim, 1);
	unsubscribe();
});

test("degisen deger yeni snapshot + bildirim", () => {
	resetPlayerClock();
	let bildirim = 0;
	const unsubscribe = subscribePlayerClock(() => {
		bildirim += 1;
	});
	const once = getPlayerClock();
	setPlayerClock({ currentTime: 5 });
	const sonra = getPlayerClock();
	assert.notEqual(sonra, once);
	assert.equal(sonra.currentTime, 5);
	assert.equal(sonra.playableDuration, 0);
	// Yalniz playableDuration guncellemesi currentTime'i korur.
	setPlayerClock({ playableDuration: 20 });
	assert.equal(getPlayerClock().currentTime, 5);
	assert.equal(getPlayerClock().playableDuration, 20);
	assert.equal(bildirim, 2);
	unsubscribe();
});

test("reset sifirlar ve bildirir", () => {
	setPlayerClock({ currentTime: 42, playableDuration: 60 });
	let bildirim = 0;
	const unsubscribe = subscribePlayerClock(() => {
		bildirim += 1;
	});
	resetPlayerClock();
	assert.deepEqual(getPlayerClock(), { currentTime: 0, playableDuration: 0 });
	assert.equal(bildirim, 1);
	// Zaten sifirsa ikinci bildirim yok.
	resetPlayerClock();
	assert.equal(bildirim, 1);
	unsubscribe();
});
