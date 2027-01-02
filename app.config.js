// app.config.js
//
// Tüm ikon/splash/favicon/TV asset'ı seçimi APP_VARIANT'a göre burada yapılır.
// Asset'lar scripts/generate-icons/generate.mjs ile üretilir (assets/icons/<release|preview|dev>/).
//
//   APP_VARIANT=development  → assets/icons/dev/*
//   APP_VARIANT=preview      → assets/icons/preview/*
//   (yok / production)       → assets/icons/release/*
//
// Yeni bir konsept üretmek için: node scripts/generate-icons/generate.mjs
// Değişiklik sonrası: bunx expo prebuild --clean && rebuild.

import { withAndroidManifest, withDangerousMod } from "@expo/config-plugins";
import fs from "node:fs";
import path from "node:path";

/*
 * ── Yerel vekil için cleartext izni (yalnız 127.0.0.1/localhost) ──
 *
 * `modules/stream-proxy` 127.0.0.1'e http ile bağlanır; targetSdk ≥ 28'de
 * cleartext varsayılan engelli. Tüm cleartext'i açmak yerine network security
 * config yazılır: base-config kapalı, yalnız loopback açık. `android/`
 * gitignored olduğu için dosya prebuild'de plugin tarafından üretilir.
 *
 * ⚠️ DEBUG AYRI DOSYA: Android'de `networkSecurityConfig` varken manifestteki
 * `android:usesCleartextTraffic="true"` (debug manifestinde var) YOK SAYILIR.
 * Bu yüzden base-config=false debug build'de de geçerli olur ve Metro / dev
 * araçlarının http bağlantısı (`http://<LAN IP>:8081`, emülatörde `10.0.2.2`)
 * "CLEARTEXT communication ... not permitted" ile düşer. Debug source set'ine
 * kendi config'i yazılır: debug'da tüm cleartext açık, release/preview'da
 * yalnız loopback.
 */
const NETWORK_SECURITY_CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
	<base-config cleartextTrafficPermitted="false"/>
	<domain-config cleartextTrafficPermitted="true">
		<domain includeSubdomains="false">127.0.0.1</domain>
		<domain includeSubdomains="false">localhost</domain>
	</domain-config>
</network-security-config>
`;

const NETWORK_SECURITY_CONFIG_DEBUG_XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
	<base-config cleartextTrafficPermitted="true"/>
</network-security-config>
`;

const withLocalhostCleartext = (config) => {
	config = withAndroidManifest(config, (c) => {
		const application = c.modResults.manifest.application?.[0];
		if (application) {
			application.$["android:networkSecurityConfig"] =
				"@xml/network_security_config";
		}
		return c;
	});
	config = withDangerousMod(config, [
		"android",
		(c) => {
			const src = path.join(c.modRequest.platformProjectRoot, "app", "src");
			// Kaynak seti önceliği: build type (debug) > main; aynı isimli
			// kaynağı debug build'de debug sürümü ezer.
			for (const [set, xml] of [
				["main", NETWORK_SECURITY_CONFIG_XML],
				["debug", NETWORK_SECURITY_CONFIG_DEBUG_XML],
			]) {
				const dir = path.join(src, set, "res", "xml");
				fs.mkdirSync(dir, { recursive: true });
				fs.writeFileSync(path.join(dir, "network_security_config.xml"), xml);
			}
			return c;
		},
	]);
	return config;
};

const VARIANT_DIR = {
	development: "dev",
	dev: "dev",
	preview: "preview",
	release: "release",
	production: "release",
};

const SPLASH_BG = "#0B0E14";
const NOTIFICATION_COLOR = "#FF3D5E";
const SPLASH_WIDTH = 260;

const iconPaths = (dir) => ({
	icon: `./assets/icons/${dir}/icon.png`,
	favicon: `./assets/icons/${dir}/favicon.png`,
	splash: `./assets/icons/${dir}/splash-icon.png`,
	notification: `./assets/icons/${dir}/notification-icon.png`,
	adaptiveForeground: `./assets/icons/${dir}/icon-adaptive-foreground.png`,
	adaptiveBackground: `./assets/icons/${dir}/icon-adaptive-background.png`,
	adaptiveMonochrome: `./assets/icons/${dir}/icon-adaptive-monochrome.png`,
	tvIcon: `./assets/icons/${dir}/icon.png`,
	tvBanner: `./assets/icons/${dir}/tv-banner.png`,
	tv: {
		icon: `./assets/icons/${dir}/tv-icon.png`,
		iconSmall: `./assets/icons/${dir}/tv-icon-small.png`,
		iconSmall2x: `./assets/icons/${dir}/tv-icon-small-2x.png`,
		topShelf: `./assets/icons/${dir}/tv-topshelf.png`,
		topShelf2x: `./assets/icons/${dir}/tv-topshelf-2x.png`,
		topShelfWide: `./assets/icons/${dir}/tv-topshelf-wide.png`,
		topShelfWide2x: `./assets/icons/${dir}/tv-topshelf-wide-2x.png`,
	},
});

