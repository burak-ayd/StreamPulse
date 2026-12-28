const { test } = require("node:test");
const assert = require("node:assert/strict");
const { hataBilgisi } = require("../errorInfo");

test("string hata mesaj olarak döner, kod yok", () => {
	const h = hataBilgisi("Kategori yüklenemedi");
	assert.equal(h.mesaj, "Kategori yüklenemedi");
	assert.equal(h.kod, null);
});

test("boş/null hata yedek mesajı verir", () => {
	assert.equal(hataBilgisi(null).mesaj, "Beklenmeyen bir hata oluştu.");
	assert.equal(hataBilgisi("   ", "Yedek").mesaj, "Yedek");
});

test("Error: ad + mesaj ayrılır", () => {
	const e = new TypeError("Cannot read property 'x' of undefined");
	const h = hataBilgisi(e);
	assert.equal(h.mesaj, "Cannot read property 'x' of undefined");
	assert.equal(h.kod, "TypeError");
});

test("API hata nesnesi: status + reason + code koda girer", () => {
	const h = hataBilgisi({
		message: "Sunucu hatası",
		status: 502,
		reason: "server",
		code: "E_UPSTREAM",
	});
	assert.equal(h.mesaj, "Sunucu hatası");
	assert.equal(h.kod, "E_UPSTREAM · HTTP 502 · server");
});

test("mesajı olmayan nesne detail'a düşer", () => {
	const h = hataBilgisi({ detail: "Kanal bulunamadı", status: 404 });
	assert.equal(h.mesaj, "Kanal bulunamadı");
	assert.equal(h.kod, "HTTP 404");
});
