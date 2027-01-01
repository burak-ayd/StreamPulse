import { AuthProvider } from "@/context/AuthContext";
import { LibraryStatusProvider } from "@/context/LibraryStatusContext";
import { AppMenuProvider } from "@/components/peek/AppMenuProvider";
import { SyncProvider } from "@/context/SyncContext";
import { LanguageDisplayProvider } from "@/context/LanguageDisplayContext";
import { PlayerSettingsProvider } from "@/context/PlayerSettingsContext";
import { DownloadProvider } from "@/context/DownloadContext";
import { ThemeProvider } from "@/context/ThemeContext";
import { AppUpdateProvider } from "@/context/AppUpdateContext";
import { TVFocusProvider } from "@/context/TVFocusContext";
import UpdateBanner from "@/components/update/UpdateBanner";
import UpdateSheet from "@/components/update/UpdateSheet";
import SplashOverlay from "@/components/splash/SplashOverlay";
import { useOtaUpdate } from "@/hooks/useOtaUpdate";
import * as ScreenOrientation from "expo-screen-orientation";
import {
	Inter_400Regular,
	Inter_500Medium,
	Inter_600SemiBold,
	Inter_700Bold,
	useFonts,
} from "@expo-google-fonts/inter";
import { Stack, usePathname, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { startNetworkQualityWatch } from "@/utils/imageQuality";
import { warmDeviceTier } from "@/utils/deviceTier";
import { startProxy } from "@/utils/streamProxy";
import { getPlayerSettings } from "@/utils/storage";
import { pushTepkisiBagla } from "@/services/pushApi";
import { setAction } from "@/services/errorReporter";
import AppErrorBoundary from "@/components/common/AppErrorBoundary";

/*
 * ⚠️ Bu import YALNIZCA isimler için değil: modül YÜKLENİRKEN
 * `SplashScreen.preventAutoHideAsync()` çalışır ve `fetch` saymaya sarılır.
 * Yalnızca `useEffect` içinde beklemek yetmez — expo-router ilk ekranı
 * çizer çizmez native splash'ı KENDİSİ gizler.
 */
import { hideNativeSplash, waitForStartupGate } from "@/utils/splashScreen";
import MissingPermissionsGate from "@/components/permissions/MissingPermissionsGate";
import { AppFeedbackProvider } from "@/components/feedback/AppFeedbackProvider";

/**
 * OTA kontrolünü provider ağacının İÇİNDE çalıştırır.
 * `useOtaUpdate` geri bildirim (onay diyaloğu) kullanır; RootLayout'un
 * gövdesinde çağrılırsa provider henüz kurulmamış olur.
 */
function OtaUpdateWatcher() {
	useOtaUpdate();
	return null;
}

/**
 * Geçerli rotayı hata raporlarına `action` olarak yazar
 * ("ne yaparken hata oluştu" sorusunun cevabı).
 */
function RouteActionWatcher() {
	const pathname = usePathname();
	useEffect(() => {
		setAction(pathname || "/");
	}, [pathname]);
	return null;
}

export default function RootLayout() {
	const router = useRouter();
	const [splashVisible, setSplashVisible] = useState(true);
	/*
	 * Yeni tasarımın tek fontu Inter. Font yüklenmeden içerik çizilirse
	 * metinler bir an sistem fontuyla görünüp sonra yer değiştirir; bu
	 * yüzden ilk kare beklemede kalır (native splash zaten ekranda).
	 */
	const [fontsLoaded, fontError] = useFonts({
		Inter_400Regular,
		Inter_500Medium,
		Inter_600SemiBold,
		Inter_700Bold,
	});
	const fontsReady = fontsLoaded || Boolean(fontError);

	/*
	 * ── Açılış kapısı ──────────────────────────────────────────────
	 *
	 * Splash'ı, uygulamanın açılış istekleri (oturum kontrolü, güncelleme
	 * kontrolü, ilk içerik) bitene kadar — en az 1,2 sn, en çok 3 sn —
	 * açık tutar, sonra ANİMASYONLU kapatır.
	 *
	 * ⚠️ Sıralama: native splash ÖNCE kapanır, JS animasyonu SONRA başlar.
	 * Tersi yapılırsa animasyon native splash'ın arkasında oynar, o da
	 * kapanınca içerik hazır olur ve geçiş bir "sıçrama" olur.
	 */
	useEffect(() => {
		// Font hazır değilken kapı açılmasın: splash, ilk kare boyanana
		// kadar ekranda kalmalı.
		if (!fontsReady) return;
		let cancelled = false;

		async function runStartupGate() {
			try {
				await waitForStartupGate();
			} catch (error) {
				// Bekleme mantığı hata verse bile uygulama kilitlenmemeli.
				console.warn("Açılış kapısı hatası:", error?.message);
			} finally {
				await hideNativeSplash();
				if (!cancelled) setSplashVisible(false);
			}
		}

		runStartupGate();
		return () => {
			cancelled = true;
		};
	}, [fontsReady]);

	/*
	 * ⚠️ UYARLANABİLİR GÖRSEL KALİTESİ (sorun 6)
	 *
	 * "yavaş bağlantı hızında resimler tam yüklenmiyor" şikâyetinin
	 * çözümü iki parçalıdır:
	 *
	 *   1. BAŞLANGIÇ TAHMİNİ — burada başlatılan izleyici, bağlantı
	 *      hücreselse uygulamayı doğrudan düşük kaliteye alır.
	 *   2. GERÇEK ÖLÇÜM — `SmartImage` her yüklemenin gerçek süresini
	 *      raporlar; motor yavaşsa düşürür, hızlanınca yükseltir.
	 *
	 * İkinci parça olmadan uygulama yalnızca "hücresel = yavaş" varsayar
	 * ve yavaş wifi'de küçük görsel göstermeye devam ederdi.
	 */
	useEffect(() => startNetworkQualityWatch(), []);

	/*
	 * ── Push dokunma köprüsü (Faz 5) ──────────────────────────────
	 *
	 * "Yeni bölüm bildirimleri" özet push'una dokunuşu gelen kutusuna
	 * bağlar: soğuk açılış dokunuşu da, ön/arka plandaki dokunuş da
	 * `/(app)/bildirimler` ekranına yönlenir. Web ve TV'de no-op —
	 * bu platformlarda Expo push token üretilmez.
	 */
	useEffect(() => pushTepkisiBagla(), []);

	// Cihaz sınıfını açılışta ısıt (logcat: `[cihaz] tier=...`). Hata sessiz.
	useEffect(() => {
		warmDeviceTier().catch(() => {});
	}, []);

	/*
	 * Yerel vekil portunu açılışta ısıt (`[vekil] port=…`): `startProxy` async
	 * olduğu için ilk oynatma doğrudan CDN'e gider, sonrakiler vekilden.
	 * Ayar kapalıysa / Android değilse / hata → sessiz no-op.
	 */
	useEffect(() => {
		getPlayerSettings()
			.then((s) => (s?.localProxy ? startProxy() : null))
			.catch(() => {});
	}, []);

	useEffect(() => {
		async function lockTVOrientation() {
			try {
				if (Platform.isTV) {
					// TV ise daima yatay (Landscape) olarak kilitle
					await ScreenOrientation.lockAsync(
						ScreenOrientation.OrientationLock.LANDSCAPE
					);
				} else {
					// Telefon veya tablet ise serbest bırak veya varsayılan portre yap
					await ScreenOrientation.unlockAsync();
				}
			} catch (e) {
				console.warn("Ekran yönü kilitlenirken hata oluştu:", e);
			}
		}

		lockTVOrientation();
	}, []);

	/*
	 * ── Kaldığı yerden devam et (arka plan → ön plan) ─────────────
	 *
	 * Eskiden burada `clearScreenMemory()` + `router.replace("/")` vardı:
	 * uygulama arka plandan öne gelince bilerek ana sayfaya ve en üste
	 * dönüyordu. Kullanıcı isteği ters yönde: son ekranda, son konumda
	 * devam etsin. `<Stack/>` zaten ekranları mount durumunda tutuyor;
	 * yukarıdaki temizliğin ikisi de bu yüzden kaldırıldı. Öne dönüşte
	 * hiçbir şey yapılmaz — ne gezinme değişir ne kaydırma sıfırlanır.
	 *
	 * Gerçek soğuk açılışta da (kullanıcı uygulamayı tamamen kapatıp
	 * sonra launcher'dan açarsa) aynı davranış korunur: JS bağlamı
	 * yeniden kurulur ama hiçbir yerde anasayfaya zorlama yok.
	 */

	/*
	 * ── OTA güncellemeleri (expo-updates · custom server) ───────────
	 *
	 * APK yeniden derlemeye gerek bırakmayan JS sürüm akışı: kontrol
	 * YALNIZCA uygulama açılışında bir kez, sessizce yapılır; güncelleme
	 * arka planda indirilir ve açılış penceresi (splash süresi) içinde
	 * tamamlanırsa AYNI açılışta splash altında sessizce uygulanır; yoksa
	 * bir sonraki açılışta native devreye girer. Uygulama AÇIKKEN
	 * kontrol/reload YOK (RootLayout navigasyona abone edilmez).
	 * Bildirim tercihi Ayarlar → "Güncelleme Bildirimi" satırında.
	 *
	 * ⚠️ Çağrı `OtaUpdateWatcher` içinde: kanca `useFeedback()` kullandığı
	 * için `AppFeedbackProvider`'ın ALTINDA mount olmalı. RootLayout'un
	 * gövdesinde çağrılırsa provider henüz kurulmamış olur.
	 */

	if (!fontsReady) return null;

	return (
		<ThemeProvider>
			{/* Uygulama geneli onay diyaloğu + toast katmanı. En dışta:
			    aşağıdaki tüm provider'lar `useFeedback()` kullanabilsin. */}
			<AppFeedbackProvider>
			<TVFocusProvider>
			<OtaUpdateWatcher />
			<RouteActionWatcher />
			{/*
			 * AppUpdateProvider en dışta: hem banner hem ayarlar satırı
			 * aynı güncelleme durumunu okusun diye tek doğruluk kaynağı
			 * burada. Açılışta otomatik kontrolü bu provider başlatır.
			 */}
			<AppUpdateProvider>
				<AuthProvider>
					<SyncProvider>
						<PlayerSettingsProvider>
							<DownloadProvider>
							<LanguageDisplayProvider>
								<SafeAreaProvider>
									<LibraryStatusProvider>
									<AppMenuProvider>
									{/*
									 * ⚠️ SORUN 4 (GENEL) — `<Slot/>` → `<Stack/>`.
									 *
									 * `<Slot/>` yalnızca ODAKTAKİ ekranı çizer;
									 * başka bir ekrana gidildiğinde önceki ekran
									 * **tamamen unmount** olur. Bu yüzden geri
									 * tuşuna basıp dönüldüğünde:
									 *   • kaydırma konumu sıfırlanıyordu,
									 *   • seçili filtre/sekme sıfırlanıyordu,
									 *   • yüklenmiş veri (kategori sayfaları gibi)
									 *     baştan isteniyordu.
									 *
									 * `<Stack/>` ekranları yığın hâlinde TUTAR:
									 * önceki ekran mount durumunu ve dolayısıyla
									 * kaydırma konumunu, filtreleri ve indirilmiş
									 * satırları korur. Aynı zamanda Android geri
									 * tuşu ile sistem geri gezinmesi de doğru
									 * çalışır.
									 *
									 * TV'de animasyon KAPALI: 10 feet UI'de geçiş
									 * efekti kumandaya gecikme olarak yansıyor ve
									 * akıcılığı düşürüyor.
									 */}
									<AppErrorBoundary
										onCancel={() => router.replace("/")}>
									<Stack
										screenOptions={{
											headerShown: false,
											animation: Platform.isTV
												? "none"
												: "slide_from_right",
											contentStyle: {
												backgroundColor: "#131315",
											},
										}}
									/>
									</AppErrorBoundary>
									{/* absolute banner + modal: düzen akışına dokunmaz. */}
									<UpdateBanner />
									<UpdateSheet />
									{/* Açılışta zorunlu izin kontrolü (madde 3). */}
									<MissingPermissionsGate />
									{/*
									 * Son çocuk = en üstte. Native splash'ın
									 * hemen altında bekler, kapı açılınca
									 * animasyonla kaybolur. TV'de native
									 * splash hiç görünmediği için bu katman
									 * açılış ekranının kendisidir.
									 */}
									<SplashOverlay visible={splashVisible} />
									</AppMenuProvider>
									</LibraryStatusProvider>
								</SafeAreaProvider>
							</LanguageDisplayProvider>
						</DownloadProvider>
					</PlayerSettingsProvider>
					</SyncProvider>
				</AuthProvider>
			</AppUpdateProvider>
			</TVFocusProvider>
			</AppFeedbackProvider>
		</ThemeProvider>
	);
}
