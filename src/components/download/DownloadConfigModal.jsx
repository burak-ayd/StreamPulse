/*
 * DownloadConfigModal — İndirme öncesi kaynak/altyazı seçim modalı
 * (download_feature_plan.md §5).
 *
 * Akış:
 *  1. Açılırken `extractVideoSources(url)` ile kaynak listesi çekilir
 *     (ağ hatasında hata kartı + "Tekrar Dene").
 *  2. Video kaynağı seçilir; HLS kaynakları "indirilemez" olarak pasif
 *     görünür (Faz 1 kısıtı: yalnızca doğrudan URL'ler indirilir).
 *  3. Altyazı listesi seçilen kaynaktan gelir + "Altyazı İndirme" kapatma.
 *  4. "Bu eklenti için ayarları hatırla" işaretliyse seçim
 *     PLUGIN_DOWNLOAD_PREFS'e yazılır; sonraki indirmede "Her seferinde
 *     sor" kapalıysa modal atlanır (kararı `shouldAskBeforeDownload`
 *     verir, bkz. downloadManager.js).
 *  5. "İndirmeyi Başlat" → kuyruğa ekler ve modalı kapatır.
 *
 * TV uyumluluğu: RN `Modal` + `TVPressable` (DPAD odağı), geri tuşu
 * `onRequestClose` ile kapatır — ActionMenuModal kalıbı.
 */

import { FontFamily, Palette } from "@/constants/theme";
import TVPressable from "@/components/common/TVPressable";
import { useFeedback } from "@/components/feedback/AppFeedbackProvider";
import { extractVideoSources } from "@/services/api";
import { DownloadManager } from "@/services/downloadManager";
import {
	deletePluginDownloadPref,
	getDownloadSettings,
	getPluginDownloadPref,
	saveDownloadSettings,
	savePluginDownloadPref,
} from "@/utils/storage";
import { variantId, variantLabel } from "@/utils/variants";
import { preferDirectSources } from "@/utils/directMedia";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import React, { useCallback, useEffect, useState } from "react";
import {
	ActivityIndicator,
	BackHandler,
	Modal,
	ScrollView,
	StyleSheet,
	Text,
	View,
} from "react-native";

const ACCENT = Palette.secondary;

/** Kaynağın kullanıcının göreceği etiketi: extractor + kalite ipucu. */
function sourceLabel(source) {
	const extractor = source?.extractor || "Bilinmeyen kaynak";
	const quality = source?.result?.name || "";
	return quality ? `${extractor} (${quality})` : extractor;
}


