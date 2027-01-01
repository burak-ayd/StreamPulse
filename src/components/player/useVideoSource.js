import { useCallback, useMemo, useState } from "react";
import { Platform } from "react-native";
import { proxyPort, proxyUrl } from "@/utils/streamProxy";
import { shouldProxySource } from "@/utils/streamProxyCore";
import { DEFAULT_SUBTITLE_UA } from "./useSubtitles";

/**
 * ── `useVideoSource` ──────────────────────────────────────────
 *
 * Kaynak seçimi, HLS/MP4 tür algılama ve biçim hatası kurtarma.
 *
 * ⚠️ Bu mantık neden ayrı: `videoSource` `useMemo` içinde 60 satırlık bir
 * EŞLEME tablosudur (`isExplicitProgressive` / `isExplicitHls`). Render
 * sırasında hesaplanması doğru, ama dosyada kalması `VideoPlayer`'ın en
 * yoğun bloğuydu ve okunabilirliği bozuyordu.
 *
 * ⚠️ TÜR ALGILAMA (`type`) kritik: HLS sanılan MP4 → ExoPlayer 23002
 * ("Input does not start with the #EXTM3U header"), MP4 sanılan HLS → 23003
 * ("UnrecognizedInputFormatException"). `overrideType` bu iki durum arasında
 * tek bir geçiş sağlar; `formatRetryRef` aynı hatada iki kez denemeyi engeller.
 */
