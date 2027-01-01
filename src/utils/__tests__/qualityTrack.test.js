const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
	highestVariant,
	qualityTrackFor,
	variantHeight,
} = require("../qualityTrack");

const VARIANTS = [
	{ id: "640x360@1200000", resolution: "640x360", bandwidth: 1200000 },
	{ id: "1280x720@2800000", resolution: "1280x720", bandwidth: 2800000 },
	{ id: "1920x1080@5000000", resolution: "1920x1080", bandwidth: 5000000 },
];

test("variantHeight cozunurluk metninden yukseklik", () => {
	assert.equal(variantHeight(VARIANTS[1]), 720);
	assert.equal(variantHeight({ resolution: "1920x1080" }), 1080);
	assert.equal(variantHeight({ resolution: "bozuk" }), null);
	assert.equal(variantHeight(null), null);
});

test("highestVariant en yuksek bitrate", () => {
	assert.equal(highestVariant(VARIANTS).id, "1920x1080@5000000");
	assert.equal(highestVariant([]), null);
	assert.equal(highestVariant(undefined), null);
});

test("secili varyant resolution prop'una yukseklik olarak esler", () => {
	assert.deepEqual(qualityTrackFor("1280x720@2800000", VARIANTS), {
		type: "resolution",
		value: "720",
	});
});

test("vod otomatik = en yuksek kalite", () => {
	assert.deepEqual(qualityTrackFor(null, VARIANTS), {
		type: "resolution",
		value: "1080",
	});
});

test("canli otomatik = gercek ABR", () => {
	assert.deepEqual(qualityTrackFor(null, VARIANTS, { live: true }), {
		type: "auto",
	});
});

test("bilinmeyen id / bos liste / cozunurluksuz varyant = auto", () => {
	assert.deepEqual(qualityTrackFor("yok@1", VARIANTS), { type: "auto" });
	assert.deepEqual(qualityTrackFor(null, []), { type: "auto" });
	assert.deepEqual(
		qualityTrackFor("x@1", [{ id: "x@1", bandwidth: 1 }]),
		{ type: "auto" },
	);
});
