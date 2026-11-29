const { test } = require("node:test");
const assert = require("node:assert/strict");
const { isSportPlugin, contentPluginNames } = require("../pluginName");

test("sportsPluginsDetected", () => {
	for (const name of [
		"ArdaSpor",
		"MahsunSports",
		"PapazSports",
		"SelcukSports",
	]) {
		assert.equal(isSportPlugin({ name }), true, name);
	}
	assert.equal(
		isSportPlugin({ name: "X", description: "canlı maç ve TV kanalları spor" }),
		true,
	);
});

test("contentPluginsNotSports", () => {
	for (const name of [
		"HDFilmCehennemi",
		"DiziPal",
		"SinemaCX",
		"SelcukFlix",
		"FullHDFilmizlesene",
	]) {
		assert.equal(isSportPlugin({ name }), false, name);
	}
	assert.equal(isSportPlugin(null), false);
	assert.equal(isSportPlugin({}), false);
});

test("contentPluginNamesDropsSportsAndEmpty", () => {
	// Backend `/api/plugins` yanıtındaki gerçek isimler (spor olanlar hariç).
	const list = [
		{ name: "ArdaSpor", description: "canlı maç ve TV kanalları" },
		{ name: "DiziMom" },
		{ name: "MahsunSports" },
		{ name: "HDFilmCehennemi" },
		{ description: "adı yok" },
		null,
	];
	assert.deepEqual(contentPluginNames(list), [
		"DiziMom",
		"HDFilmCehennemi",
	]);
	assert.deepEqual(contentPluginNames(null), []);
	assert.deepEqual(contentPluginNames([]), []);
});