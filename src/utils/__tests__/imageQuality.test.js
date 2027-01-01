const { test } = require("node:test");
const assert = require("node:assert/strict");
const { initialQualityFor } = require("../playerSettingsDefaults");

test("tvstick low ile baslar, tv ve telefon high", () => {
	assert.equal(initialQualityFor("tvstick"), "low");
	assert.equal(initialQualityFor("tv"), "high");
	assert.equal(initialQualityFor("phone"), "high");
	assert.equal(initialQualityFor(undefined), "high");
});

test("performans modu acikken her cihazda low", () => {
	assert.equal(initialQualityFor("tv", true), "low");
	assert.equal(initialQualityFor("phone", true), "low");
	assert.equal(initialQualityFor("tvstick", true), "low");
});

test("performans modu kapaliyken tier belirler", () => {
	assert.equal(initialQualityFor("tvstick", false), "low");
	assert.equal(initialQualityFor("tv", false), "high");
	assert.equal(initialQualityFor("phone", false), "high");
});
