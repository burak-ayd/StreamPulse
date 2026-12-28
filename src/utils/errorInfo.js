/**
 * Hata → ekranda gösterilecek "düzenlenmiş mesaj" + "teknik kod".
 *
 * Amaç: kullanıcı ne olduğunu anlasın, geliştirici de hangi kodun
 * patladığını tek bakışta görsün. Kod HİÇBİR ZAMAN gizlenmez; yoksa
 * "hata oldu ama neden?" sorusu yine cevapsız kalır.
 */

/**
 * @param {unknown} error - Error | string | API hata nesnesi | null
 * @param {string} [yedek] - hata yoksa/boşsa gösterilecek mesaj
 * @returns {{ mesaj: string, kod: string|null }}
 */
export function hataBilgisi(error, yedek = "Beklenmeyen bir hata oluştu.") {
	if (!error) return { mesaj: yedek, kod: null };

	if (typeof error === "string") {
		const metin = error.trim();
		return metin ? { mesaj: metin, kod: null } : { mesaj: yedek, kod: null };
	}

	const parcalar = [];
	if (error.code != null && error.code !== "") parcalar.push(String(error.code));
	if (error.status != null) parcalar.push(`HTTP ${error.status}`);
	if (error.statusCode != null) parcalar.push(`HTTP ${error.statusCode}`);
	if (error.reason) parcalar.push(String(error.reason));
	if (!parcalar.length && error.name && error.name !== "Error") {
		parcalar.push(error.name);
	}

	const mesaj =
		(typeof error.message === "string" && error.message.trim()) ||
		(typeof error.detail === "string" && error.detail.trim()) ||
		(typeof error.errorString === "string" && error.errorString.trim()) ||
		yedek;

	return { mesaj, kod: parcalar.length ? parcalar.join(" · ") : null };
}
