const { test } = require("node:test");
const assert = require("node:assert/strict");
const { bufferConfigFor } = require("../playerBuffers");

test("tier eslemesi", () => {
	const stick = bufferConfigFor({ tier: "tvstick" });
	assert.equal(stick.minBufferMs, 30000);
	assert.equal(stick.maxBufferMs, 60000);
	assert.equal(stick.bufferForPlaybackMs, 5000);
	assert.equal(stick.bufferForPlaybackAfterRebufferMs, 8000);
	assert.equal(stick.backBufferDurationMs, 0);

	const tv = bufferConfigFor({ tier: "tv" });
	assert.equal(tv.minBufferMs, 40000);
	assert.equal(tv.maxBufferMs, 75000);
	assert.equal(tv.bufferForPlaybackMs, 2500);
	assert.equal(tv.bufferForPlaybackAfterRebufferMs, 5000);
	assert.equal(tv.backBufferDurationMs, 5000);

	const phone = bufferConfigFor({ tier: "phone" });
	assert.equal(phone.minBufferMs, 30000);
	assert.equal(phone.maxBufferMs, 60000);
	assert.equal(phone.bufferForPlaybackMs, 2500);
	assert.equal(phone.bufferForPlaybackAfterRebufferMs, 5000);
	assert.equal(phone.backBufferDurationMs, 5000);
});

test("tier yoksa isTv fallback", () => {
	assert.deepEqual(bufferConfigFor({ isTv: true }), bufferConfigFor({ tier: "tv" }));
	assert.deepEqual(bufferConfigFor({ isTv: false }), bufferConfigFor({ tier: "phone" }));
	assert.deepEqual(bufferConfigFor(), bufferConfigFor({ tier: "phone" }));
});

test("bilinmeyen tier telefona duser", () => {
	assert.deepEqual(
		bufferConfigFor({ tier: "tablet", isTv: true }),
		bufferConfigFor({ tier: "phone" }),
	);
	assert.deepEqual(bufferConfigFor({ tier: "" }), bufferConfigFor({ tier: "phone" }));
});

test("tampon invariants", () => {
	for (const tier of ["tvstick", "tv", "phone", undefined]) {
		const c = bufferConfigFor({ tier });
		assert.ok(c.minBufferMs < c.maxBufferMs);
		assert.ok(c.bufferForPlaybackMs <= c.minBufferMs);
		assert.ok(c.bufferForPlaybackAfterRebufferMs <= c.maxBufferMs);
	}
});

test("qualityCap yok sayilir", () => {
	assert.deepEqual(
		bufferConfigFor({ tier: "tv", qualityCap: 480 }),
		bufferConfigFor({ tier: "tv" }),
	);
});

test("performans modu tvstick profilini zorlar", () => {
	assert.deepEqual(
		bufferConfigFor({ tier: "tv", performanceMode: true }),
		bufferConfigFor({ tier: "tvstick" }),
	);
	assert.deepEqual(
		bufferConfigFor({ tier: "phone", performanceMode: true }),
		bufferConfigFor({ tier: "tvstick" }),
	);
	assert.deepEqual(
		bufferConfigFor({ tier: "tv", performanceMode: false }),
		bufferConfigFor({ tier: "tv" }),
	);
});
