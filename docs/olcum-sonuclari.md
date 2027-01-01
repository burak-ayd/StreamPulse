# StreamPulse oynatma + TV performans ölçüm sonuçları

`docs/iyilestirme-plani.md` uygulandıktan sonra sahadaki tek cihazda alınan ölçümler.
Tarih: 01.01.2027 · Sürüm: release **v1.2.30 / versionCode 104**.

## Cihaz ve ortam

| | |
|---|---|
| Cihaz | UHD Streaming STB (`192.168.1.121:5555`), Realtek RTD1325, Android 14 (SDK 34), 2 GB RAM, `armeabi-v7a` |
| TV özellikleri | `android.software.leanback`, `android.hardware.type.television` |
| Uygulama sınıfı | `[cihaz] tier=tvstick tv=true lowRam=false memoryClassMb=256 cores=4 maxDecodeHeight=2176` |
| Ölçülen içerik | **28 Yıl Sonra: Kemik Tapınağı** (VOD HLS, `.../hls-proxy?u=...28yearslater-...mp4/txt/master.txt`, kaynak `hdfilmcehennemi.mobi`) |
| Ölçüm yöntemi | Uygulama zaten açık/oturumlu; adb kumanda tuşları (`input keyevent`) ile "Oynat" → 20-40 sn oynatma → geri. Değerler `adb logcat -s ReactNativeJS` üzerinden: `[oynatma] ilk kare ttff=NNNms` ve `[oynatma] metrik {...}`. |
| Ayarlar | `tvstick` varsayılanları: Performans Modu açık, Hızlı Akış (Yerel Vekil) kapalı |

TTFF tanımı (tüm derlemelerde aynı iki nokta): `onLoadStart` → ilk kare (`onReadyForDisplay` / ilk `onProgress`).
"Baseline" = değişiklik öncesi `HEAD` (v1.2.29 kodu) release derlemesi; davranışı aynı kalsın diye yalnızca bu iki noktaya **ölçüm** logu eklendi (TTFF + rebuffer sayacı), optimizasyon eklenmedi. Aynı worktree `app.json` değeri 1.2.30/104 idi (cihaza geri kurulabilsin diye).

## Sonuçlar — aynı içerik, aynı cihaz

| Senaryo | TTFF (ms) 3 oturum | TTFF medyan | rebufferCount | rebufferMs (oturum başına) |
|---|---|---|---|---|
| **Baseline** (değişiklik öncesi) | 2152 · 1600 · 1515 | **1600 ms** | 2 · 1 · 1 | 3471 · 2299 · 2766 (ort. 2845) |
| **After** — vekil kapalı (varsayılan) | 2322 · 1210 · 1453 | **1453 ms** | 1 · 1 · 1 | 483 · 1507 · 1118 (ort. 1036) |
| **After** — vekil açık | 3231 · 2126 · 1938 | **2126 ms** | 0 · 1 · 1 | 0 · 922 · 585 (ort. 502) |

Fark (After-kapalı vs Baseline): TTFF medyanı **1600 → 1453 ms (%9 iyileşme)**; oturum başına rebuffer süresi ortalaması **2845 → 1036 ms (%64 iyileşme)**; rebuffer sayısı 1.33 → 1.0.
Hedef TTFF ≤ 3.5 s: her iki senaryoda da karşılanıyor.

Ek gözlem (farklı içerik, karşılaştırma için değil): `Lee Cronin'den Mumya` — After, vekil kapalı: TTFF 2432 · 1449 · 1448 (medyan 1449 ms), rebuffer 0 · 1 · 1.

### Yerel vekil (Faz 4) kararı

Vekil açıkken TTFF 3 oturumun hepsinde daha yüksek (medyan +673 ms); rebuffer süresi ise düşük (502 ms vs 1036 ms).
Planın kuralı "regresyon varsa bayrak varsayılanı kapanır" → **`localProxy` varsayılanı tüm cihaz sınıflarında KAPALI** yapıldı
(`src/utils/playerSettingsDefaults.js:defaultLocalProxy`). Ayar ekranındaki "Hızlı Akış (Yerel Vekil)" anahtarıyla açılabilir;
mekanizma cihazda çalışıyor: `[vekil] port=47800`, `[vekil] kaynak=proxy`, oynatma hatasız.
Telefon/TV sınıfında kazanç ölçülmedi (bağlı cihaz yok).

## Doğrulananlar (cihazda)

