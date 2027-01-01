const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fallbackTier } = require("../deviceTierFallback");

test("modul yoksa telefon fallback'i", () => {
	assert.deepEqual(fallbackTier(false), {
		tier: "phone",
		isTv: false,
		isLowRam: false,
		memoryClassMb: 0,
		maxDecodeHeight: 0,
		cores: 0,
	});
});

test("modul yoksa TV fallback'i", () => {
	assert.equal(fallbackTier(true).tier, "tv");
	assert.equal(fallbackTier(true).isTv, true);
});

test("Platform.isTV undefined ise phone", () => {
	assert.equal(fallbackTier(undefined).tier, "phone");
});
