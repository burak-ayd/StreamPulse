const { test } = require("node:test");
const assert = require("node:assert/strict");
const { formatRemainingTime } = require("../formatters");

test("kalanSureDakika", () => {
	assert.equal(formatRemainingTime(23), "23 dk kaldı");
});

test("kalanSureSaatli", () => {
	assert.equal(formatRemainingTime(74), "1 sa 14 dk kaldı");
	assert.equal(formatRemainingTime(120), "2 sa kaldı");
});

test("kalanSureYoksaBos", () => {
	assert.equal(formatRemainingTime(0), "");
	assert.equal(formatRemainingTime(-5), "");
	assert.equal(formatRemainingTime(null), "");
});
