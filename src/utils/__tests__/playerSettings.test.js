const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
	defaultLocalProxy,
	defaultPerformanceMode,
	resolvePlayerSettings,
} = require("../playerSettingsDefaults");

const DEFAULTS = {
	seekDuration: 10,
	localProxy: true,
	performanceMode: false,
};

test("cihaz bazli varsayilanlar", () => {
	// Ölçümde TTFF regresyonu görüldüğü için yerel vekil tüm sınıflarda kapalı başlar.
	assert.equal(defaultLocalProxy("tvstick"), false);
	assert.equal(defaultLocalProxy("tv"), false);
	assert.equal(defaultLocalProxy("phone"), false);
	assert.equal(defaultLocalProxy(undefined), false);

	assert.equal(defaultPerformanceMode("tvstick"), true);
	assert.equal(defaultPerformanceMode("tv"), false);
	assert.equal(defaultPerformanceMode("phone"), false);
	assert.equal(defaultPerformanceMode(undefined), false);
});

test("kayit yoksa tvstick varsayilanlari", () => {
	const s = resolvePlayerSettings(DEFAULTS, null, "tvstick");
	assert.equal(s.localProxy, false);
	assert.equal(s.performanceMode, true);
	assert.equal(s.seekDuration, 10);
});

test("kayit yoksa tv ve telefon varsayilanlari", () => {
	for (const tier of ["tv", "phone"]) {
		const s = resolvePlayerSettings(DEFAULTS, null, tier);
		// Yerel vekil ölçümde TTFF regresyonu yaptığı için kapalı başlar.
		assert.equal(s.localProxy, false);
		assert.equal(s.performanceMode, false);
	}
});

test("kullanicinin kayitli degeri tier varsayilanini ezer", () => {
	const tvstick = resolvePlayerSettings(
		DEFAULTS,
		{ localProxy: true, performanceMode: false },
		"tvstick",
	);
	assert.equal(tvstick.localProxy, true);
	assert.equal(tvstick.performanceMode, false);

	const phone = resolvePlayerSettings(
		DEFAULTS,
		{ localProxy: false, performanceMode: true },
		"phone",
	);
	assert.equal(phone.localProxy, false);
	assert.equal(phone.performanceMode, true);
});

test("eksik alanlar tier varsayilanina duser, digerleri korunur", () => {
	const s = resolvePlayerSettings(
		DEFAULTS,
		{ seekDuration: 30, localProxy: undefined },
		"tvstick",
	);
	assert.equal(s.seekDuration, 30);
	assert.equal(s.localProxy, false);
	assert.equal(s.performanceMode, true);
});
