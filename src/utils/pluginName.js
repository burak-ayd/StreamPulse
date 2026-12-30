/*
 * İçerik → eklenti adı çözümü (madde 5, saf modül).
 *
 * Kök neden: kaynak alan adları (ör. `s231.lol`) birer YANSI (mirror)
 * alan adıdır; eski kod `hostname.split('.')[0]` ile bunu eklenti adı
 * sanıp kaydediyordu. Alan adı tahmini kaldırıldı: bilinen site adları +
 * bilinen yansı önekleri dışında `null` döner.
 */

/** Bilinen yansı öneki → gerçek eklenti adı. Sırayla denenir. */
export const MIRROR_PLUGIN_PREFIXES = [
	["s231", "hdfilmcehennemi"],
];

/** Bilinen eklenti site adı → eklenti adı (hostname içinde aranır). */
const KNOWN_PLUGINS = [
	"dizibox",
	"hdfilmcehennemi",
	"filmmodu",
	"dizipal",
	"sezonlukdizi",
	"diziyou",
	"sinefy",
	"fullhdfilmizlesene",
];

/** Dolu plugin alanı yansı önekiyse gerçek ada taşınır (hatalı eski kayıt).
 *  Case-sensitive'dı: "S231" yazımlı kayıt eşleşmiyor, ham "S231" adıyla
 *  detay fetch'i 404'te sessizce null'a düşüyor, Özet/Oyuncular/Bildirim
 *  gizleniyordu (Tur 12 keşif raporu). Küçük harfe indirip eşleştir. */
function fixPluginValue(plugin) {
	if (typeof plugin !== "string") return null;
	const lower = plugin.toLowerCase();
	for (const [prefix, name] of MIRROR_PLUGIN_PREFIXES) {
		if (lower.includes(prefix)) return name;
	}
	return plugin;
}

/** URL'nin alan adı (protokol yoksa metnin kendisi). */
function hostOf(rawUrl) {
	const s = String(rawUrl);
	const m = s.match(/^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i);
	return (m ? m[1] : s).toLowerCase();
}

/** Alan adından bilinen eklenti adı (yoksa null). Yol adı yanlış eşleşmesin. */
function pluginFromUrl(rawUrl) {
	if (!rawUrl) return null;
	const host = hostOf(rawUrl);
	for (const [prefix, plugin] of MIRROR_PLUGIN_PREFIXES) {
		if (host.includes(prefix)) return plugin;
	}
	for (const name of KNOWN_PLUGINS) {
		if (host.includes(name)) return name;
	}
	return null;
}

/**
 * @param {object|null} item — {plugin?, url?, seriesUrl?, id?}
 * @returns {string|null} eklenti adı ya da null (tahmin yok)
 */
export function resolvePluginName(item) {
	if (!item) return null;
	const rawUrl =
		item.url ||
		item.seriesUrl ||
		(typeof item.id === "string" ? item.id : "");
	const urlPlugin = pluginFromUrl(rawUrl);

	let stored = null;
	// `pluginName` alanı native indirme kayıtlarında kullanılıyor.
	if (item.pluginName && typeof item.pluginName === "string") {
		stored = fixPluginValue(item.pluginName);
	}
	if (!stored && item.plugin && typeof item.plugin === "string") {
		stored = fixPluginValue(item.plugin);
	}

	// URL'nin alan adı kaynağın kendisini söyler; kayıttaki `plugin` seçili
	// platform fallback'iyle yazılmış eski/yanlış kayıt olabilir (404).
	// Aynı markanın daha özel adı ("DiziPalPlus") korunur.
	if (urlPlugin) {
		if (
			stored &&
			stored !== urlPlugin &&
			stored.toLowerCase().startsWith(urlPlugin)
		) {
			return stored;
		}
		return urlPlugin;
	}
	// Bilinmeyen host → tahmin YOK (madde 5'in kök nedeni buydu).
	return stored;
}

/** Rozet/listeler için: ham yansı adı ("S231") çözülür; bilinmiyorsa ham
 *  değer korunur (null → davranış değişmesin). */
export function normalizePluginValue(plugin) {
	return resolvePluginName({ plugin }) || plugin || null;
}

/**
 * Spor eklentisi mi? (ArdaSpor, MahsunSports, PapazSports, SelcukSports...)
 *
 * Backend eklenti listesinde tür alanı yok: canlı maç/kanal siteleri
 * yalnızca ad ve açıklamadaki "spor/sport" ile ayırt edilebiliyor.
 * Bu eklentiler aramada KULLANILMAZ — film/dizi katalogları yok.
 *
 * @param {{name?: string, description?: string}|null} plugin
 */
export function isSportPlugin(plugin) {
	if (!plugin) return false;
	const metin = `${plugin.name || ""} ${plugin.description || ""}`;
	return /spor|sport/i.test(metin);
}

/**
 * Eklenti listesinden ARAMAYA UYGUN kaynak adları: spor eklentileri hariç.
 * Arama ekranı (ön filtre) ve arama isteği aynı listeyi kullanır.
 *
 * @param {Array<{name?: string, description?: string}>} list
 * @returns {string[]}
 */
export function contentPluginNames(list) {
	return (Array.isArray(list) ? list : [])
		.filter((p) => p?.name && !isSportPlugin(p))
		.map((p) => p.name);
}
