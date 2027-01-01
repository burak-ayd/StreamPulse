# StreamPulse oynatma + TV performans planı

Kaynak: `docs/ozgurceizle-karsilastirma.md` (rakip incelemesi).
Kapsam: Android telefon + Android TV. iOS kapsam dışı (davranış aynı kalır, dokunulmaz).
Durum: plan only — bu dosya uygulama sırasını, dosyaları ve kabul kriterlerini tanımlar.

## Hedef (ölçülebilir)

| Metrik | Bugün | Hedef |
|---|---|---|
| TTFF (oynat'a bas → ilk kare), TV stick, HLS | ölçülmüyor | ≤ 3.5 s (medyan), telemetriye yazılıyor |
| Yeniden tampon (rebuffer) sayısı / 10 dk, TV | ölçülmüyor | ≤ 1 |
| Kaynak düşünce sıradakine geçiş | JS, elle | otomatik, aynı pozisyonda (Faz 4 sonrası tercih) |
| TV'de odak hareketi → çizim | JS render (500 ms'de bir `setCurrentTime`) | hızlı gezinmede ek render yok |
| Oynatma sırasında JS'e düşen olay | 2/s `onProgress` + her 5 s tam liste AsyncStorage yazımı | 1/s + yalnız bellek, kapanışta yaz |
| arm64 APK | 66 MB | hedef yok (takip edilir) |

Varsayılan kararlar (sormaya gerek yok, geri alınabilir): Faz 4 bir ayar bayrağı arkasında
(`settings.player.localProxy`, varsayılan açık, tvstick'te kapalı, hata olursa doğrudan CDN'e düşer);
Faz 3'te önce RNV patch denenir, 1 günden uzun sürerse B planına (native modül) geçilmeden durulur.

## Kapsam dışı