- `[cihaz] tier=tvstick ... cores=4 maxDecodeHeight=2176` — T2.1 modülü release'te çalışıyor.
- Telemetri: her oturum sonunda tek `[oynatma] metrik` kaydı (TTFF, firstBufferMs, rebufferCount, rebufferMs, sourceIndex, isTv, tier, reason, plugin).
  Aynı kayıt `reportPlaybackMetrics` ile `/api/errors` kanalına (`action=playback_metrics`) gidiyor. **Admin panelde göründüğü teyit edilmedi.**
- Ayarlar ekranı: `Cihaz Sınıfı: TV Stick (zayıf donanım) · 256 MB bellek · 4 çekirdek`, `Performans Modu` açık (tvstick), `Hızlı Akış (Yerel Vekil)` kapalı (varsayılan).
- Cleartext izni: `android/app/src/main/res/xml/network_security_config.xml` üretiliyor, manifestte `android:networkSecurityConfig="@xml/network_security_config"`; base kapalı, yalnız `127.0.0.1`/`localhost` açık.
- Vekil: port 47800, m3u8 → vekil URL çevrimi, oynatma akıyor (`state=PLAYING`).
- Kalite yolu (Faz 3): RNV 6.19.3 `selectedVideoTrack`'ı oynatma sırasında da uyguluyor; patch gerekmedi. Cihazda kalite menüsünden geçiş (360/720/1080) denenmedi.

## Doğrulanmayanlar / açık kalanlar

- **Canlı yayın ve MP4 yolları:** cihazdaki uygulamada Canlı TV bölümü bulunamadı (sol menü: Ana Sayfa/home/search/library/downloads/settings/Profil; ana sayfa bölümleri film/dizi listeleri). Vekil kapısının canlıyı dışladığı kod ve birim testle (`isLive → false`) doğrulandı; sahada ölçülmedi.
- **Telefon sınıfı davranışı:** bağlı telefon yok; `tv`/`phone` varsayılanları (performans modu kapalı, görsel kalite `high`) kod/test ile doğrulandı, cihazda ölçülmedi.
- **Açılış → ana sayfa ilk kart süresi** (T2.2 kabulü): `performance.now()` logu eklenmedi, ölçülmedi.
- **`VideoPlayer` render sayısı** (T1.2 kabulü): React DevTools ölçümü yapılmadı; ilerleme artık store'a yazılıyor, `VideoPlayer` state'i tetiklenmiyor (kod + `playerClock` testleri).
- **TV'de 20 odak hareketinde commit sayısı** (T5.3 kabulü): ölçülmedi; `extraData`/`isFocused` kaldırıldı, davranış değişmediği UI dump'ı ile görsel olarak teyit edilmedi (odak halkası selektörden geliyor).
- **Oynatma sırasında `AsyncStorage.setItem` sayısı** (T1.3 kabulü): sayaçla ölçülmedi. Not: 30 sn'lik periyodik flush ile 10 dakikada ~20 yazım + pause/çıkış/arka plan flush'ları olur; planın "≤ 3 yazım" hedefi 30 sn periyoduyla sayısal olarak tutmuyor (plan metni hem "30 sn seyrek noktalarda yaz" hem "≤3" diyor). `notifyStorageChange` ise yalnız flush başına bir kez yayılıyor (önce: 5 sn'de bir tam liste yazımı + bildirim).
- **`plugins` alanı:** `28 Yıl Sonra...` için metrikte `plugin: "DiziMom"` görünüyor (URL HDFilmCehennemi aynası); ölçüm geçerli, etiket teyide muhtaç.
- **Test cihazının sınıfı:** `lowRam=false`, `memoryClass=256` olduğu hâlde `cores=4` kuralı yüzünden `tvstick` sınıflanıyor (plan eşiği). Bu yüzden tvstick profilleri (düşük tampon, `low` görsel başlangıcı, performans modu) bu kutuda etkin; eşik sahada gözden geçirilmeli.

## Komut doğrulaması

| Komut | Sonuç |
|---|---|
| `npm test` | 100 test / 100 geçti (16 dosya) |
| `npm run test:android` | `:StreamPulseStreamDownloader` 52 + `:StreamPulseDeviceTier` 8 + `:StreamPulseStreamProxy` 29 test, 0 hata |
| `npm run lint` | Dokunulan dosyalarda yeni hata/uyarı yok; repoda önceden var olan 31 hata / 24 uyarı başka dosyalarda (dokunulmadı) |
| `bun run build:release:tv` | Başarılı: arm64-v8a 66.0 MB, armeabi-v7a 42.5 MB, universal 145.5 MB |