/**
 * app.json'daki plugin listesini varyanta göre yamalar.
 * Plugin'ler hem düz string ("expo-notifications") hem dizi (["expo-notifications", {...}])
 * olarak gelebilir — ikisi de ad üzerinden normalize edilir.
 * app.json'da tanımlı renk/genişlik gibi ayarlar korunur, sadece yollar varyanta göre değişir.
 */
const patchPlugins = (plugins, p) =>
	(plugins ?? []).map((entry) => {
		const name = Array.isArray(entry) ? entry[0] : entry;
		const opts = Array.isArray(entry) && entry[1] ? entry[1] : {};

		switch (name) {
			case "expo-build-properties":
				return [
					"expo-build-properties",
					{
						...opts,
						android: {
							...(opts.android ?? {}),
							// Windows'ta Android SDK'nin varsayılan CMake 3.22.1'i
							// (ninja 1.10) 260 karakter sınırına takılıyor; long-path
							// destekli 3.31.6'ya geçilir (bkz. Expo "windows-long-paths").
							// Linux/EAS build'lerinde bu anahtar yazılmaz.
							...(process.platform === "win32"
								? { cmakeVersion: "3.31.6" }
								: {}),
						},
					},
				];

			case "expo-notifications":
				return [
					"expo-notifications",
					{
						icon: p.notification,
						color: opts.color ?? NOTIFICATION_COLOR,
					},
				];

			case "expo-splash-screen":
				return [
					"expo-splash-screen",
					{
						backgroundColor: opts.backgroundColor ?? SPLASH_BG,
						image: p.splash,
						imageWidth: opts.imageWidth ?? SPLASH_WIDTH,
					},
				];

			case "@react-native-tvos/config-tv":
				return [
					"@react-native-tvos/config-tv",
					{
						...opts,
						androidTVBanner: p.tvBanner,
						androidTVIcon: p.tvIcon,
						appleTVImages: p.tv,
					},
				];

			default:
				return entry;
		}
	});

