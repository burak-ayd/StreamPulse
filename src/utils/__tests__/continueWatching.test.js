const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createContinueWatchingBatcher } = require("../continueWatchingBatcher");

function sahteYazici() {
	const yazilanlar = [];
	let bildirim = 0;
	const batcher = createContinueWatchingBatcher({
		write: async (item) => {
			yazilanlar.push(item);
		},
		notify: () => {
			bildirim += 1;
		},
	});
	return { batcher, yazilanlar, bildirimAl: () => bildirim };
}

test("flush olmadan yazim ve bildirim yok", () => {
	const { batcher, yazilanlar, bildirimAl } = sahteYazici();
	batcher.queue({ id: "a", currentTime: 12 });
	batcher.queue({ id: "a", currentTime: 17 });
	assert.equal(batcher.hasPending(), true);
	assert.equal(yazilanlar.length, 0);
	assert.equal(bildirimAl(), 0);
	batcher.cancel();
});

test("flush sonrasi tek yazim, ayni id icin en son deger, tek bildirim", async () => {
	const { batcher, yazilanlar, bildirimAl } = sahteYazici();
	batcher.queue({ id: "a", currentTime: 12 });
	batcher.queue({ id: "a", currentTime: 17 });
	batcher.queue({ id: "b", currentTime: 3 });
	await batcher.flush();
	assert.equal(yazilanlar.length, 2);
	assert.deepEqual(
		yazilanlar.find((x) => x.id === "a"),
		{ id: "a", currentTime: 17 },
	);
	assert.equal(bildirimAl(), 1);
	assert.equal(batcher.hasPending(), false);
	// Bekleyen yokken flush tekrar yazmaz/bildirmez.
	await batcher.flush();
	assert.equal(yazilanlar.length, 2);
	assert.equal(bildirimAl(), 1);
});

test("completed: true yaziciya aynen iletilir (silme karari storage'da)", async () => {
	const { batcher, yazilanlar, bildirimAl } = sahteYazici();
	batcher.queue({ id: "a", currentTime: 500, completed: true });
	await batcher.flush();
	assert.deepEqual(yazilanlar, [{ id: "a", currentTime: 500, completed: true }]);
	assert.equal(bildirimAl(), 1);
});

test("cancel bekleyeni ve zamanlayiciyi birakir", async () => {
	const { batcher, yazilanlar, bildirimAl } = sahteYazici();
	batcher.queue({ id: "a", currentTime: 12 });
	batcher.cancel();
	assert.equal(batcher.hasPending(), false);
	await batcher.flush();
	assert.equal(yazilanlar.length, 0);
	assert.equal(bildirimAl(), 0);
});

test("periyodik sure dolunca kendiliginden yazar", async () => {
	let simdi = 1000;
	const yazilanlar = [];
	let bildirim = 0;
	const batcher = createContinueWatchingBatcher({
		write: async (item) => {
			yazilanlar.push(item);
		},
		notify: () => {
			bildirim += 1;
		},
		now: () => simdi,
		periodMs: 20,
	});
	batcher.queue({ id: "a", currentTime: 12 });
	assert.equal(yazilanlar.length, 0);
	await new Promise((r) => setTimeout(r, 60));
	assert.equal(yazilanlar.length, 1);
	assert.equal(yazilanlar[0].currentTime, 12);
	assert.equal(bildirim, 1);
	batcher.cancel();
});