export default function useVideoSource({
	sources,
	activeSourceIndex,
	currentSourceData,
	onFormatOverride,
	// Aynı kaynağı YENİDEN başlatma sayacı (bkz. `VideoPlayer` →
	// `switchSourceTo`): URI değişmese de anahtar değişsin diye.
	restartNonce = 0,
	// Yerel vekil kapısı (bkz. `shouldProxySource`): canlı yayın ve MP4 dışı.
	isLive = false,
	localProxyEnabled = false,
}) {
	const [overrideType, setOverrideType] = useState(null);
	const [formatRetryRef, setFormatRetryRef] = useState(false);

	const videoSource = useMemo(() => {
		if (!currentSourceData?.result?.url) return null;

		// Kalite seçimi artık `<Video selectedVideoTrack>` ile yapılır (bkz.
		// `qualityTrack.js`): kaynak DAİMA tek master URL'dir.
		const streamUrl = currentSourceData.result.url;
		const headers = { ...(currentSourceData.result.headers || {}) };

		if (currentSourceData.result.referer && !headers.Referer) {
			headers.Referer = currentSourceData.result.referer;
		}
		// Altyazı veya video CDN'leri User-Agent olmadan 403 dönebilir.
		if (!headers["User-Agent"]) {
			headers["User-Agent"] = DEFAULT_SUBTITLE_UA;
		}
		// react-native-video yalnızca string Cookie kabul eder.
		if (headers.Cookie && typeof headers.Cookie === "object") {
			headers.Cookie = Object.entries(headers.Cookie)
				.map(([k, v]) => `${k}=${v}`)
				.join("; ");
		}

		// `overrideType` öncegelir: hata kurtarma bu değeri yazar; tür algılama
		// ve vekil kapısı bu yolda atlanır.
		if (overrideType !== null) return { uri: streamUrl, headers, type: overrideType };
		const isExplicitProgressive =
			/\.(mp4|mkv|webm|avi|flv|mov)(\?.*)?$/i.test(streamUrl) ||
			streamUrl.includes("googlevideo.com") ||
			streamUrl.includes("videoplayback") ||
			/[?&]mime=video%2f(mp4|webm)/i.test(streamUrl) ||
			/[?&]mime=video\/(mp4|webm)/i.test(streamUrl) ||
			currentSourceData?.result?.type === "mp4" ||
			currentSourceData?.result?.is_hls === false ||
			currentSourceData?.extractor?.toLowerCase()?.includes("peacemaker") ||
			currentSourceData?.result?.name?.toLowerCase()?.includes("peacemaker");

		const isExplicitHls =
			streamUrl.includes(".m3u8") ||
			streamUrl.includes("/q/") ||
			streamUrl.includes("molystream") ||
			streamUrl.includes("/hls/") ||
			streamUrl.includes("/hls2/") ||
			streamUrl.includes(".urlset") ||
			streamUrl.includes("master.txt") ||
			streamUrl.includes("sublist") ||
			streamUrl.includes(".txt") ||
			streamUrl.includes("cdnimage") ||
			streamUrl.includes("/m2/") ||
			streamUrl.includes("/mm/") ||
			streamUrl.includes("/ms/") ||
			streamUrl.includes("/mo/") ||
			currentSourceData?.extractor?.toLowerCase()?.includes("close") ||
			currentSourceData?.result?.name?.toLowerCase()?.includes("close") ||
			currentSourceData?.extractor?.toLowerCase()?.includes("rapidvid") ||
			currentSourceData?.result?.name?.toLowerCase()?.includes("rapidvid") ||
			currentSourceData?.extractor?.toLowerCase()?.includes("rapidrame") ||
			currentSourceData?.result?.name?.toLowerCase()?.includes("rapidrame") ||
			currentSourceData?.result?.is_hls === true ||
			currentSourceData?.result?.type === "m3u8" ||
			currentSourceData?.result?.type === "hls";

		let type = undefined;
		if (isExplicitHls) type = "m3u8";
		else if (isExplicitProgressive) type = "mp4";

		/*
		 * Yerel vekil (Faz 4): yalnız Android + ayar açık + VOD HLS. HLS kararı
		 * uygulamanın kendi algısından (`isExplicitHls`) gelir: gerçek
		 * kaynaklar çoğu kez `.m3u8` uzantısı taşımaz (`.../hls-proxy?u=...
		 * master.txt` gibi). Başlıklar `proxyUrl`'e verilir — CDN'e vekil koyar,
		 * `source.headers` boş kalır (RNV başlık taşıma yükü gider). Port
		 * yoksa/hata olursa sessizce doğrudan CDN. Canlı ve MP4 kapıdan
		 * geçmez (`shouldProxySource`).
		 */
		let uri = streamUrl;
		let sourceHeaders = headers;
		if (
			shouldProxySource({
				platformOS: Platform.OS,
				localProxyEnabled,
				isLive,
				uri: streamUrl,
				isHls: isExplicitHls,
				port: proxyPort(),
			})
		) {
			const proxied = proxyUrl(streamUrl, headers);
			if (proxied) {
				uri = proxied;
				sourceHeaders = {};
				console.log("[vekil] kaynak=proxy");
			}
		}

		// Harici altyazılar buraya verilmiyor — bkz. `useSubtitles` başlığı.
		return { uri, headers: sourceHeaders, type };
	}, [currentSourceData, overrideType, localProxyEnabled, isLive]);

	/** Biçim hatası sonrası ters türle tekrar dene. */
	const toggleOverrideType = useCallback(() => {
		if (formatRetryRef) return false;
		setFormatRetryRef(true);
		const next = videoSource?.type === "m3u8" ? "mp4" : "m3u8";
		setOverrideType(next);
		onFormatOverride?.();
		return true;
	}, [formatRetryRef, videoSource?.type, onFormatOverride]);

	const resetOverride = () => {
		setFormatRetryRef(false);
		setOverrideType(null);
	};

	/*
	 * ⚠️ Anahtarda `activeSourceIndex` ŞART.
	 *
	 * M3U'da yedek satır ana satırın adresini tekrarlayabilir; iki kaynak
	 * aynı URI'ye çözüldüğünde `key` değişmez → React `<Video>` örneğini
	 * YENİDEN KULLANIR → ExoPlayer yeni kaynakla başlatılmaz ve yedek
	 * geçiş sessizce yutulur (ekranda "Kaynak yükleniyor..." kalır).
	 * İndeks, aynı adreste bile yeni oynatıcı örneği garantiler.
	 *
	 * ⚠️ Kaynak URL'si (`videoSource.uri`) de anahtarda: farklı içeriğe
	 * geçişte oynatıcı yeniden kurulur.
	 *
	 * ⚠️ Vekil portu `proxyPort()` memo bağımlılığı DEĞİL: port ilk oynatma
	 * sırasında async gelir, bağımlılık olsaydı oynatma ortasında
	 * CDN→vekil geçişi `<Video>`'yu yeniden kurardı. Port oturum boyunca
	 * sabit (önbellekli) olduğundan URI'deki port anahtarı da sabit tutar.
	 */
	const key = videoSource
		? `${activeSourceIndex}-${restartNonce}-${videoSource.uri}_${videoSource.type || "auto"}_${overrideType || "none"}`
		: `none-${activeSourceIndex}-${restartNonce}`;

	return {
		videoSource,
		overrideType,
		formatRetryRef,
		toggleOverrideType,
		resetOverride,
		videoKey: key,
		sourceCount: sources?.length || 0,
		activeSourceIndex,
	};
}