import { Image } from "expo-image";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useFocusHurry } from "@/utils/focusHurry";
import {
	cardImageUri,
	reportImageLoad,
	smartImageUri,
} from "@/utils/imageQuality";

/**
 * ── SmartImage ────────────────────────────────────────────────
 *
 * `expo-image`'ın sarmalayıcısı. İki iş yapar:
 *
 *  1. **URL'i kaliteye göre yeniden yazar.** TMDB boyut kodu URL'e
 *     gömülü olduğu için düşük çözünürlük isteği YALNIZCA adresi
 *     değiştirerek mümkündür.
 *  2. **Gerçek yükleme süresini ölçer** ve `reportImageLoad` ile
 *     uyarlanabilir kalite motorunu besler.
 *
 * ⚠️ NEDEN AYRI BİLEŞEN:
 * `Image` 18 dosyada doğrudan kullanılıyordu. Her birine tek tek
 * `onLoad`/`onError` eklemek yerine tek bir sarmalayıcı yeterlidir:
 * bu bileşen `Image` ile aynı props'u kabul eder.
 *
 * ⚠️ `onLoadStart` ZAMANI:
 * `expo-image`'ın `onLoad` verisindeki alanlar zaman damgası DEĞİLDİR,
 * bu yüzden süre `Date.now()` farkıyla burada ölçülür. Süre isteğin
 * ATILDIĞI andan `onLoad`/`onError` çağrıldığı ana kadar geçen
 * süredir; ağ gecikmesini içerir, işlemci süresini içermez.
 *
 * React Compiler'ın saflık kuralı (`react-hooks/purity`) render'da
 * `Date.now()` çağrılmasını reddeder; ölçüm bu yüzden OLAY geri
 * çağrılarının içindedir, render'da değil.
 *
 * ⚠️ HURRY (kumanda basılı):
 * Odak hızla akarken (bkz. `focusHurry`) henüz tam boyu yüklenmemiş
 * görseller için tam çözünürlüklü istek BAŞLATILMAZ; küçük bir kopya
 * gösterilir (TMDB'de w185). Hurry bitince tam görsele geçilir; kaynak
 * her render'da güncel props'tan türetildiği için son istek kazanır
 * (`expo-image` kaynak değişince önceki isteği iptal eder).
 */

/** Bu kadar süre geçerse yükleme başarısız sayılır. */
const TIMEOUT_MS = 12000;
/** Hurry sırasındaki yer tutucu için hedef piksel genişliği (TMDB w185). */
const HURRY_PLACEHOLDER_PX = 185;

export default function SmartImage({
	source,
	onLoadStart,
	onLoad,
	onError,
	timeout = TIMEOUT_MS,
	...rest
}) {
	const hurried = useFocusHurry();
	const startedAtRef = useRef(0);
	const timerRef = useRef(null);
	/*
	 * Tam boyu yüklemesi BAŞLAMIŞ uri. Hurry başladığında ekranda zaten
	 * duran görseller küçük kopyaya düşmesin (titreme olurdu); yalnızca
	 * henüz tam yüklenmemiş kaynaklar yer tutucuya iner.
	 */
	const [fullStartedUri, setFullStartedUri] = useState(null);

	// `onError` tetikleyip zamanlayıcıyı temizleyen tek giriş noktası.
	const finish = useCallback(
		(event, ok) => {
			if (timerRef.current) {
				clearTimeout(timerRef.current);
				timerRef.current = null;
			}
			if (startedAtRef.current) {
				const ms = Date.now() - startedAtRef.current;
				startedAtRef.current = 0;
				reportImageLoad(ms, ok);
			}
			if (ok) onLoad?.(event);
			else onError?.(event);
		},
		[onLoad, onError],
	);

	const uri = typeof source === "object" ? source?.uri : undefined;
	/*
	 * Kalite düştüğünde `smartImageUri` FARKLI bir URL döner; `expo-image`
	 * `source` değişince yeni istek atar. Yani ağ yavaşladığında kendiliğinden
	 * küçük görsele, düzeldiğinde yüksek çözünürlüğe geçer — ek kod
	 * gerekmez. React bileşeni `key` ile yeniden kurulur; CDN cache'i
	 * aynı URL'de kalıcı olsa bile yeni istek atılır.
	 */
	const fullUri =
		uri && typeof source === "object" ? smartImageUri(uri) : uri;
	const placeholder =
		typeof source === "object" && Boolean(uri) && hurried && fullStartedUri !== fullUri;
	const displayUri = placeholder
		? cardImageUri(fullUri, HURRY_PLACEHOLDER_PX)
		: fullUri;

	const finalSource =
		typeof source === "object" && uri
			? { ...source, uri: displayUri }
			: source;

	const handleLoadStart = useCallback(
		(event) => {
			/*
			 * Yer tutucu yüklemesi kalite motoruna ölçüm VERMEZ: küçük
			 * görsel hızlı döner, EWMA'yı yanlışlıkla "ağ hızlı" diye
			 * yukarı çekerdi. Tam yüklemenin zaman aşımı da yok.
			 */
			if (placeholder) {
				startedAtRef.current = 0;
				if (timerRef.current) clearTimeout(timerRef.current);
				timerRef.current = null;
			} else {
				startedAtRef.current = Date.now();
				setFullStartedUri(fullUri);
				/*
				 * Zaman aşımı: `onLoad`/`onError` hiç gelmezse (bağlantı
				 * kopuk, sunucu cevap vermiyor) kalite motoru hiç ölçüm
				 * alamaz ve modu değiştiremez. Sessiz kalan bu durum
				 * "resimler hiç yüklenmiyor" şikâyetinin kaynağıdır.
				 */
				if (timerRef.current) clearTimeout(timerRef.current);
				timerRef.current = setTimeout(
					() => finish(undefined, false),
					timeout,
				);
			}
			onLoadStart?.(event);
		},
		[placeholder, fullUri, finish, onLoadStart, timeout],
	);

	// Bileşen unmount olurken zamanlayıcı kalmasın.
	useEffect(() => {
		return () => {
			if (timerRef.current) clearTimeout(timerRef.current);
		};
	}, []);

	// `onLoadStart` bazı önbellek isabetlerinde gelmeyebilir; başarılı yükleme
	// de "tam boy başladı" sayılsın ki hurry başlayınca görsel küçülmesin.
	const handleLoad = useCallback(
		(event) => {
			if (!placeholder) setFullStartedUri(fullUri);
			finish(event, true);
		},
		[placeholder, fullUri, finish],
	);
	const handleError = useCallback(
		(event) => finish(event, false),
		[finish],
	);

	return (
		<Image
			{...rest}
			key={typeof finalSource === "object" ? finalSource?.uri : undefined}
			source={finalSource}
			onLoadStart={handleLoadStart}
			onLoad={handleLoad}
			onError={handleError}
		/>
	);
}