export default function DownloadConfigModal({
	visible,
	onClose,
	// Detay ekranındaki içerik: { id, url, title, plugin, poster_url, ... }
	content,
	// Dizi ise indirilecek bölüm: { season, episode, episodeTitle, url }
	episode = null,
	// Sağlayıcıdan gelir (döngüsel import olmasın diye context yerine prop).
	enqueueDownload,
}) {

	const [loading, setLoading] = useState(false);
	// İndirme yolu 60 sn sürebilir (CehennemPass hız ölçümü). Kalan süre
	// modalda gösterilir; kullanıcı "dondu mu?" diye düşünmez.
	const [kalanSaniye, setKalanSaniye] = useState(null);
	const [loadError, setLoadError] = useState(null);
	const [sources, setSources] = useState([]);
	const [selectedSourceIdx, setSelectedSourceIdx] = useState(0);
	const [selectedSubtitleIdx, setSelectedSubtitleIdx] = useState(-1); // -1 = altyazısız
	const [downloadSubtitle, setDownloadSubtitle] = useState(true);
	const [remember, setRemember] = useState(false);
	const [alwaysAsk, setAlwaysAsk] = useState(false);
	const [starting, setStarting] = useState(false);
	// Açılışta kayıtlı tercih var mıydı? "Hatırla" kaldırılırsa eski tercih silinir.
	const [hadPref, setHadPref] = useState(false);
	const { toast } = useFeedback();
	// HLS ses rendition'ları (master playlist'ten): izlerken görülen
	// "Türkçe/Français" seçenekleri buradan gelir.
	const [audioTracks, setAudioTracks] = useState([]);
	const [selectedAudioIdx, setSelectedAudioIdx] = useState(0);
	// HLS kalite varyantları: 0 = "Otomatik (en yüksek)", satırlar +1 kaydırılır.
	const [variants, setVariants] = useState([]);
	const [selectedVariantIdx, setSelectedVariantIdx] = useState(0);

	const pluginName = content?.plugin || "";
	const targetUrl = (episode?.url || content?.url) || "";

	// İndirme kaynak taraması: `extractVideoSources` 60 sn'de iptal eder.
	useEffect(() => {
		if (!loading) {
			const temizle = setTimeout(() => setKalanSaniye(null), 0);
			return () => clearTimeout(temizle);
		}
		const bitis = Date.now() + 60000;
		const baslat = setTimeout(() => setKalanSaniye(60), 0);
		const sayac = setInterval(() => {
			const kalan = Math.max(0, Math.ceil((bitis - Date.now()) / 1000));
			setKalanSaniye(kalan);
			if (kalan <= 0) clearInterval(sayac);
		}, 1000);
		return () => {
			clearTimeout(baslat);
			clearInterval(sayac);
		};
	}, [loading]);

	/** Kaynakları çeker; modal her açılışta taze listeyi ister. */
	const loadSources = useCallback(async () => {
		if (!targetUrl) {
			setLoadError("İçerik için kaynak adresi bulunamadı.");
			return;
		}
		setLoading(true);
		setLoadError(null);
		setSources([]);
		setSelectedSourceIdx(0);
		setSelectedSubtitleIdx(-1);
		try {
			const extracted = await extractVideoSources(targetUrl, { amac: "indir" });
			const list = Array.isArray(extracted) ? extracted : [];
			// Doğrudan dosya (progressive MP4) tercih edilir: tek dosya, ~8 istek,
			// HLS'in 1150 segment isteği/429 kuyruğu/ses fazı yok — en stabil
			// ve en hızlı yol (IDM'in yakaladığı bağlantı).
			const sirali = preferDirectSources(list);
			setSources(sirali);
			// ⚠️ İlk kaynak geçersiz olabilir (result.url yok — ör. "Close"
			// kaynağı açılmamış). Seçimi İLK GEÇERLİ kaynağa ver; aksi halde
			// "İndirmeyi Başlat" sessizce hiçbir şey yapmaz (Task 16 bulgusu).
			const ilkGecerli = sirali.findIndex((s) => Boolean(s?.result?.url));
			setSelectedSourceIdx(ilkGecerli >= 0 ? ilkGecerli : 0);
			if (list.length === 0) {
				setLoadError("Bu içerik için indirilebilir kaynak bulunamadı.");
			}
		} catch (e) {
			setLoadError("Kaynaklar yüklenemedi. Lütfen tekrar deneyin.");
			console.warn("DownloadConfigModal kaynak yüklenemedi:", e?.message);
		} finally {
			setLoading(false);
		}
	}, [targetUrl]);

	// Eklenti tercihini açılışta oku: kayıtlı "her seferinde sor" tercihini
	// checkbox'lara yansıt.
	useEffect(() => {
		if (!visible) return;
		let cancelled = false;
		(async () => {
			const pref = pluginName ? await getPluginDownloadPref(pluginName) : null;
			if (cancelled) return;
			if (pref) {
				setHadPref(true);
				setRemember(true);
				setAlwaysAsk(pref.alwaysAsk === true);
				setDownloadSubtitle(pref.downloadSubtitle !== false);
			} else {
				setHadPref(false);
				setRemember(false);
				setAlwaysAsk(false);
				setDownloadSubtitle(true);
			}
			loadSources();
		})();
		return () => {
			cancelled = true;
		};
	}, [visible, pluginName, loadSources]);

	// Geri tuşu: modal açıkken sayfayı değil modalı kapatsın.
	useEffect(() => {
		if (!visible) return;
		const sub = BackHandler.addEventListener("hardwareBackPress", () => {
			onClose?.();
			return true;
		});
		return () => sub.remove();
	}, [visible, onClose]);

	const selectedSource = sources[selectedSourceIdx] || null;
	const subtitleList = selectedSource?.result?.subtitles || [];

	/**
	 * Ses parçaları: HLS kaynaklarında master playlist'in
	 * `#EXT-X-MEDIA:TYPE=AUDIO` girdileri listelenir (oynatıcıda görülen
	 * "Türkçe / Français" seçeneklerinin kaynağı budur; extract sonucu ses
	 * parçası taşımaz). Seçim kaynağa bağlıdır: kaynak değişince yenilenir.
	 */
	useEffect(() => {
		let cancelled = false;
		const url = selectedSource?.result?.url;
		if (!visible || !url || !url.includes(".m3u8")) {
			// Senkron setState effect içinde yasak (lint): durumu sıfırlamak
			// yerine boş listeye TÜRETİYORUZ.
			return;
		}
		(async () => {
			const tracks = await DownloadManager.listHlsAudioTracks(
				url,
				selectedSource?.result?.headers || {},
			);
			if (cancelled) return;
			setAudioTracks(tracks);
			const defIdx = tracks.findIndex((t) => t.isDefault);
			setSelectedAudioIdx(defIdx >= 0 ? defIdx : 0);
		})();
		return () => {
			cancelled = true;
		};
	}, [visible, selectedSource]);

	// Kaynak HLS değilse ses rendition listesi gösterilmez (durum türetilir).
	const sesSecenekleri = selectedSource?.result?.url?.includes(".m3u8")
		? audioTracks
		: [];

	/** Kalite: master playlist'ten varyantlar + son seçilen kaliteyi önişle. */
	useEffect(() => {
		let cancelled = false;
		const url = selectedSource?.result?.url;
		if (!visible || !url || !url.includes(".m3u8")) return;
		(async () => {
			try {
				const list = await DownloadManager.listHlsVariants(
					url,
					selectedSource?.result?.headers || {},
				);
				if (cancelled) return;
				setVariants(list);
				// Varsayılan HER ZAMAN "Otomatik (en yüksek)": kayıtlı kalite
				// yalnız hızlı-yol (modal dışı) için saklanır; modalda ön seçim
				// yapılmaz — "hep 480p iniyor" şikayetinin kökü buydu.
				setSelectedVariantIdx(0);
			} catch (e) {
				console.warn("Kalite listesi alınamadı:", e?.message);
				if (!cancelled) setVariants([]);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [visible, selectedSource]);
	const startDownload = async () => {
		if (starting) return;
		// Seçili kaynak geçersizse (result.url yok) ilk geçerli kaynağa düş —
		// buton dokunuşu sessizce kaybolmasın.
		const aktifKaynak = selectedSource?.result?.url
			? selectedSource
			: sources.find((s) => Boolean(s?.result?.url));
		if (!aktifKaynak?.result?.url) {
			toast.error("Seçili kaynaktan indirilebilir bir adres bulunamadı.");
			return;
		}
		setStarting(true);
		try {
			if (remember && pluginName) {
				const secilenSesPref = sesSecenekleri[selectedAudioIdx] || null;
				await savePluginDownloadPref(pluginName, {
					preferredSource: aktifKaynak.extractor,
					// Aynı extractor iki kaynak üretebilir (Rapidrame: HLS +
					// CehennemPass MP4) → isimle de saklanır.
					preferredSourceName: aktifKaynak.result?.name || null,
					preferredAudioTrack: secilenSesPref?.language || null,
					preferredSubtitle:
						selectedSubtitleIdx >= 0
							? subtitleList[selectedSubtitleIdx]?.name || null
							: null,
					downloadSubtitle,
					alwaysAsk,
				});
			} else if (hadPref && pluginName) {
				// "Hatırla" kaldırıldı: eski tercih silinir, sonraki indirmede
				// modal yeniden sorar (eski kayıt sessizce yürürlükte kalmasın).
				await deletePluginDownloadPref(pluginName);
			}
			const isSeries = Boolean(episode && episode.season && episode.episode);
			const secilenSes = sesSecenekleri[selectedAudioIdx] || null;
			const secilenKalite =
				selectedVariantIdx > 0 ? variants[selectedVariantIdx - 1] : null;
			// Son kalite seçimi kaydedilsin: bir sonraki modalda seçili gelir.
			let dlAyar = null;
			try {
				dlAyar = await getDownloadSettings();
				await saveDownloadSettings({
					lastDownloadQuality: secilenKalite ? variantId(secilenKalite) : null,
				});
			} catch (e) {
				console.warn("lastDownloadQuality kaydedilemedi:", e);
			}
			await enqueueDownload({
				contentId: content?.id || content?.url || content?.title,
				seriesId: isSeries
					? content?.id || content?.url || content?.title
					: null,
				// Yerel dosya cihaza özeldir; devam kaydı bu sayfa adresini taşır.
				pageUrl: episode?.url || content?.url || null,
				contentTitle: content?.title || "İçerik",
				pluginName,
				type: isSeries ? "series" : "movie",
				seriesTitle: isSeries ? content?.title : null,
				seasonNumber: isSeries ? Number(episode.season) : null,
				episodeNumber: isSeries ? Number(episode.episode) : null,
				episodeTitle: isSeries ? episode.episodeTitle || null : null,
				sourceUrl: aktifKaynak.result.url,
				sourceName: aktifKaynak.extractor,
				sourceHeaders: aktifKaynak.result.headers || {},
				// Ses rendition seçimi: HLS indirme bu dili ayrı playlist
				// olarak indirir; oynatıcı yerel HLS'te parçayı seçebilir.
				audioLanguage: secilenSes?.language || null,
				audioTrackName: secilenSes?.name || null,
				// Kalite seçimi (madde 4): seçilen varyant native'e id + bant
				// genişliği + çözünürlük olarak geçer; native aynı id'yi bulur
				// ya da en yakın bant genişliğine düşer.
				variantId: secilenKalite ? variantId(secilenKalite) : null,
				variantBandwidth: secilenKalite?.bandwidth || null,
				variantResolution: secilenKalite?.resolution || null,
				// Paralel segment sayısı: ayardaki "Eş Zamanlı Bağlantı"
				// (1-8). Native motor bu değerle indirir (hız kaldıracı).
				workers: dlAyar?.maxConnectionsPerDownload || null,
				subtitleUrl:
					selectedSubtitleIdx >= 0 && downloadSubtitle
						? subtitleList[selectedSubtitleIdx]?.url || null
						: null,
				subtitleLang:
					selectedSubtitleIdx >= 0
						? subtitleList[selectedSubtitleIdx]?.name || null
						: null,
				downloadSubtitle,
				posterUrl: content?.poster_url || content?.backdrop_url || null,
			});
			onClose?.();
		} catch (e) {
			// Kuyruk hatası modalı kapatmaz: kullanıcı ayarlarıyla tekrar dener.
			toast.error(
				`İndirme başlatılamadı${e?.message ? `: ${e.message}` : "."}`,
			);
			console.warn("İndirme başlatılamadı:", e?.message);
		} finally {
			setStarting(false);
		}
	};

	const surfaceBg = Palette.surfaceLow;
	const surfaceBorder = "rgba(229, 225, 228, 0.10)";
	const textColor = Palette.onSurface;
	const mutedColor = Palette.onSurfaceVariant;

	/** Radyo satırı: seçim + etiket. Pasif satırlar seçilemez. */
	const renderOptionRow = ({ key, label, note, selected, disabled, onPress }) => (
		<TVPressable
			key={key}
			disabled={disabled}
			onPress={onPress}
			style={({ focused }) => [
				styles.optionRow,
				{
					backgroundColor: selected ? "rgba(56, 189, 248, 0.12)" : "transparent",
					borderColor: selected ? ACCENT : surfaceBorder,
					opacity: disabled ? 0.45 : 1,
				},
				focused && !disabled && { borderColor: ACCENT, borderWidth: 2 },
			]}>
			<Ionicons
				name={selected ? "radio-button-on" : "radio-button-off"}
				size={18}
				color={selected ? ACCENT : mutedColor}
			/>
			<View style={{ flex: 1 }}>
				<Text style={[styles.optionLabel, { color: textColor }]} numberOfLines={1}>
					{label}
				</Text>
				{note ? (
					<Text style={[styles.optionNote, { color: mutedColor }]}>{note}</Text>
				) : null}
			</View>
		</TVPressable>
	);

	const renderSectionTitle = (icon, text) => (
		<View style={styles.sectionTitleRow}>
			<Ionicons name={icon} size={16} color={ACCENT} />
			<Text style={[styles.sectionTitle, { color: mutedColor }]}>{text}</Text>
		</View>
	);

	const hasDirectSource = sources.some((s) => Boolean(s?.result?.url));

	return (
		<Modal
			visible={visible}
			transparent
			animationType="slide"
			onRequestClose={() => onClose?.()}>
			<View style={[styles.backdrop, { backgroundColor: "rgba(0,0,0,0.6)" }]}>
				<View style={[styles.sheet, { backgroundColor: surfaceBg }]}>
					{/* Başlık */}
					<View style={styles.header}>
						<TVPressable onPress={() => onClose?.()} style={styles.closeBtn}>
							<Ionicons name="close" size={22} color={textColor} />
						</TVPressable>
						<Text style={[styles.headerTitle, { color: textColor }]}>
							İndirme Ayarları
						</Text>
						<View style={{ width: 40 }} />
					</View>

					<ScrollView
						style={{ flex: 1 }}
						contentContainerStyle={styles.body}
						showsVerticalScrollIndicator={false}>
						{/* İçerik özeti */}
						<Text style={[styles.contentTitle, { color: textColor }]} numberOfLines={2}>
							{episode
								? `${content?.title} — S${String(episode.season).padStart(2, "0")}xE${String(episode.episode).padStart(2, "0")}${episode.episodeTitle ? ` · ${episode.episodeTitle}` : ""}`
								: content?.title}
						</Text>

						{loading ? (
							<View style={styles.centerBox}>
								<ActivityIndicator color={ACCENT} />
								<Text style={[styles.hint, { color: mutedColor }]}>
									{kalanSaniye != null
										? `Kaynaklar yükleniyor… ${kalanSaniye} sn`
										: "Kaynaklar yükleniyor…"}
								</Text>
							</View>
						) : loadError ? (
							<View style={styles.centerBox}>
								<Ionicons name="alert-circle-outline" size={34} color={Palette.error} />
								<Text style={[styles.hint, { color: mutedColor }]}>{loadError}</Text>
								<View style={styles.errorButtonsRow}>
									<TVPressable style={styles.retryBtn} onPress={loadSources}>
										<Text style={styles.retryText}>Tekrar Dene</Text>
									</TVPressable>
									<TVPressable style={styles.retryBtn} onPress={() => onClose?.()}>
										<Text style={styles.retryText}>İptal</Text>
									</TVPressable>
								</View>
							</View>
						) : (
							<>
								{/* 1. Video kaynağı */}
								{renderSectionTitle("videocam-outline", "Video Kaynağı")}
								{sources.map((s, idx) => {
									const isHls = s?.result?.is_hls === true;
									return renderOptionRow({
										key: `src-${idx}`,
										label: sourceLabel(s),
										note: isHls ? "HLS akışı — segment segment indirilir" : null,
										selected: idx === selectedSourceIdx,
										disabled: !s?.result?.url,
										onPress: () => {
											setSelectedSourceIdx(idx);
											setSelectedSubtitleIdx(-1);
										},
									});
								})}

								{/* 2. Ses parçası — HLS master'daki rendition'lar */}
								{sesSecenekleri.length ? (
									<>
										{renderSectionTitle("volume-medium-outline", "Ses Parçası")}
										{sesSecenekleri.map((t, idx) =>
											renderOptionRow({
												key: `aud-${idx}`,
												label: t.name || t.language || `Parça ${idx + 1}`,
												note: t.isDefault ? "Varsayılan" : null,
												selected: selectedAudioIdx === idx,
												onPress: () => setSelectedAudioIdx(idx),
											}),
										)}
									</>
								) : null}

								{/* 3. Kalite — HLS master'daki varyantlar (madde 4) */}
								{selectedSource?.result?.url?.includes(".m3u8") &&
								variants.length ? (
									<>
										{renderSectionTitle(
											"speedometer-outline",
											"Kalite",
										)}
										{renderOptionRow({
											key: "quality-auto",
											label: "Otomatik (en yüksek)",
											selected: selectedVariantIdx === 0,
											onPress: () => setSelectedVariantIdx(0),
										})}
										{variants.map((v, idx) =>
											renderOptionRow({
												key: `quality-${idx}`,
												label: variantLabel(v),
												selected: selectedVariantIdx === idx + 1,
												onPress: () => setSelectedVariantIdx(idx + 1),
											}),
										)}
									</>
								) : null}

								{/* 4. Altyazı */}
								{renderSectionTitle("document-text-outline", "Altyazı")}
								{renderOptionRow({
									key: "sub-none",
									label: "Altyazı İndirme",
									note: "Video altyazısız kaydedilir",
									selected: selectedSubtitleIdx === -1,
									onPress: () => setSelectedSubtitleIdx(-1),
								})}
								{subtitleList.map((sub, idx) =>
									renderOptionRow({
										key: `sub-${idx}`,
										label: sub.name || `Altyazı ${idx + 1}`,
										selected: selectedSubtitleIdx === idx,
										onPress: () => setSelectedSubtitleIdx(idx),
									}),
								)}

								{/* Tercih checkbox'ları */}
								{renderOptionRow({
									key: "remember",
									label: "Bu eklenti için ayarları hatırla",
									selected: remember,
									onPress: () => {
										setRemember(!remember);
										if (remember) setAlwaysAsk(false);
									},
								})}
								{remember &&
									renderOptionRow({
										key: "always-ask",
										label: "Her seferinde sor",
										note: "Kapalıysa sonraki indirmeler modal olmadan başlar",
										selected: alwaysAsk,
										onPress: () => setAlwaysAsk(!alwaysAsk),
									})}
							</>
						)}
					</ScrollView>

					{/* Başlat butonu */}
					<View style={styles.footer}>
						<TVPressable
							disabled={!hasDirectSource || loading || starting}
							onPress={startDownload}
							style={({ focused }) => [
								styles.startBtn,
								{
									backgroundColor:
										!hasDirectSource || loading || starting ? Palette.surfaceHigh : Palette.primary,
									borderColor: focused ? Palette.onSurface : "transparent",
								},
							]}>
							{starting ? (
								<ActivityIndicator size="small" color={Palette.onSurface} />
							) : (
								<>
									<Ionicons name="download" size={18} color={Palette.onSurface} />
									<Text style={styles.startText}>İndirmeyi Başlat</Text>
								</>
							)}
						</TVPressable>
					</View>
				</View>
			</View>
		</Modal>
	);
}

const styles = StyleSheet.create({
	backdrop: { flex: 1, justifyContent: "flex-end" },
	sheet: {
		height: "88%",
		borderTopLeftRadius: 20,
		borderTopRightRadius: 20,
		borderWidth: 1,
		borderColor: "rgba(255,255,255,0.08)",
	},
	header: {
		height: 52,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		paddingHorizontal: 12,
		borderBottomWidth: 1,
		borderBottomColor: "rgba(255,255,255,0.06)",
	},
	closeBtn: {
		width: 40,
		height: 40,
		borderRadius: 20,
		alignItems: "center",
		justifyContent: "center",
	},
	headerTitle: { fontSize: 16, fontFamily: FontFamily.bold },
	body: { padding: 16, gap: 6 },
	contentTitle: { fontSize: 15, fontFamily: FontFamily.semiBold, marginBottom: 12 },
	sectionTitleRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: 6,
		marginTop: 10,
		marginBottom: 4,
	},
	sectionTitle: { fontSize: 12, fontFamily: FontFamily.bold, letterSpacing: 0.5 },
	optionRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: 10,
		paddingVertical: 10,
		paddingHorizontal: 12,
		borderWidth: 1,
		borderRadius: 10,
		marginBottom: 6,
	},
	optionLabel: { fontSize: 14, fontFamily: FontFamily.semiBold },
	optionNote: { fontSize: 11.5, marginTop: 1 },
	centerBox: { alignItems: "center", paddingVertical: 28, gap: 10 },
	hint: { fontSize: 13, textAlign: "center" },
	retryBtn: {
		backgroundColor: Palette.primaryContainer,
		paddingHorizontal: 18,
		paddingVertical: 9,
		borderRadius: 10,
	},
	retryText: { color: Palette.onPrimaryContainer, fontFamily: FontFamily.bold, fontSize: 13 },
	errorButtonsRow: { flexDirection: "row", gap: 10, marginTop: 4 },
	footer: { padding: 14 },
	startBtn: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 8,
		paddingVertical: 13,
		borderRadius: 12,
		borderWidth: 1,
	},
	startText: { color: Palette.onSurface, fontFamily: FontFamily.bold, fontSize: 15 },
});
