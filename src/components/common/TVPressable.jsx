import React, { forwardRef, useEffect, useRef, useState } from "react";
import {
	DeviceEventEmitter,
	Platform,
	Pressable,
	StyleSheet,
	findNodeHandle,
} from "react-native";

import { Palette } from "@/constants/theme";
import { noteFocusMove } from "@/utils/focusHurry";

/**
 * Android TV'de DPAD_CENTER (OK) tuşu, dokunmatik dokunmanın tersine
 * Pressability'nin uzun basma zamanlayıcısını hiç başlatmaz — Pressability
 * `onLongPress` touch sinyallerine bağlı. Bu projedeki RN TV build'inde
 * `enableKeyEvents()` varsayilan olarak false: View'ın `onKeyDown`/`onKeyUp`
 * JS prop'ları ATEŞLENMEZ. Kumandadan gelen tek güvenilir kanal
 * `DeviceEventEmitter` üzerindeki `onHWKeyEvent` device olayıdır
 * (DPAD_CENTER → eventType "select", eventKeyAction 0 = basıldığında,
 * 1 = bırakıldığında). Bu yüzden OK uzun basması TV'de bu kanal üzerinden
 * elle ölçülür. (Mevcut `hooks/useTVRemote.js` aynı mekanizmayı kullanıyor.)
 */

/** Basılı tutmanın uzun basma sayılması için süre (ms). */
const LONG_PRESS_DELAY_MS = 500;
/** Uzun basma açıldıktan sonra gelen click'i yutma penceresi (ms). */
const SUPPRESS_WINDOW_MS = 900;
/** KeyUp geldiğinde pencerenin ek olarak uzatılma payı (ms). */
const SUPPRESS_AFTER_KEYUP_MS = 200;

/**
 * Tüm TVPressable örneklerinde ortak. Uzun basma açıldığında, o tuşu
 * bırakmanın ürettiği `onClick`'i mümkünse yutmak için.
 * (Modal anında odak taşıyabilir; paylaşılan mühür bu güvenliği getiriyor.)
 */
let suppressPressUntil = 0;

/**
 * Uzun basmanın ARDINDAN gelen ilk OK basışını tümden yutmak için
 * tek-seferlik bayrak.
 *
 * ⚠️ Neden gerekli: bölüm kartında OK'a uzun basınca bağlam menüsü
 * açılıyor, ama kumandanın tuş-bırakışı menünün o anda odaklanan İLK
 * satırına "basıldı" olarak düşüyordu — kullanıcı yalnızca menüyü açmak
 * isterken "Bölümü İndir" kendiliğinden başlıyordu ("Video Kaynakları
 * Taranıyor" penceresi). Zaman penceresi (`suppressPressUntil`) bunu
 * tutmuyor çünkü bırakış, pencere dolduktan sonra gelebiliyor.
 */
let suppressNextPressOnce = false;

/**
 * Bir TVPressable'ın dışında (örneğin düz `Pressable` backdrop) kalan
 * onPress'lerin de, uzun basış sonrası gelen tuşu-bırakış click'ini yutması
 * için ortak kontrol kapısı.
 */
export function isTVPressSuppressed() {
	return (
		Platform.isTV &&
		(suppressNextPressOnce || Date.now() < suppressPressUntil)
	);
}

/**
 * TVPressable
 * Hem dokunmatik mobil cihazlarda hem de Android TV'de kumanda (D-Pad) ile
 * uyumlu çalışan evrensel buton bileşeni.
 *
 * ⚠️ YALNIZCA `default` olarak dışa açılır.
 *
 * Bu bileşen `export const TVPressable` VE `export default TVPressable`
 * olarak İKİ KEZ dışa açıldığı için `import/no-named-as-default` kuralı,
 * dosyayı default olarak import eden 38 dosyanın HEPSİNDE aynı uyarıyı
 * üretiyordu. Projede tek bir import biçimi kullanıldığı için isimli
 * export kaldırıldı: `import TVPressable from "..."` artık uyarısız.
 * (Dışa açılan tek isimli export `isTVPressSuppressed`, o korunuyor.)
 */