export default ({ config }) => {
	/*
	 * Normalize edilir: `VARIANT_DIR` anahtarları küçük harf olduğu için
	 * "Development" gibi bir değer sessizce release'a düşerdi.
	 */
	const APP_VARIANT = (process.env.APP_VARIANT || "release")
		.trim()
		.toLowerCase();
	const dir = VARIANT_DIR[APP_VARIANT] ?? VARIANT_DIR.release;
	const p = iconPaths(dir);
	const isDev = dir === "dev";

	/*
	 * TEK KARAR NOKTASI (⚠️ kritik).
	 *
	 * Hem native asset'lerin klasörü (`p`, yani `dir`) hem paket adı **aynı
	 * `dir` değerinden** türetilir. İkisi ayrı ayrı hesaplanırsa, `VARIANT_DIR`
	 * içinde karşılığı olan ama buradaki koşul listesine takılmayan bir değer
	 * şu ölümcül karışımı üretir:
	 *
	 *   APP_VARIANT=dev → native splash = "dev", paket adı = "…streampulse"
	 *
	 * Açılışta JS katmanı paket adından varyantı çözer (bkz.
	 * src/components/splash/variant.js) ve "release" görselini çizer; native
	 * katman ise "dev" görselini. Sonuç: önce dev, sonra release splash —
	 * yani bu işin başlangıcındaki hata. `dir`'ı tek kaynak yapmak bunu
	 * yapısal olarak imkânsız kılar.
	 */
	const APP_ID = {
		dev: "tr.net.burakaydogan.streampulse.dev",
		preview: "tr.net.burakaydogan.streampulse.preview",
		release: "tr.net.burakaydogan.streampulse",
	};

	const APP_NAME = {
		dev: "Stream Pulse (Dev)",
		preview: "Stream Pulse (Preview)",
		release: "Stream Pulse",
	};

	const getAppId = () => APP_ID[dir];
	const getAppName = () => APP_NAME[dir];

	return {
		...config,
		owner: "darkpuye",
		name: getAppName(),

		/*
		 * ── OTA (expo-updates · custom server) ─────────────────────
		 *
		 * runtimeVersion SABİT "2" (appVersion politikası DEĞİL). JS-only
		 * değişiklikte DEĞİŞTİRİLMEZ; yalnızca native modül / gradle /
		 * plugin değişikliğinde elle artırılır. Sürüm numarası her APK'da
		 * artar ama runtime'ı otomatik artırmak eski APK'ları OTA'dan
		 * koparırdı.
		 *
		 * Sunucu: XPrem (expo-open-ota) —
		 * https://ota.burakaydogan.net.tr/manifest. İstekler `expo-app-id`
		 * (StreamPulse'a özgü kayıt) ve `expo-channel-name` başlığıyla
		 * gider; kanal RELEASE_CHANNEL env'inden, tanımsızsa "release"
		 * fallback'inden gelir.
		 *
		 * checkAutomatically ON_ERROR_RECOVERY: açılışta native bekleme
		 * YOK; kontrol manuel olarak JS tarafında
		 * (src/hooks/useOtaUpdate.js) YALNIZCA uygulama açılışında bir kez
		 * yapılır. fallbackToCacheTimeout=0 → embedded bundle anında
		 * başlar, güncelleme arka planda iner.
		 *
		 * Kod imzası: sunucu manifest'i private key ile imzalar; APK'ya
		 * gömülü `certs/certificate.pem` (public) doğrular. İmza tutmazsa
		 * güncelleme REDDEDİLİR. certs/*.pem .gitignore'da (makine-lokal,
		 * AstorTest2 ile aynı tutum); sunucunun imza anahtarı ile bu
		 * sertifikaların EŞLEŞMESİ gerekir. disableCodeSigning bilgisi:
		 * DISABLE_CODE_SIGNING=1 ile test amaçlı kapatılabilir.
		 */
		// Native modül (stream-downloader) eklendi: eski APK'lar (runtime "1")
		// bu modülü içermez, OTA ile yeni JS gelirse çökerdi. Belgelenen
		// appVersion politikası ile eski APK'lar OTA almaz.
		//
		// "3" — peek menü: gesture-handler 3 / reanimated 4.7 native tarafı
		// değişti. Bu modülleri içermeyen APK'lar OTA almamalı.
		//
		// "4" — react-native-video plugin: VideoPlaybackService +
		// FOREGROUND_SERVICE_MEDIA_PLAYBACK eklendi. Eski APK (runtime "3")
		// bu servisi manifestinde taşımaz; yeni JS `showNotificationControls`
		// açarsa servis başlatma hatası verir. Eski APK'lar OTA almamalı.
		runtimeVersion: "4",
		...{
			updates: {
				url: "https://ota.burakaydogan.net.tr/manifest",
				codeSigningMetadata:
					isDev || process.env.DISABLE_CODE_SIGNING
						? undefined
						: { keyid: "main", alg: "rsa-v1_5-sha256" },
				codeSigningCertificate:
					isDev || process.env.DISABLE_CODE_SIGNING
						? undefined
						: "./certs/certificate.pem",
				enabled: true,
				checkAutomatically: "ON_ERROR_RECOVERY",
				fallbackToCacheTimeout: 0,
				requestHeaders: {
					/*
					 * XPrem güncelleme seçimini expo-app-id + expo-channel-name
					 * ikilisiyle yapar. Channel build SIRASINDA APK'ya gömülür;
					 * RELEASE_CHANNEL tanımsızsa JSON.stringify değeri SESSİZCE
					 * düşürür ve sunucu channel çözümleyemez — fallback şart
					 * (manuel `bunx expo prebuild` sırasında env'i unutmak kolay).
					 */
					"expo-channel-name":
						process.env.RELEASE_CHANNEL || "release",
					"expo-app-id": "46297b13-b95e-43b4-90da-cebab8f8741a",
				},
			},
		},

		icon: p.icon,

		ios: {
			...config.ios,
			bundleIdentifier: getAppId(),
			icon: p.icon,
		},

		android: {
			...config.android,
			package: getAppId(),
			adaptiveIcon: {
				backgroundColor: SPLASH_BG,
				foregroundImage: p.adaptiveForeground,
				backgroundImage: p.adaptiveBackground,
				monochromeImage: p.adaptiveMonochrome,
			},
		},

		web: {
			...config.web,
			favicon: p.favicon,
		},

		plugins: [...patchPlugins(config.plugins, p), withLocalhostCleartext],

		extra: {
			...config.extra,
			eas: {
				projectId: "6e7b0adb-396f-4d06-b66d-bea82406c890",
			},
			variant: APP_VARIANT,
			iconVariant: dir,
			API_URL: "https://movieapi.burakaydogan.net.tr",
			/*
			 * APK güncelleme (modules/apk-update).
			 *
			 * Repo: burak-ayd/StreamPulse (public). Değeri build ortamından
			 * gelen EXPO_PUBLIC_GITHUB_REPO her zaman ETER; aşağıdaki
			 * değer yalnızca ortam değişkeni tanımlı değilken kullanılır.
			 *
			 * Boş da bırakılabilir: o zaman güncelleme kapalıdır ve uygulama
			 * yine açılır. Repo yayınlanmadan önce çalışmaya devam etmeli.
			 */
			apkUpdate: {
				githubRepo:
					process.env.EXPO_PUBLIC_GITHUB_REPO ||
					"burak-ayd/StreamPulse",
				githubToken: process.env.EXPO_PUBLIC_GITHUB_TOKEN ?? "",
				assetHint: "streampulse",
			},
		},
	};
};