- Cihazda site kazıma (StreamPulse'ta sunucu yapıyor — kopyalanmaz).
- Ayrı TV uygulaması / ayrı JS paketi (aynı ağaç kalır).
- Arayüz teknolojisi değişimi (WebView/RN tartışması — kazanç orada değil).
- APK küçültme, ölü kod temizliği.

---

## Faz 0 — Ölçüm altyapısı (0.5–1 gün)

Amaç: "yavaş" şikâyetini sayıya bağlamak. Bu faz bitmeden diğerlerinin etkisi kanıtlanamaz.

**T0.1 — Oynatma telemetrisi** (0.5 g)
- `VideoPlayer.jsx`: `onLoadStart` / `onLoad` / `onReadyForDisplay` / `onBuffer` / `onError` zaman damgalarından
  `{ttffMs, firstBufferMs, rebufferCount, rebufferMs, sourceIndex, isTv, tier}` üret.
- Kaydetme yeri: mevcut hata paneli kanalı (`src/services/errorReporter.js` deseni) → oturum kapanışında
  tek kayıt (`playback_metrics`), her olayda değil.
- `console.log('[oynatma] …')` satırına `ttff` ekle (logcat ile hızlı ölçüm).
- Kabul: TV'de bir bölüm açıldıktan sonra panelde tek `playback_metrics` kaydı (alanlar dolu); `expo lint` temiz.

**T0.2 — Test komutu** (0.25 g)
- `package.json`'da `test` betiği yok. Ekle: `"test": "node --test src/utils/__tests__/*.test.js"`.
- Kotlin birim testleri yalnız `modules/stream-downloader/android/src/test` altında (8 dosya, JUnit + MockWebServer);
  autolinking modülü `settings.gradle`'da statik `include` değil → doğrudan `./gradlew :stream-downloader:testDebugUnitTest`
  çalışmayabilir. `android/` altında `gradlew :app:tasks --all | findstr testDebugUnitTest` ile modül görev adı tespit
  edilip `"test:android"` betiğine yazılır (bulunamazsa raporda not olarak kalır, bloklamaz).
- Kabul: `npm test` mevcut 12 dosyayı çalıştırır, hepsi geçer (doğrulandı: `node --test src/utils/__tests__/hlsPlaylist.test.js` → 3/3).

## Faz 1 — Ayar seviyesi kazanımlar (3 gün)

**T1.1 — `bufferConfig`** (0.5 g)
- `src/utils/playerBuffers.js` (yeni, saf): `bufferConfigFor({tier, isTv, qualityCap}) → {minBufferMs, maxBufferMs,
  bufferForPlaybackMs, bufferForPlaybackAfterRebufferMs, backBufferDurationMs}`.
  Başlangıç değerleri (ozgurceizle tier'larından uyarlanmış): tvstick 30k/60k + 5k/8k, tv 40k/75k + 2.5k/5k,
  telefon 30k/60k + 2.5k/5k, `backBufferDurationMs` tv/telefon 5k, tvstick 0.
- `VideoPlayer.jsx`: `<Video bufferConfig={bufferConfig}>`. (`react-native-video` 6.19 prop'u destekliyor:
  `node_modules/react-native-video/.../BufferConfig.kt` + `ReactExoplayerView.java:571`.)
- Test: `src/utils/__tests__/playerBuffers.test.js` (node:test) — tier eşlemesi ve tavan/alt sınır.
- Kabul: test geçer; TV'de `adb logcat` ile `LoadControl` kaynaklı takılma şikâyeti azalır; uygulama açılışında
  `minBufferMs` < `maxBufferMs` doğrulaması assert edilir.

**T1.2 — `onProgress` render maliyeti** (1.5 g)
- Sorun: `handleProgress` (VideoPlayer.jsx, `onProgress` = 500 ms) her seferinde `setCurrentTime` +
  `setPlayableDuration` çağırıyor ⇒ 98 KB'lık `VideoPlayer` bileşeni oynatma boyunca saniyede 2 kez render.
- Çözüm: ilerleme durumunu `VideoPlayer`'dan çıkar: `currentTime`/`playableDuration` için küçük bir store
  (`src/utils/playerClock.js`, `useSyncExternalStore` + `getSnapshot`), yalnız ilerleme çubuğu/etiketlerini
  tüketen bileşenler abone (`PlayerControls`, `SwipeSeekPreview`, `useWatchProgress` ref'ten okur).
  `VideoPlayer` içinde `currentTimeRef` zaten var; state'e geri döndürülmez.
- Kabul: React DevTools (veya geçici render sayacı) ile oynatma sırasında `VideoPlayer` render'ı 0/10 s;
  `/kontrol/` oynatma davranışı (seek, geri sayım, ilerleme yazımı) değişmiyor; `npm test` geçer.

**T1.3 — `saveContinueWatching` sıcak yolu** (1.5 g)
- Sorun: `useWatchProgress` 5 s'lik adımlarda `storage.js:saveContinueWatching` çağırıyor; fonksiyon tüm listeyi
  AsyncStorage'dan okuyup (`JSON.parse`), yeniden yazıp (`JSON.stringify`), `notifyStorageChange` ile
  dinleyicileri tetikliyor ⇒ oynatma boyunca ana sayfa "Devam et" satırı ve bağlı ekranlar yeniden çiziliyor.
- Çözüm: (a) oynatıcı açıkken yalnız bellekte tut (mikro-batch), (b) `pause`/`onEnd`/ekran kapanışı ve
  30 s'lik seyrek noktalarda yaz, (c) `notifyStorageChange`'i oynatıcı kapanınca tek sefer yay.
  `mutate()` sızdırmaz; `useWatchProgress` kaydın en güncel değerle gittiğini `flush` ile garanti eder
  (uygulama arka plana atılınca `AppState` → flush). Hijyen: `getDeviceId()` sonucu bir kez okunur.
- Test: `src/utils/__tests__/continueWatching.test.js` — flush olmadan yazım yok, flush sonrası tek yazım,
  bile en son değer; `completed` davranışı değişmez.
- Kabul: TV'de oynatma sırasında `AsyncStorage.setItem` çağrısı 10 dk'da ≤ 3; ana sayfa oynatma sırasında
  render olmuyor; geri tuşuyla çıkışta devam konumu korunuyor (saha kontrolü).

## Faz 2 — Cihaz katmanı (3.5 gün)

**T2.1 — `modules/device-tier`** (2 g)
- Yeni Expo modülü, `modules/subtitle-style` deseninin kopyası (`expo-module.config.json` + `ModuleDefinition`).
- Kotlin: `Function("getInfo")` → `{tier, isTv, isLowRam, memoryClassMb, maxDecodeHeight, cores}`:
  - `UiModeManager.currentModeType == TELEVISION || packageManager.hasSystemFeature(FEATURE_LEANBACK)` → TV
  - TV + (`isLowRamDevice` || `memoryClass ≤ 192` || `cores ≤ 4`) → `tvstick`, TV → `tv`
  - `MediaCodecList(REGULAR_DECODERS)` ile `VideoCapabilities.getMaxSupportedInstanceSize`/profile boyutundan
    `maxDecodeHeight` (başarısızsa 0 = sınır yok).
- JS: `src/utils/deviceTier.js` — bir kez çağırır, önbelleğe alır; modül yoksa `Platform.isTV` fallback'i
  (`tv` / `phone`). Değer `App` açılışında ısıtılır (`src/app/_layout.jsx`).
- Test: `modules/device-tier/android/src/test/.../DeviceTierTest.kt` (saf `classify(isTv, lowRam, memory, cores)`).
- Kabul: `./gradlew :device-tier:testDebugUnitTest` (veya `test:android`) geçer; TV stick'te `tier=tvstick`
  loglanır, telefonda `phone`.

**T2.2 — Tier'ı tüket** (1.5 g)
- `playerBuffers.js` girdisi `tier` olur (T1.1'deki imza buna hazır).
- `src/utils/imageQuality.js`: başlangıç kalitesi parametreli olsun; `tvstick` "low" ile başlar
  (şu an sabit `high` — zayıf cihazda ilk ekran posterleri tam boy ister).
- `HeroBanner.jsx` / `index.jsx`: `tvstick`'te arka plan afişi `original` yerine `w780`, gradient/parallax
  yok; `SplashOverlay` animasyonu kısa yolu.
- `src/app/(app)/settings/player.jsx`: "Cihaz sınıfı" satırı (bilgi amaçlı, salt okunur) + zayıf cihazda
  "performans modu" anahtarı (buffer/prefetch görünür olsun).
- Kabul: TV stick'te açılış→ana sayfa ilk kart medyan süresi ölçülür ve düşer (önce/sonra: 3 açılış,
  `performance.now()` logu); `npm test` geçer; telefonda fark yok.

## Faz 3 — Kalite seçimini hileden kurtar (3.5 gün, orta risk)

**T3.1 — RNV'ye video track override** (2 g)
- `node_modules/react-native-video` Android tarafına `selectedVideoTrack` desteği (ExoPlayer
  `TrackSelectionOverride`/`setMaxVideoSize`) ekle → `patches/react-native-video+6.19.3.patch`
  (`patch-package` eklenir, `postinstall`).
- Alternatif (1 günden uzun sürerse): bırak, `localHlsMaster.js` kalır; karar `docs/`'a not düşülür.
- Kabul: tek master (hack'siz) URL ile seçilen varyant sabit kalır; ses rendition'ları korunur; canlı yayında
  davranış değişmez; patch `npm ci` sonrası uygulanır.

**T3.2 — `useVideoSource`/`VideoPlayer` kalite yolunu sadeleştir** (1.5 g)
- `localHlsMaster.js`, `localHlsName.js`, `hlsUrl.js`'teki kalite-master yazımı kaldırılır; yerine
  `selectedVideoTrack` prop'u. `videoKey`'in URL karmaşıklığı azalır (anlık kalite değişimi, yeniden
  init yok).
- Test: mevcut `variantId`/`localHlsName` testleri silinir; yeni `qualityTrack.test.js` (seçim → prop eşlemesi).
- Kabul: kalite değiştirince konum korunur ve `<Video>` yeniden kurulmaz (log ile); `npm test` geçer.

## Faz 4 — Segment okuma-ahead (yerel vekil) (9 gün, yüksek risk)

En yüksek getiri, en yüksek risk. **Bayrak arkasında**, ilk sürüm yalnız VOD HLS, hata olursa sessizce
doğrudan CDN'e düşer.

**T4.1 — `modules/stream-proxy` (Kotlin)** (5 g)
- `java.net.ServerSocket` (127.0.0.1, 47800–47820, ilk boş port) + OkHttp (RNV ile geliyor) veya
  `HttpURLConnection` ile minimal vekil. Sorumluluklar (ozgurceizle `proxy.rs`, 92 KB Rust — birebir değil, öz):
  - `GET /p?u=<base64 url>&h=<base64 başlık json>` → isteği CDN'e iletir, gövdeyi aktarır.
  - m3u8 görüldüğünde: segment URI'lerini vekil URL'lerine çevirir (master ise varyant URI'leri), `#EXT-X-KEY`
    ve `#EXT-X-MAP` dahil; göreli yolları mutlak yapar.
  - segmentler için **okuma-ahead**: istenen segmentin medya listesindeki sonraki 2–3 segmenti arka planda çeker,
    RAM'de tutar (hedef ~24 MB, 30 s bayatlama), uçuştaki aynı isteği birleştirir, `Range` isteklerini
    bellekten dilimler.
  - `Referer`/`User-Agent`/`Cookie` enjeksiyonu `h` parametresinden.
- JS: `src/utils/streamProxy.js` — `proxyUrl(url, headers)` + `isAvailable()`; `useVideoSource.js` HLS
  kaynağını (yalnız `platform.android`, ayar açık, VOD) vekile çevirir. `String url` yerine `file://`/`http://`
  ayrımı yapmaz; `source.headers` CDN'e vekil tarafından konur (RNV başlık taşıma yükü de gider).
- Test: Kotlin birim testleri (playlist rewrite, göreli URI, Range dilimleme, in-flight birleştirme);
  `streamProxy.test.js` (URL/base64 üretimi, bayrak kapalıyken dokunmaz).
- Kabul: cihazda aynı bölüm vekil açık/kapalı ölçülür: TTFF ve `rebufferCount` telemetrisi (Faz 0) vekil
  açıkken iyileşmeli; canlı yayın ve MP4 yolları değişmemeli; vekil çökerse oynatma doğrudan CDN'den sürer.

**T4.2 — Bayrak + ayar** (2 g)
- `DEFAULT_PLAYER_SETTINGS`'a `localProxy: true` (`src/utils/storage.js`, `migrate.js` varsayılan), ayar ekranı
  (`settings/player.jsx`): "Hızlı akış (yerel vekil)" anahtarı; `tvstick`'te varsayılan kapalı.
- Kabul: ayar değişimi anında (yeni oturumda) etkili; varsayılanlar cihaz tier'ına göre doğru.

**T4.3 — Saha ölçümü + ince ayar** (2 g)
- Aynı 3 içerik (film, dizi, live) üzerinde açık/kapalı 5'lik ölçüm → `docs/olcum-sonuclari.md`.
- Kabul: en az bir senaryoda TTFF iyileşmesi kayıtlı; regresyon varsa bayrak varsayılanı kapanır.

## Faz 5 — TV gezinme (3.5 gün, düşük risk)

**T5.1 — "Tuş basılı" (hurry) modu** (2 g)
- `src/utils/focusHurry.js` (yeni): `noteFocusMove()` — ardışık odak değişimi < 120 ms ise 250 ms boyunca
  `hurried=true` (`useSyncExternalStore`). Kaynak: `TVPressable.onFocus` (zaten var).
- Tüketiciler: `SmartImage` (hurried iken yeni yükleme başlatmaz, düşük çözünürlüklü placeholder),
  `HeroBanner` (arka plan değişimini atlar), `useFocusCentering` (hurried iken ardışık hareketlerde hedefi
  atlar = stride 2). `HomeSkeleton`/`CategoryCardSkeleton` yolları etkilenmez.
- Test: `focusHurry.test.js` (zaman penceresi, sönme).
- Kabul: TV'de kumandayı basılı tutunca odak gecikmesi düşer (video kaydı veya 20 adımda algılanan süre);
  tek adımda davranış aynı.

**T5.2 — Arka plan işlerini odak sırasında durdur** (1 g)
- `SyncContext`/`LibraryStatusContext` periyodik tetiklerini ve `SyncContext` ağ çağrılarını hurried iken
  ertele (klavyede `deferBackgroundWork` eşleniği: bir iş bitince 250 ms bekle → sıradaki).
- Kabul: TV'de senkron çalışırken odak hareketi ölçülür: takılma yok; senkron gecikmesi ≤ 1 temizlik.

**T5.3 — `live.jsx` `extraData` denetimi** (0.5 g)
- `TVPressable` kendi `isFocused`'ını tutuyor; `ChannelCard`'ın `isFocused` prop'u için tek neden bulunuyorsa
  kaldır (`extraData={odaktakiIndex}` → çıkar, kart odaklandığında kendi kendine güncelleşsin). Ölçüm
  öğrenci: TV'de kanal ızgarasında 20 odak hareketinde JS thread'de commit sayısı.
- Kabul: ölçüm ≤ %20 düşüş, görsel regresyon yoksa kaldır; değilse doküman notu ile bırak.

## Bağımlılıklar (DAG)

```
T0.2 (test)  ─┬─→ T1.1 ─→ T2.2
              ├─→ T1.2
              └─→ T1.3
T0.1 (telemetri) ─→ T4.3   (ölçüm için gerekli)
T2.1 (tier) ─→ T2.2, T4.2 (tvstick varsayılanı)
T3.1 ─→ T3.2
T4.1 ─→ T4.2 ─→ T4.3
T5.1 ─→ T5.2
```

## Riskler

| Risk | Olasılık × Etki | Önlem |
|---|---|---|
| RNV patch'i bakım maliyeti (sürüm yükseltmede kırılır) | Orta × Orta | `patch-package`, sürüm yükseltmede ilk iş `T3.1` smoke testi; kırılırsa patch atılıp hack'e dönülür |
| Yerel vekil CDN uyumluluğu (redirect, imzalı URL süresi, Range'siz CDN) | Yüksek × Yüksek | Bayrak varsayılanı açık ama hata halinde tek denemede doğrudan CDN; yalnız VOD; live scope dışı |
| vekil portu cihazda kapalı/dolu | Düşük × Orta | 47800–47820 aralığında ilk boş port; bulamazsa bayrak otomatik kapalı |
| İlerleme durumunu store'a taşırken davranış kayması (geri sayım, seek) | Orta × Orta | Paris yolu değişkenleri aynı `ref`'lerde; manuel senaryo listesi (play, seek, çift dokunma, arka plan) |
| Devam et listesini erteleme → uygulama öldürülünce kaybolan konum | Orta × Yüksek | `AppState` background/blur ve `onEnd`'de flush; testte bu senaryo |
| `bufferConfig` yanlış değerler ⇒ açılış gecikmesi | Düşük × Orta | `bufferForPlaybackMs` 2.5 k'yi geçmez; ölçüm T0.1 ile doğrulanır |

## Doğrulama komutları

```
npm test                      # node --test src/utils/__tests__/*.test.js
npm run test:android          # Kotlin modül birim testleri (modules/*/android/src/test)
npm run lint                  # expo lint
adb logcat -s ReactNativeJS   # ttff / tier / kalite değişimi logları
```

Cihaz kabulü (her fazdan sonra): TV stick + 1 telefon, 3 senaryo (HLS dizi bölümü, MP4 film, canlı kanal),
telemetri kaydından `ttffMs`, `rebufferCount`, `tier` okunur; sonuç `docs/olcum-sonuclari.md`'ye yazılır.

## Sıra gerekçesi (neden bu sıra)

1. **Ölçüm önce** — hedefler (TTFF ≤ 3.5 s, rebuffer ≤ 1) ancak bununla doğrulanır; yoksa "değiştirdim, daha
   iyi oldu" iddiası tahmin kalır.
2. **Faz 1 en yüksek getiri/efor** — hepsi JS/ayar; native build gerekmez (OTA ile de gidebilir; runtimeVersion
   artmaz), risk düşük.
3. **Faz 2 tier'ı Faz 1 ve Faz 5'in ortak girdisi yapar** (buffers + görsel yollar).
4. **Faz 3 hack'i kaldırır**; Faz 4'ün vekilini test etmeyi kolaylaştırır (kalite sabitlenebilir, videoKey
   sadeleşir). Eski `localHlsMaster` + vekil birlikte çalışırken hata ayıklaması zor olurdu.
5. **Faz 4 en pahalı** — bayrak arkasında, geri alınabilir; getirisi ölçülür, olmazsa kapatılır.
6. **Faz 5 bağımsız** — Faz 2 ile paralel yürür (dokunulan dosyalar ayrık: `live.jsx`, `HeroBanner`,
   `SyncContext` vs. player).