const TVPressable = forwardRef(function TVPressable(
	{
		style,
		/**
		 * Odak stili.
		 *
		 * ⚠️ `null` = "odak stilini TAMAMEN kapat" (varsayılan kırmızı
		 * çerçeve uygulanmaz). `undefined` = "varsayılanı kullan".
		 *
		 * Neden gerekli: sol navigasyon rayı gibi bileşenlerde odak
		 * hedefi, görsel ikonun kendisi değil onu saran **dikey banttır**
		 * (bkz. `BottomNavigation` — sorun 3). Odak halkası bantın
		 * tamamını kaplarsa ekranın belirli bir bandı kırmızıya boyanır;
		 * bu yüzden bu bileşenler `focusedStyle={null}` verip halkayı
		 * kendi çocuklarına taşır.
		 */
		focusedStyle,
		pressedStyle,
		children,
		autoFocus = false,
		disabled = false,
		onFocus,
		onBlur,
		onPress,
		onLongPress,
		nextFocusUp,
		nextFocusDown,
		nextFocusLeft,
		nextFocusRight,
		/**
		 * AŞAĞI yönünde odak kaçışını engeller: `nextFocusDown` düğmenin
		 * KENDİ view kimliğine bağlanır.
		 *
		 * ⚠️ Neden gerekli (kullanıcı: "en aşağı indikten sonra odak
		 * kayboluyor, geri geldiğinde ana sayfanın başına atıyor"): İçeriğin
		 * EN SONUNDA aşağı yönde odaklanacak bir öğe yoktur; Android'in
		 * odak arayıcısı aday bulamayınca odak düşer ve sonraki tuş
		 * basışında ilk odaklanabilir öğe (satır 0) odaklanır — liste başa
		 * sarar. Kendine işaret eden `nextFocusDown` aşağı basışı yutar.
		 */
		trapFocusDown = false,
		/**
		 * `false` → dokunuş bırakılana kadar başka bir görünüm bu
		 * düğmenin responder'ını ALAMAZ.
		 *
		 * ⚠️ Neden gerekli (kullanıcı: "tablette player tuşlarına
		 * basılmıyor, basıldığında tepki veriyor ama menüler açılmıyor").
		 *
		 * Oynatıcıda tüm ekranı kaplayan bir `PanResponder` yüzeyi var ve
		 * `onMoveShouldSetPanResponder` koşulsuz `true` dönüyor. React
		 * Native'de MOVE olaylarında tüm hiyerarşi yeniden görüşür: bir
		 * düğmeye dokununca düğme responder olur, ama parmak birkaç piksel
		 * oynayınca üstteki `PanResponder` da hak iddia eder ve RN
		 * düğmeye `onResponderTerminationRequest` sorar. `Pressable`
		 * buna varsayılan `true` (izin ver) der, düğme responder'ı
		 * KAYBEDER ve `onPress` iptal edilir.
		 *
		 * Dış görünüm: düğmeye basılıyor (pressed stili çalışıyor) ama
		 * bırakınca hiçbir şey olmuyor. Çift dokunma ise video yüzeyinde
		 * başladığı için hiçbir çocuk responder'ı olmadığından çalışıyor —
		 * bu yüzden "sadece çift dokunma kontrolleri çalışıyor".
		 *
		 * ⚠️ Varsayılan `undefined` bırakıldı (React Native'ın kendi
		 * davranışı): `ScrollView` içindeki düğmelerde `false`, listeden
		 * kaydırmayı engellerdi. Yalnızca üstte `PanResponder` bulunan
		 * katmanlarda (oynatıcı) açıkça `false` verilir.
		 */
		cancelable,
		...props
	},
	ref,
) {
	const [isFocused, setIsFocused] = useState(false);
	const isTV = Platform.isTV;

	/*
	 * `trapFocusDown`: kendi native view kimliğimiz. Mount'tan sonra bir kez
	 * çözülür; `findNodeHandle` bu RN sürümünde hâlâ çalışıyor (bkz.
	 * `context/TVFocusContext`).
	 */
	const selfRef = useRef(null);
	const [selfTag, setSelfTag] = useState(null);

	useEffect(() => {
		if (!trapFocusDown) return;
		const tag = findNodeHandle(selfRef.current);
		if (tag != null) setSelfTag(tag);
	}, [trapFocusDown]);

	const longPressTimerRef = useRef(null);
	const keyHeldRef = useRef(false);
	const longPressFiredRef = useRef(false);
	const isFocusedRef = useRef(false);
	const onLongPressRef = useRef(onLongPress);
	onLongPressRef.current = onLongPress;

	const clearLongPressTimer = () => {
		if (longPressTimerRef.current != null) {
			clearTimeout(longPressTimerRef.current);
			longPressTimerRef.current = null;
		}
	};

	// OK tuşu basma/bırakma olaylarını "select" (eventKeyAction 0/1) olarak
	// dinler. enableKeyEvents() false olduğu için View onKeyDown/onKeyUp yerine
	// bu device olayı kanalı kullanılır.
	useEffect(() => {
		if (!isTV) return;
		const subscription = DeviceEventEmitter.addListener(
			"onHWKeyEvent",
			(evt) => {
				if (!evt || evt.eventType !== "select") return;

				if (evt.eventKeyAction === 0) {
					// Yalnızca odaktaki buton cevap versin; basılı tutmada
					// gelen auto-repeat ACTION_DOWN'larını yoksay.
					if (!isFocusedRef.current || keyHeldRef.current) return;
					keyHeldRef.current = true;
					longPressFiredRef.current = false;
					clearLongPressTimer();
					longPressTimerRef.current = setTimeout(() => {
						longPressTimerRef.current = null;
						longPressFiredRef.current = true;
						suppressPressUntil = Date.now() + SUPPRESS_WINDOW_MS;
						suppressNextPressOnce = true;
						onLongPressRef.current?.(evt);
					}, LONG_PRESS_DELAY_MS);
				} else if (evt.eventKeyAction === 1) {
					keyHeldRef.current = false;
					clearLongPressTimer();
					if (longPressFiredRef.current) {
						longPressFiredRef.current = false;
						suppressPressUntil = Math.max(
							suppressPressUntil,
							Date.now() + SUPPRESS_AFTER_KEYUP_MS,
						);
						// Bırakıştan kısa süre sonra hiç basış gelmezse
						// bayrağı temizle; yoksa sıradaki ilk OK basışını
						// haksız yere yutar.
						setTimeout(() => {
							suppressNextPressOnce = false;
						}, SUPPRESS_WINDOW_MS);
					}
				}
			},
		);
		return () => subscription.remove();
	}, [isTV]);

	const handlePress = (e) => {
		// Uzun basmanın hemen ardından gelen tuş-bırakışı, menü açılırken
		// menünün ilk satırına düşebiliyor (bkz. `suppressNextPressOnce`).
		if (suppressNextPressOnce) {
			suppressNextPressOnce = false;
			return;
		}
		if (Date.now() < suppressPressUntil) {
			return;
		}
		onPress?.(e);
	};

	return (
		<Pressable
			ref={(node) => {
				selfRef.current = node;
				if (typeof ref === "function") ref(node);
				else if (ref) ref.current = node;
			}}
			focusable={!disabled}
			hasTVPreferredFocus={isTV && autoFocus}
			disabled={disabled}
			nextFocusUp={nextFocusUp}
			nextFocusDown={trapFocusDown ? (selfTag ?? undefined) : nextFocusDown}
			nextFocusLeft={nextFocusLeft}
			nextFocusRight={nextFocusRight}
			onFocus={(e) => {
				isFocusedRef.current = true;
				setIsFocused(true);
				// Kumanda basılıyken odak hızla akar; tüketiciler (görsel,
				// listeyi ortalama, arka plan işleri) buna göre kısılır.
				if (isTV) noteFocusMove();
				onFocus?.(e);
			}}
			onBlur={(e) => {
				isFocusedRef.current = false;
				keyHeldRef.current = false;
				clearLongPressTimer();
				setIsFocused(false);
				onBlur?.(e);
			}}
			onPress={handlePress}
			onLongPress={onLongPress}
			cancelable={cancelable}
			style={({ pressed }) => {
				const resolvedStyle =
					typeof style === "function"
						? style({ pressed, focused: isFocused })
						: style;

				return [
					resolvedStyle,
					isTV &&
						isFocused &&
						// `null` → odak stili tamamen kapalı (aşağıya bak).
						// `undefined` → React'in defaultFocused'ı.
						// nesne     → çağıranın stili.
						(focusedStyle === null
							? null
							: focusedStyle || styles.defaultFocused),
					pressed && (pressedStyle || styles.defaultPressed),
				];
			}}
			{...props}>
			{({ pressed }) =>
				typeof children === "function"
					? children({ focused: isFocused, pressed })
					: children
			}
		</Pressable>
	);
});

export default TVPressable;

const styles = StyleSheet.create({
	// ⚠️ Odak gösterge ONLY halka: ölçek büyütme TV'de kaldırıldı.
	// (Kullanıcı talebi: odaklanan kart/çip taşarak komşularla üst üste
	// biner — varsayılan odakta artık hiç büyütme yok; arayan bileşen
	// kendi `focusedStyle` verirse kendi ölçeği uygulanır.)
	defaultFocused: {
		borderColor: Palette.primary,
		borderWidth: 3,
	},
	defaultPressed: {
		opacity: 0.85,
		transform: [{ scale: 0.98 }],
	},
});
