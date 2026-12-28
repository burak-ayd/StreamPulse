import { FontFamily, Palette } from "@/constants/theme";
import VideoPlayer from "@/components/player/VideoPlayer";
import { extractVideoSources, fetchPluginDetail } from "@/services/api";
import { reportError } from "@/services/errorReporter";
import {
	LIVE_ERROR_REASON,
	fetchLiveStreams,
	oynatilabilirAkislaraCevir,
} from "@/services/liveApi";
import { DownloadManager } from "@/services/downloadManager";
import { localMediaExists } from "@/utils/localPlayback";
import { matchesResumeEntry } from "@/utils/resumeMatch";
import { resolvePluginName } from "@/utils/pluginName";
import { addToWatchHistory, getContinueWatching } from "@/utils/storage";
import { resetBrightness } from "@/utils/deviceControls";
import {
	lockPlayerOrientation,
	restoreAppOrientation,
} from "@/utils/orientation";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { Stack, useLocalSearchParams, usePathname, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import ErrorScreen from "@/components/common/ErrorScreen";
import TVPressable from "@/components/common/TVPressable";
import {
	ActivityIndicator,
	BackHandler,
	Linking,
	StyleSheet,
	Text,
	View,
} from "react-native";

/**
 * Sezon/bölüm numarasını içerik URL'sinden çıkarır.
 *
 * ⚠️ Neden gerekli: bölüm bağlantısı doğrudan (arama sonucu, favoriler,
 * paylaşılan link) açılabiliyor. Bu durumda `params.season` /
 * `params.episode` BOŞ gelir, `seriesInfo` de sezon/bölüm taşımaz ve
 * izleme geçmişine `season` / `episode` alanları boş yazılır → profil
 * ekranında "S1:B4" etiketi gösterilemez.
 *
 * Desteklenen yaygın desenler:
 *   .../sezon-1/bolum-2/     .../sezon/1/bolum/2
 *   .../season-1/episode-2
 *
 * @param {string} url
 * @returns {{season?: number, episode?: number}}
 */
function seasonEpisodeFromUrl(url) {
	if (typeof url !== "string" || url.length === 0) return {};
	const s = Number(
		url.match(/\bsezon[-\/](\d+)/i)?.[1] ??
			url.match(/\bseason[-\/](\d+)/i)?.[1],
	);
	const e = Number(
		url.match(/\bbolum[-\/](\d+)/i)?.[1] ??
			url.match(/\bepisode[-\/](\d+)/i)?.[1],
	);
	return {
		...(Number.isInteger(s) && s > 0 ? { season: s } : {}),
		...(Number.isInteger(e) && e > 0 ? { episode: e } : {}),
	};
}

export default function PlayerScreen() {
	const params = useLocalSearchParams();
	const router = useRouter();
	const pathname = usePathname();
	const targetUrl = params.url;
	/*
	 * İçeriğin SAYFA adresi: kayıtlara (devam et / geçmiş) yazılan tek adres.
	 * Yerel indirme yolu cihaza özeldir — buluta giderse diğer cihaz
	 * indirmediği dosyayı oynatmaya çalışır.
	 */
	const pageUrl = (() => {
		const aday = params.pageUrl || targetUrl;
		return typeof aday === "string" && /^https?:/i.test(aday) ? aday : null;
	})();
	const title = params.title || "Video";
	const subtitle = params.subtitle || "";
	const poster = params.poster || null;
	const contentId = params.id || null;
	const contentType = params.type || (params.episode ? "episode" : "movie");
	const [dynamicNextEpisode, setDynamicNextEpisode] = useState(null);
	/*
	 * Canlı TV'de `embed: true` akışlar (spor kanalları): HLS değil, oynatıcı
	 * SAYFASI. `react-native-video`'ya verilmezler; tarayıcıda açılırlar.
	 */
	const [embedUrl, setEmbedUrl] = useState(null);
	/*
	 * "Yeniden Dene" taze liste getirdiğinde `VideoPlayer`'ı SIFIRDAN kurmak
	 * için sayaç (`key`): eski oynatıcının hata defteri, ölü adres kaydı ve
	 * kaynak indeksi taşınmaz.
	 */
	const [reloadNonce, setReloadNonce] = useState(0);
	/*
	 * ── Canlı TV dalı ──
	 *
	 * `params.live` = kanal slug'ı (`live.jsx` → `handleChannelPress`).
	 * Doluluğu bir "canlı yayın modu" bayrağı gibi kullanıyoruz: film/dizi
	 * akışı `params.url` ile gelir ve canlı TV'nin `url` parametresi YOKTUR,
	 * çünkü adresi kanal değil, `fetchLiveStreams` cevabındaki akış kaydıdır.
	 * `isCanli` bu yüzden `!targetUrl`'den değil `params.live`'dan türetilir:
	 * aksi halde "adres yok" hatasını "canlı TV" sanardık.
	 */
	const liveKanalId = params.live || null;
	const isCanli = Boolean(liveKanalId);
	/*
	 * Başlangıç akışı indeksi. `live.jsx` artık indeks GÖNDERMİYOR: kanala
	 * basınca 1. kaynak (0) ile açılır, diğer kaynaklar oynatıcının "Kaynak"
	 * menüsünden seçilir. Parametre yine okunur (dış bağlantı/paylaşım
	 * indeksle gelebilir) ve sıra KORUNUR: yeniden sıralama yapılmaz, çünkü
	 * TrackSelectionModal'daki liste oynatıcıdaki sırayla aynı olmalı ve
	 * otomatik yedek geçişi bu sıradan ilerlemeli.
	 *
	 * `Number(...)` geçersiz/NaN dönerse 0'a düşürülür: sıra dışı bir
	 * indeks, sessizce "ilk akıştan başla" demekten kötüdür.
	 */
	const liveBaslangicIndeks = (() => {
		if (!isCanli) return 0;
		const ham = Number(params.liveStreamIndex);
		return Number.isInteger(ham) && ham >= 0 ? ham : 0;
	})();
	const seriesInfo = useMemo(() => {
		let base = null;
		if (params.seriesInfo) {
			base =
				typeof params.seriesInfo === "string"
					? JSON.parse(params.seriesInfo)
					: params.seriesInfo;
		} else if (params.seriesId || params.season || params.episode) {
			base = {
				seriesId: params.seriesId || params.id,
				seriesTitle: params.seriesTitle || params.title,
				seriesUrl:
					params.seriesUrl ||
					(params.seriesId &&
					(String(params.seriesId).startsWith("http") ||
						String(params.seriesId).startsWith("/"))
						? params.seriesId
						: undefined),
				plugin: params.plugin,
				season: params.season ? Number(params.season) : undefined,
				episode: params.episode ? Number(params.episode) : undefined,
				episodeTitle: params.episodeTitle,
				totalEpisodes: params.totalEpisodes
					? Number(params.totalEpisodes)
					: undefined,
				nextEpisode: params.nextEpisode
					? typeof params.nextEpisode === "string"
						? JSON.parse(params.nextEpisode)
						: params.nextEpisode
					: undefined,
			};
		}
		if (base && !base.nextEpisode && dynamicNextEpisode) {
			return { ...base, nextEpisode: dynamicNextEpisode };
		}
		return base;
	}, [
		params.seriesInfo,
		params.seriesId,
		params.seriesUrl,
		params.plugin,
		params.season,
		params.episode,
		params.id,
		params.title,
		params.seriesTitle,
		params.episodeTitle,
		params.totalEpisodes,
		params.nextEpisode,
		dynamicNextEpisode,
	]);
	// Eğer sonraki bölüm bilgisi gelmediyse, dizi detayından otomatik hesapla
	useEffect(() => {
		if (contentType !== "episode") return;
		if (params.nextEpisode) return;
		const sUrl =
			params.seriesUrl ||
			(params.seriesId && String(params.seriesId).startsWith("http")
				? params.seriesId
				: null) ||
			(targetUrl && String(targetUrl).includes("/dizi/")
				? targetUrl.replace(/\/sezon-\d+\/bolum-\d+.*$/, "")
				: null);
		// Madde 5: yansı alan adı kayıtlıysa gerçek eklenti adına düzeltilir.
		const pName =
			resolvePluginName({ plugin: params.plugin, url: sUrl }) || params.plugin;
		const currSeason = params.season ? Number(params.season) : 1;
		const currEpisode = params.episode ? Number(params.episode) : 1;
		if (sUrl && pName) {
			fetchPluginDetail(pName, sUrl)
				.then((detail) => {
					const seasons = detail?.seasons;
					if (seasons && typeof seasons === "object") {
						const currList =
							seasons[String(currSeason)] || seasons[currSeason] || [];
						if (Array.isArray(currList)) {
							const idx = currList.findIndex(
								(e) => Number(e.episode || e.episode_number) === currEpisode,
							);
							if (idx !== -1 && idx + 1 < currList.length) {
								const nextObj = currList[idx + 1];
								setDynamicNextEpisode({
									id: nextObj.id || nextObj.url,
									url: nextObj.url,
									title: nextObj.title,
									season: currSeason,
									episode: Number(
										nextObj.episode ||
											nextObj.episode_number ||
											currEpisode + 1,
									),
									poster: nextObj.poster || poster,
								});
							} else {
								const nextSeasonList = seasons[String(currSeason + 1)];
								if (
									Array.isArray(nextSeasonList) &&
									nextSeasonList.length > 0
								) {
									const nextObj = nextSeasonList[0];
									setDynamicNextEpisode({
										id: nextObj.id || nextObj.url,
										url: nextObj.url,
										title: nextObj.title,
										season: currSeason + 1,
										episode: Number(
											nextObj.episode || nextObj.episode_number || 1,
										),
										poster: nextObj.poster || poster,
									});
								}
							}
						}
					}
				})
				.catch((err) => {
					console.warn("player.jsx nextEpisode çözme hatası:", err);
				});
		}
	}, [
		contentType,
		params.nextEpisode,
		params.seriesUrl,
		params.seriesId,
		params.plugin,
		params.season,
		params.episode,
		targetUrl,
		poster,
	]);
	const [initialTime, setInitialTime] = useState(
		params.currentTime ? Number(params.currentTime) : 0,
	);
	/**
 * CehennemPass progressive MP4 kaynağı mı? Bu kaynak YALNIZ indirme
 * modalında gösterilir; oynatıcıda HLS kaynakları kalır.
 */
function isCehennemPassSource(source) {
	const name = String(source?.result?.name || "").toLowerCase();
	const url = String(source?.result?.url || "").toLowerCase();
	return name.includes("cehennempass") || url.includes("gelsistirire.top");
}
const [sources, setSources] = useState([]);
	// Canlı TV'de `targetUrl` yoktur; yalnız `loading`'in bu yüzden `false`
	// başlaması ekranı "bağlantı bulunamadı" hatasında açardı.
	const [loading, setLoading] = useState(Boolean(targetUrl || liveKanalId));
	// Kaynak tarama geri sayımı (sn). API 30 sn'de iptal eder; kullanıcı
	// "takıldı mı?" diye düşünmeden kalan süreyi görür.
	const [kaynakGeriSayim, setKaynakGeriSayim] = useState(null);
	const [error, setError] = useState(
		!targetUrl && !liveKanalId
			? "Oynatılacak video bağlantısı bulunamadı."
			: null,
	);
	// Hata ekranındaki teknik kod (reason / HTTP / istisna adı).
	const [errorKodu, setErrorKodu] = useState(
		!targetUrl && !liveKanalId ? "no-source" : null,
	);
	// Hata anındaki ek bağlam: panele "hangi içerik / hangi kaynak" olarak gider.
	const [errorEkstra, setErrorEkstra] = useState(null);
	const hataGoster = useCallback((mesaj, kod = null, ekstra = null) => {
		setError(mesaj);
		setErrorKodu(kod);
		setErrorEkstra(ekstra);
	}, []);
	// Film/dizi kaynak taraması: `extractVideoSources` 30 sn'de iptal eder.
	// Canlı TV'de extractor zinciri yok; sayaç gösterilmez.
	useEffect(() => {
		if (!loading || isCanli) {
			// setState'i effect gövdesinde senkron çağırmamak için 0 ms'e erteliyoruz.
			const temizle = setTimeout(() => setKaynakGeriSayim(null), 0);
			return () => clearTimeout(temizle);
		}
		const bitis = Date.now() + 30000;
		const baslat = setTimeout(() => setKaynakGeriSayim(30), 0);
		const sayac = setInterval(() => {
			const kalan = Math.max(0, Math.ceil((bitis - Date.now()) / 1000));
			setKaynakGeriSayim(kalan);
			if (kalan <= 0) clearInterval(sayac);
		}, 1000);
		return () => {
			clearTimeout(baslat);
			clearInterval(sayac);
		};
	}, [loading, isCanli]);

	useEffect(() => {
		async function checkResumePosition() {
			/*
			 * Canlı yayında "kaldığın yerden devam et" YOKTUR. Kanal
			 * yayını her an baştan akar; bir resume değeri oynatıcıyı
			 * pencerenin dışına (veya çok geriye) sıçratırdı. Üstelik
			 * `getContinueWatching()` bir AsyncStorage okuması — canlı TV
			 * açılışında gereksiz.
			 */
			if (isCanli) return;
			if (params.currentTime) {
				setInitialTime(Number(params.currentTime));
				return;
			}
			try {
				const continueData = await getContinueWatching();
				const match = continueData.find((item) =>
					matchesResumeEntry(item, {
						contentId,
						url: targetUrl,
						seriesTitle: seriesInfo?.seriesTitle || title,
						season: seriesInfo?.season,
						episode: seriesInfo?.episode,
					}),
				);
				if (match && match.currentTime > 10) {
					setInitialTime(match.currentTime);
				}
			} catch (err) {
				console.error("Resume pozisyonu kontrol edilirken hata:", err);
			}
		}
		checkResumePosition();
		// `seriesInfo` referansı her useMemo ile yenilendiği için JSON özeti kullanılır.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [contentId, targetUrl, params.currentTime, JSON.stringify(seriesInfo), isCanli]);
	/**
	 * Kaynakları getirir: film/dizi → extractor, canlı TV → M3U akışları.
	 *
	 * ───────────────────────────
	 * ⚠️ CANLI TV EXTRACTOR ZİNCİRİNE GİRMEZ.
	 *
	 * Film/dizi yolunda `extractVideoSources(url)` backend'e
	 * `/api/extract` isteği atar: sunucu `load_item()` → `load_links()`
	 * kazıma zincirini çalıştırır, gömülü oynatıcıyı açar, iframe'i
	 * çözer ve HLS adresini geri döndürür. Canlı TV'de bu zincirin
	 * HİÇBİR ADIMI YOKTUR: `Core/Live` bir `PluginBase` DEĞİLDİR, içerik
	 * sayfası yoktur ve kanal adresi M3U listesinden doğrudan gelir.
	 * Dolayısıyla `/api/extract` çağırmak yalnızca 404 + gereksiz bir tur
	 * demektir; doğru uç `/api/live/streams/{id}`'dir. Bu, ilk mesajdaki
	 * mimari kararın (canlı TV ayrı bir alt sistemdir) FRONTEND karşılığıdır.
	 * ───────────────────────────
	 *
	 * Dönüş `{ kaynaklar, hata }`: hata `null` yerine makine tarafı
	 * `LIVE_ERROR_REASON` taşır, çünkü 404 ("kanal yok — tekrar denemenin
	 * anlamı yok") ile 503/ağ hatası ("yeniden dene") farklı mesaj ister.
	 *
	 * `toPlayerSources` iki eleme yapar: `url` taşımayan satırları ve
	 * HLS OLMAYAN adresleri (web sayfası/YouTube izleme sayfası) atar.
	 * İlk eleme eskiden vardı — tek bir akışın ölü olması listenin
	 * tamamını düşürmez, oynatıcı sıradakini dener. İkinci eleme oynatıcıya
	 * HTML girmesini engeller; onsız ExoPlayer 23002 ("Input does not start
	 * with the #EXTM3U header") basar ve "HLS sanılan mp4" denemesi de
	 * onu kurtaramaz (bkz. `@/utils/hlsUrl`).
	 *
	 * Bir kanalın TÜM akışları elendiğinde bu ayrım önemlidir:
	 * `kaynakHatasi` `null` (istek başarılıydı) döner, ama kullanıcıya
	 * "sunucu akış göndermedi" demek YANLIŞ olur. O yüzden aşağıda elenen
	 * adet de taşınır ve mesaj ayrımı yapılır.
	 *
	 * @returns {Promise<{ kaynaklar: Array, hata: string|null,
	 *                     elenen: number, embed: Array }>}
	 */
	const kaynaklariGetir = useCallback(async (force = false) => {
		if (!isCanli) {
			// Yerel dosya (İndirilenler ekranından açılan kayıt): ALAÇI değil
			// `file://` ya da cihaz içeriği URI'si; HİÇBİR ağ turu yapılmaz.
			const yerelYol =
				targetUrl && !/^https?:/i.test(targetUrl) ? targetUrl : null;
			/*
			 * Yerel yol ELDE OLMAYABİLİR: kullanıcı indirmeyi sildi ya da kayıt
			 * başka bir cihazda oluşturuldu (indirmeler cihaza özeldir). Bu
			 * durumda oynatıcıyı olmayan dosyaya göndermek yerine açık hata
			 * ver — `kaynakHatasiMesaji` bunu ayrı mesaja çevirir.
			 */
			if (yerelYol && !(await localMediaExists(yerelYol))) {
				return { kaynaklar: [], hata: "local-missing", elenen: 0 };
			}
			if (yerelYol) {
				const yerelAlt = params.localSubtitle || null;
				const isHlsMaster = yerelYol.endsWith(".m3u8");
				const isTs = yerelYol.endsWith(".ts");
				return {
					kaynaklar: [
						{
							extractor: "Yerel İndirme",
							result: {
								name: "Yerel Dosya",
								url: yerelYol,
								type: isHlsMaster ? "m3u8" : isTs ? undefined : "mp4",
								is_hls: isHlsMaster,
								subtitles: yerelAlt
									? [{ name: "Yerel Altyazı", url: yerelAlt }]
									: [],
							},
						},
					],
					hata: null,
					elenen: 0,
				};
			}
			/*
			 * ── Çevrimdışı oynatma (Faz 5, madde 14) ──────────────────
			 *
			 * İçerik (film: id/url; dizi: seriesId + sezon/bölüm) için
			 * tamamlanmış bir indirme varsa yerel dosya TEK kaynak olarak
			 * döndürülür ve `/api/extract` atlanır: ofiste/veri bitmiş
			 * telefonda "içerik zaten elimde" dururken sunucu turu
			 * gereksizdir ve ağ yokken extract çöker. Altyazı indirilmişse
			 * `.srt` yolu da kaynağa verilir (`useSubtitles` bunu harici
			 * altyazı olarak yükler). Çevrimiçi izlemek isteyen kullanıcının
			 * indirmeyi listeden silmesi yeterlidir (ruling: Faz 5).
			 */
			const localDownload = await DownloadManager.findCompletedDownload({
				contentId,
				url: targetUrl,
				seriesId: seriesInfo?.seriesId,
				seriesTitle: seriesInfo?.seriesTitle || title,
				season: seriesInfo?.season,
				episode: seriesInfo?.episode,
			});
			if (localDownload?.filePath) {
				const subtitles = localDownload.subtitlePath
					? [{ name: localDownload.subtitleLang || "Yerel Altyazı", url: localDownload.subtitlePath }]
					: [];
				// İndirme biçimleri:
				//  • HLS klasörü → filePath master.m3u8 (ExoPlayer yerel HLS'i,
				//    ses rendition'ları dahil, ağdan oynatır gibi oynatır)
				//  • tek dosya → .mp4/.ts (eski indirmeler)
				const isHlsMaster = localDownload.filePath.endsWith(".m3u8");
				const isTs = localDownload.filePath.endsWith(".ts");
				return {
					kaynaklar: [
						{
							extractor: "Yerel İndirme",
							result: {
								name: "Yerel Dosya",
								url: localDownload.filePath,
								type: isHlsMaster ? "m3u8" : isTs ? undefined : "mp4",
								is_hls: isHlsMaster,
								subtitles,
							},
						},
					],
					hata: null,
					elenen: 0,
				};
			}
			const extracted = await extractVideoSources(targetUrl, { amac: "oynat" });
			/*
			 * CehennemPass progressive MP4 YALNIZ indirme modalında sunulur
			 * (tek dosya indirme için ideal); oynatıcıda HLS kaynakları kalır
			 * (kullanıcı isteği — oynatıcıda kalite/ses seçimi çalışsın).
			 */
			const oynatilabilir = extracted.filter((s) => !isCehennemPassSource(s));
			return { kaynaklar: oynatilabilir, hata: null, elenen: 0 };
		}
		const sonuc = await fetchLiveStreams(liveKanalId, { force });
		if (!sonuc?.ok) {
			return { kaynaklar: [], hata: sonuc?.reason || null, elenen: 0, embed: [] };
		}
		const { kaynaklar, elenen, embed } = oynatilabilirAkislaraCevir(
			sonuc.streams,
		);
		return { kaynaklar, hata: null, elenen, embed };
	}, [isCanli, liveKanalId, targetUrl, contentId, seriesInfo, title, params.localSubtitle]);
	/** Makine tarafı hata sınıfını kullanıcı metnine çevirir. */
	const canliHataMesaji = useCallback(
		(reason) =>
			reason === LIVE_ERROR_REASON.NOT_FOUND
				? "Kanal bulunamadı."
				: "Bu kanal için yayın akışı alınamadı.",
		[],
	);
	/**
	 * Boş kaynak listesinin kullanıcı metnini ÜÇ AYRI ANLAMI ayırt ederek
	 * TEK yerden üretir.
	 *
	 * ⚠️ Neden ayrı fonksiyon: bu kararı YERDE İKİ AYRI YERDE kopyalamak
	 * (bir kez açılış `useEffect`'inde, bir kez "Tekrar Dene" düğmesinde)
	 * tam olarak bu dosyanın başındaki uyarının konusu: iki kopya
	 * ayrışırsa birinde "yayın adresi geçersiz" görünürken diğerinde
	 * "yayın akışı alınamadı" görünür ve hangi mesajın doğru olduğu
	 * belirsizleşir.
	 *
	 *   · `!isCanli`        → film/dizi yolu
	 *   · `elenen > 0`      → sunucu akış GÖNDERDİ ama hepsi web sayfasıydı.
	 *                         Bu bir yayın kesintisi DEĞİL, M3U'da
	 *                         düzeltilecek bir satırdır; ayrı söylenmeli.
	 *   · `kaynakHatasi`    → istek başarısız (404 / ağ / sunucu)
	 *
	 * @param {string|null} kaynakHatasi
	 * @param {number} elenen - `hlsOynatilabilirMi` filtresinin attığı akış sayısı
	 * @returns {string}
	 */
	const kaynakHatasiMesaji = useCallback(
		(kaynakHatasi, elenen) => {
			if (kaynakHatasi === "local-missing")
				return "İndirilen dosya cihazda bulunamadı. İçeriği çevrimiçi izlemek için indirmeleri açıp kaydı silin.";
			if (!isCanli) return "Bu içerik için video kaynağı bulunamadı.";
			if (elenen > 0)
				return "Bu kanalın yayın adresi geçersiz. Lütfen daha sonra tekrar deneyin.";
			return canliHataMesaji(kaynakHatasi);
		},
		[isCanli, canliHataMesaji],
	);
	const loadSources = useCallback(async ({ force = false } = {}) => {
		if (!targetUrl && !liveKanalId) {
			hataGoster("Oynatılacak video bağlantısı bulunamadı.", "no-source", {
				kaynak_hatasi: "no-source",
			});
			setLoading(false);
			return;
		}
		try {
			setLoading(true);
			setError(null);
			setErrorKodu(null);
			setErrorEkstra(null);
			const {
				kaynaklar: extracted,
				hata: kaynakHatasi,
				elenen,
				embed = [],
			} = await kaynaklariGetir(force);
			if (Array.isArray(extracted) && extracted.length > 0) {
				setEmbedUrl(null);
				// `embed` kaynaklar listede EN SONDA durur: oynatıcı ilk
				// index'ten başlar, otomatik yedekleme onları atlar; yalnızca
				// kullanıcı kaynak menüsünden seçince tarayıcı açılır.
				setSources(extracted.concat(embed));
				// Canlı TV izleme geçmişine yazılmaz (bkz. `VideoPlayer`
				// → `isLive` yorumu: bölüm/süre kavramı yok).
				if (isCanli) return;
				// Add to watch history (recent play)
				if (contentId || title) {
					/*
					 * ⚠️ Sezon/bölüm yedeği.
					 *
					 * `seriesInfo` yalnızca dizi sayfasından gelindiğinde
					 * doludur. Bölüm bağlantısı doğrudan açıldığında
					 * (arama/favoriler/paylaşım) `params.season` ve
					 * `params.episode` boş gelir ve profil ekranında
					 * "S1:B4" etiketi gösterilemez. URL'den türetiyoruz.
					 */
					const sezonBolum = seasonEpisodeFromUrl(targetUrl);
					if (contentType === "episode") {
						addToWatchHistory({
							id: contentId || targetUrl,
							title: seriesInfo?.seriesTitle || title,
							seriesTitle: seriesInfo?.seriesTitle || title,
							seriesId: seriesInfo?.seriesId,
							season: seriesInfo?.season ?? sezonBolum.season,
							episode: seriesInfo?.episode ?? sezonBolum.episode,
							episodeTitle: seriesInfo?.episodeTitle,
							poster,
							type: "episode",
							url: pageUrl || targetUrl,
							totalEpisodes: seriesInfo?.totalEpisodes,
							overview: subtitle,
							plugin: params.plugin || seriesInfo?.plugin,
						}).catch(() => {});
					} else {
						addToWatchHistory({
							id: contentId || targetUrl,
							title,
							poster,
							type: "movie",
							url: pageUrl || targetUrl,
							overview: subtitle,
							plugin: params.plugin || seriesInfo?.plugin,
						}).catch(() => {});
					}
				}
			} else if (embed.length > 0) {
				// HLS yok ama web oynatıcı sayfası var (spor kanalları).
				setSources([]);
				setEmbedUrl(embed[0].result.url);
			} else {
				hataGoster(
					kaynakHatasiMesaji(kaynakHatasi, elenen),
					kaynakHatasi || (elenen > 0 ? "embed-only" : "no-source"),
					{
						kaynak_hatasi: kaynakHatasi || null,
						elenen_kaynak: elenen,
						embed_sayisi: embed.length,
					},
				);
			}
		} catch (err) {
			console.error("Player loadSources error:", err);
			hataGoster(
				"Video kaynakları alınırken bir hata oluştu.",
				err?.message || "loadSources",
				{ istisna: String(err?.stack || err?.message || err).slice(0, 300) },
			);
		} finally {
			setLoading(false);
		}
	}, [
		targetUrl,
		pageUrl,
		liveKanalId,
		isCanli,
		contentId,
		title,
		subtitle,
		poster,
		contentType,
		seriesInfo,
		params.plugin,
		kaynaklariGetir,
		kaynakHatasiMesaji,
		hataGoster,
	]);
	useEffect(() => {
		// Video oynatıcı açıldığında yatay moda kilitlenir, çıkarken
		// uygulamanın "temel" yönüne döner (TV'de yatay — bkz. sorun 7).
		lockPlayerOrientation().catch(() => {});
		return () => {
			restoreAppOrientation();
		};
	}, []);
	useEffect(() => {
		if (!targetUrl && !liveKanalId) return;
		let isMounted = true;
		kaynaklariGetir()
			.then(
				({
					kaynaklar: extracted,
					hata: kaynakHatasi,
					elenen,
					embed = [],
				}) => {
					if (!isMounted) return;
					if (Array.isArray(extracted) && extracted.length > 0) {
						setEmbedUrl(null);
						// Bkz. `loadSources`: embed kaynaklar listenin sonunda.
						setSources(extracted.concat(embed));
						// Canlı TV izleme geçmişine yazılmaz: ne bölüm ne süre
						// vardır, "Kaldığın Yerden Devam Et" satırı da üretilmez.
						if (isCanli) return;
						if (contentId || title) {
							addToWatchHistory({
								id: contentId || targetUrl,
								title,
								poster,
								overview: subtitle,
								plugin: params.plugin || seriesInfo?.plugin,
							}).catch(() => {});
						}
					} else if (embed.length > 0) {
						// HLS yok, web oynatıcı sayfası var (spor kanalları).
						setSources([]);
						setEmbedUrl(embed[0].result.url);
					} else {
						hataGoster(
							kaynakHatasiMesaji(kaynakHatasi, elenen),
							kaynakHatasi || (elenen > 0 ? "embed-only" : "no-source"),
							{
								kaynak_hatasi: kaynakHatasi || null,
								elenen_kaynak: elenen,
								embed_sayisi: embed.length,
							},
						);
					}
				},
			)
			.catch((err) => {
				if (!isMounted) return;
				console.error("Player loadSources error:", err);
				hataGoster(
					"Video kaynakları alınırken bir hata oluştu.",
					err?.message || "loadSources",
					{
						istisna: String(err?.stack || err?.message || err).slice(0, 300),
					},
				);
			})
			.finally(() => {
				if (isMounted) setLoading(false);
			});
		return () => {
			isMounted = false;
		};
	}, [
		targetUrl,
		liveKanalId,
		isCanli,
		contentId,
		title,
		subtitle,
		poster,
		params.plugin,
		seriesInfo,
		kaynaklariGetir,
		kaynakHatasiMesaji,
		hataGoster,
	]);
	/**
	 * Sonraki bölüme geç.
	 *
	 * ⚠️ `replace` (push değil): geri tuşu önceki bölüme değil, oynatıcıdan
	 * ÇIKIŞA götürsün; ayrıca yeni bir ekran örneği oluştuğu için
	 * `VideoPlayer` ve tüm kayıt/kaynak durumu SIFIRDAN başlar (eski
	 * bölümün konumu/kaynağı sızmaz). `currentTime`/`seriesInfo`/
	 * `nextEpisode` BİLEREK geçirilmez: resume kayıttan okunur, bir
	 * sonraki bölüm yine dizi detayından hesaplanır.
	 */
	const handleNextEpisode = useCallback(
		(next) => {
			if (!next?.url) return;
			const seriesTitle = seriesInfo?.seriesTitle || title;
			const nextParams = {
				url: next.url,
				id: next.id || next.url,
				type: "episode",
				title: seriesTitle,
				seriesTitle,
				seriesId: seriesInfo?.seriesId,
				seriesUrl: seriesInfo?.seriesUrl,
				plugin: params.plugin || seriesInfo?.plugin,
				season: next.season,
				episode: next.episode,
				episodeTitle: next.title,
				totalEpisodes: seriesInfo?.totalEpisodes,
				poster: next.poster || poster,
			};
			// `undefined` değerleri URL'ye "undefined" olarak yazılmasın.
			const cleaned = Object.fromEntries(
				Object.entries(nextParams).filter(
					([, v]) => v !== undefined && v !== null && v !== "",
				),
			);
			resetBrightness();
			router.replace({ pathname, params: cleaned });
		},
		[router, pathname, seriesInfo, title, poster, params.plugin],
	);

	const handleClose = useCallback(() => {
		/*
		 * ⚠️ Pencere parlaklığını oynatıcıdan ÇIKARKEN temizle.
		 *
		 * `window.attributes.screenBrightness` yalnızca Activity yok
		 * olunca sıfırlanır; ekran kapanırken Activity yaşamaya devam
		 * eder, bu yüzden ekran çıkışta kısık kalıyordu.
		 *
		 * `VideoPlayer`'ın unmount temizliği de bunu yapıyor; burada
		 * ikinci bir güvence. Expo Router `Stack` ekranı mount durumunu
		 * KORUYABİLDİĞİ için unmount tetiklenmeyebilir. `resetBrightness`
		 * idempotent olduğundan iki kez çağrılmak zararsızdır.
		 */
		resetBrightness();
		restoreAppOrientation();
		router.back();
	}, [router]);
	/*
	 * Embed akışı bir kez aç: kullanıcı kanala bastığında beklemediği bir
	 * "aç" düğmesiyle karşılaşmasın. Tarayıcıdan dönünce ekranda "Yeniden
	 * Aç" ve "Geri Dön" durur.
	 */
	const embedAc = useCallback((url) => {
		// Android TV'de Custom Tab yoksa dış tarayıcıya düşeriz.
		WebBrowser.openBrowserAsync(url).catch(() =>
			Linking.openURL(url).catch((err) =>
				console.warn("[canlı-tv] Web oynatıcı açılamadı:", err?.message),
			),
		);
	}, []);

	useEffect(() => {
		if (embedUrl) embedAc(embedUrl);
	}, [embedUrl, embedAc]);

	// Oynatma hatasını panele bildir (API hatalarını `errorReporter`
	// zaten `fetch` sarmalayıcısından yakalar; buradaki kaynak/oynatma
	// kararları istemcide doğar ve sunucu logunda görünmez).
	// Rapor: hangi içerik, hangi eklenti, hangi sayfa/hedef URL'si,
	// hangi API çağrıları (`extra.istekler`, errorReporter ekler).
	useEffect(() => {
		if (!error) return;
		reportError({
			message: error,
			action: isCanli ? "canli_oynatma" : "oynatma",
			plugin: params.plugin || seriesInfo?.plugin || null,
			extra: {
				...(errorEkstra || {}),
				kod: errorKodu,
				icerik: title || null,
				icerik_id: contentId || null,
				icerik_turu: contentType || null,
				// Eklentinin içeriğe ulaştığı sayfa + oynatıcıya verilen hedef
				sayfa_url: pageUrl || null,
				hedef_url: targetUrl || null,
				canli: Boolean(isCanli),
				canli_kanal: liveKanalId || null,
				sezon: seriesInfo?.season ?? null,
				bolum: seriesInfo?.episode ?? null,
			},
		});
	}, [
		error,
		errorKodu,
		errorEkstra,
		isCanli,
		contentId,
		contentType,
		title,
		pageUrl,
		targetUrl,
		liveKanalId,
		seriesInfo?.season,
		seriesInfo?.episode,
		params.plugin,
		seriesInfo?.plugin,
	]);

	/** Canlıda "Yeniden Dene": önbelleği atlayıp taze akış listesi ister. */
	const canliyiYenidenDene = useCallback(() => {
		setReloadNonce((n) => n + 1);
		loadSources({ force: true });
	}, [loadSources]);

	// Yükleme veya hata ekranındayken kumanda Geri tuşuyla çıkış
	useEffect(() => {
		if (loading || error || embedUrl) {
			const onBackPress = () => {
				handleClose();
				return true;
			};
			const sub = BackHandler.addEventListener(
				"hardwareBackPress",
				onBackPress,
			);
			return () => sub.remove();
		}
	}, [loading, error, embedUrl, handleClose]);
	return (
		<View style={styles.container}>
			<Stack.Screen options={{ headerShown: false }} />
			{loading && (
				<View style={styles.centerContainer}>
					<ActivityIndicator size="large" color={Palette.primary} />
					<Text style={styles.loadingTitle}>Video Kaynakları Taranıyor</Text>
					<Text style={styles.loadingSubtitle}>
						{isCanli
							? "Lütfen bekleyin, en uygun yayın akışı hazırlanıyor..."
							: kaynakGeriSayim != null
								? `Kaynaklar taranıyor... ${kaynakGeriSayim} sn`
								: "Lütfen bekleyin, en uygun yayın akışı hazırlanıyor..."}
					</Text>
					<TVPressable
						autoFocus={true}
						style={[styles.backButton, { marginTop: 32 }]}
						focusedStyle={styles.backButtonFocused}
						onPress={handleClose}
					>
						<Ionicons name="arrow-back" size={20} color="#FFFFFF" />
						<Text style={styles.backButtonText}>Vazgeç</Text>
					</TVPressable>
				</View>
			)}
			{!loading && error && (
				<ErrorScreen
					title="Kaynak Bulunamadı"
					message={error}
					code={errorKodu}
					onRetry={() => loadSources()}
					onCancel={handleClose}
				/>
			)}
			{!loading && !error && embedUrl && (
				<View style={styles.centerContainer}>
					<Ionicons name="globe-outline" size={60} color={Palette.primary} />
					<Text style={styles.errorTitle}>Web Oynatıcı</Text>
					<Text style={styles.errorDescription}>
						Bu kanal HLS yayını değil, bir web oynatıcı sayfası. Yayın
						tarayıcıda açıldı; pencereyi kapattıysan yeniden açabilirsin.
					</Text>
					<View style={styles.errorButtonsRow}>
						<TVPressable
							autoFocus={true}
							style={styles.retryButton}
							focusedStyle={styles.retryButtonFocused}
							onPress={() => embedAc(embedUrl)}
						>
							<Ionicons name="open-outline" size={18} color="#FFFFFF" />
							<Text style={styles.buttonText}>Yeniden Aç</Text>
						</TVPressable>
						<TVPressable
							style={styles.backButton}
							focusedStyle={styles.backButtonFocused}
							onPress={handleClose}
						>
							<Ionicons name="arrow-back" size={18} color="#FFFFFF" />
							<Text style={styles.buttonText}>Geri Dön</Text>
						</TVPressable>
					</View>
				</View>
			)}
			{!loading && !error && sources.length > 0 && (
				<VideoPlayer
					/*
					 * Canlıda `key` KANAL KİMLİĞİNİ de taşır: aynı oynatıcı
					 * örneği başka bir kanala geçerse `activeSourceIndex`
					 * (ör. 2) yeni kanala taşınır ve kanal 3. akıştan
					 * başlardı. Yeni kanal = yeni oynatıcı. `reloadNonce`
					 * "Yeniden Dene"de taze liste için aynı işi yapar.
					 */
					key={isCanli ? `${liveKanalId}-${reloadNonce}` : undefined}
					sources={sources}
					title={title}
					subtitle={subtitle}
					poster={poster}
					onClose={handleClose}
					initialTime={initialTime}
					contentId={contentId || targetUrl}
					contentType={contentType}
					seriesInfo={seriesInfo}
					targetUrl={targetUrl}
					pageUrl={pageUrl}
					plugin={params.plugin || seriesInfo?.plugin}
					/*
					 * Canlı TV modu: iki bayrak birlikte gider.
					 * `isLive` → seek/süre arayüzü gizlenir, izleme
					 *   geçmişi yazılmaz (canlıda "neredeyse izliyorum"
					 *   diye bir konum yoktur).
					 * `initialSourceIndex` → kullanıcının kanal ekranında
					 *   seçtiği akıştan başlar, kopmada yedek geçiş listeden
					 *   devam eder (sıra KORUNUR, yeniden sıralama yok).
					 * Film/dizi yolunda ikisi de 0/false → davranış aynı.
					 */
					isLive={isCanli}
					initialSourceIndex={liveBaslangicIndeks}
					onRetry={isCanli ? canliyiYenidenDene : null}
					onOpenEmbed={embedAc}
					onNextEpisode={handleNextEpisode}
				/>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: "#000000",
	},
	centerContainer: {
		flex: 1,
		backgroundColor: "#0B0E14",
		justifyContent: "center",
		alignItems: "center",
		paddingHorizontal: 28,
	},
	loadingTitle: {
		color: "#FFFFFF",
		fontSize: 18,
		fontFamily: FontFamily.bold,
		marginTop: 20,
	},
	loadingSubtitle: {
		color: "#8E8E93",
		fontSize: 14,
		textAlign: "center",
		marginTop: 8,
		lineHeight: 20,
	},
	errorTitle: {
		color: "#FFFFFF",
		fontSize: 20,
		fontFamily: FontFamily.bold,
		marginTop: 16,
	},
	errorDescription: {
		color: "#8E8E93",
		fontSize: 14,
		textAlign: "center",
		marginTop: 8,
		marginBottom: 28,
		lineHeight: 20,
	},
	errorButtonsRow: {
		flexDirection: "row",
		gap: 12,
	},
	retryButton: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		backgroundColor: Palette.primary,
		paddingHorizontal: 20,
		paddingVertical: 12,
		borderRadius: 12,
		borderWidth: 2,
		borderColor: "transparent",
	},
	retryButtonFocused: {
		borderColor: "#FFFFFF",
		transform: [{ scale: 1.08 }],
	},
	backButton: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		backgroundColor: "rgba(255, 255, 255, 0.12)",
		paddingHorizontal: 20,
		paddingVertical: 12,
		borderRadius: 12,
		borderWidth: 2,
		borderColor: "transparent",
	},
	backButtonFocused: {
		borderColor: Palette.primary,
		backgroundColor: "rgba(192, 193, 255, 0.3)",
		transform: [{ scale: 1.08 }],
	},
	buttonText: {
		color: "#FFFFFF",
		fontSize: 14,
		fontFamily: FontFamily.semiBold,
	},
	backButtonText: {
		color: "#FFFFFF",
		fontSize: 14,
		fontFamily: FontFamily.semiBold,
	},
});
