import TVPressable from "@/components/common/TVPressable";
import { FontFamily, Palette } from "@/constants/theme";
import { resolvePluginName } from "@/utils/storage";
import { formatRemainingTime } from "@/utils/formatters";
import { cardImageUri, POSTER_QUALITY_FACTOR } from "@/utils/imageQuality";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import Image from "@/components/common/SmartImage";
import { LinearGradient } from "expo-linear-gradient";
import {
	CARD_POSTER_RADIUS,
	CARD_POSTER_RATIO,
	CARD_SUBTITLE_HEIGHT,
	CARD_SUBTITLE_MARGIN_TOP,
	CARD_TITLE_LINE_HEIGHT,
	CARD_TITLE_MARGIN_TOP,
	ROW_CARD_WIDTH,
} from "@/components/content/CategoryCard";
import { PixelRatio, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";

/**
 * "İzlemeye Devam Et" kartı — referans tasarımdaki ilerleme kartı
 * (w-36, 2:3 poster, ortada oynat dairesi, altta ilerleme çubuğu, sağ üstte
 * kalan süre etiketi, altta başlık + yüzde). Sabit genişlik dışa açılır:
 * satır (`ContinueWatchingSection`) yatay kaydırma adımını buradan türetir.
 */
export const CONTINUE_CARD_WIDTH = ROW_CARD_WIDTH;
/** Odaksız görsel kenarlığı — `CategoryCard` ile aynı. */
const POSTER_BORDER_IDLE = "rgba(70, 69, 84, 0.6)";
/** İlerleme çubuğu dolgusu ve yüzde (referans tasarımın vurgu tonu). */
const PROGRESS_COLOR = "#6366F1";

export default function ContinueWatchingCard({
	item,
	onPress,
	onLongPress,
	/** Telefon/tablet: köşedeki × doğrudan kaldırır (TV'de menüden). */
	onRemove,
	/** Odak geri bildirimi — satırı ekranın ortasına taşımak için (sorun 5). */
	onFocus,
}) {
	if (!item) return null;

	const progressPercent = Math.min(
		100,
		Math.max(
			0,
			Math.round(
				(item.progress !== undefined
					? item.progress
					: item.duration > 0
						? item.currentTime / item.duration
						: 0) * 100,
			),
		),
	);

	const rawPosterUri =
		item.poster ||
		item.poster_url ||
		item.backdrop ||
		item.backdrop_url ||
		item.image ||
		item.thumbnail ||
		"https://images.unsplash.com/photo-1534447677768-be436bb09401?w=800&auto=format&fit=crop&q=60";
	// Kart görselini ekranda kaplayacağı piksel genişliğine indir.
	const posterUri = cardImageUri(
		rawPosterUri,
		CONTINUE_CARD_WIDTH * PixelRatio.get() * POSTER_QUALITY_FACTOR,
	);

	const isEpisode =
		item.type === "episode" || Boolean(item.season || item.episode);

	/**
	 * Başlık satırı: dizi adı. Alt satır: "S2 B5" (bölüm kısa kodu; kalan
	 * süre artık posterin sağ üstündeki etikette). Bölüm adı burada
	 * gösterilmez (yalnızca detay sayfasında).
	 */
	const seriesTitle = item.seriesTitle || item.title || "İçerik";
	const episodeLabel =
		isEpisode && item.season && item.episode
			? `S${item.season} B${item.episode}`
			: "";

	const remainingMin =
		item.duration > 0
			? Math.max(
					0,
					Math.round((item.duration - (item.currentTime || 0)) / 60),
				)
			: 0;
	const remainingLabel = formatRemainingTime(remainingMin);

	const pluginName = resolvePluginName(item);

	return (
		<TVPressable
			style={styles.card}
			focusedStyle={styles.cardFocused}
			onPress={() => onPress?.(item)}
			onLongPress={() => onLongPress?.(item)}
			onFocus={onFocus}>
			{({ focused }) => (
				<View>
					<View
						style={[
							styles.thumbnailWrapper,
							focused && styles.thumbnailWrapperFocused,
						]}>
						<Image
							source={{ uri: posterUri }}
							style={styles.thumbnail}
							contentFit="cover"
							recyclingKey={posterUri}
							transition={0}
							cachePolicy="memory-disk"
						/>

						<View style={styles.overlay} />

						<View style={styles.playButtonCircle}>
							<Ionicons
								name="play"
								size={24}
								color={Palette.primary}
								style={{ marginLeft: 3 }}
							/>
						</View>

						<LinearGradient
							colors={["transparent", "rgba(19,19,21,0.9)"]}
							style={styles.bottomFade}
							pointerEvents="none"
						/>

						{/* Eklenti adı posterin sol üstünde.
						    Tam görünsün: sığmazsa punto küçülür, "..." olmaz. */}
						{pluginName ? (
							<View style={styles.pluginBadge}>
								<Text
									style={styles.pluginBadgeText}
									numberOfLines={1}
									adjustsFontSizeToFit
									minimumFontScale={0.7}>
									{pluginName}
								</Text>
							</View>
						) : null}

						{/* Telefon/tablet: doğrudan kaldırma. TV'de × odak
						    çalıp görünmez kaldığı için menüden kaldırılır. */}
						{onRemove && !Platform.isTV && (
							<TouchableOpacity
								style={styles.removeButton}
								accessibilityLabel="Kaldır"
								onPress={(e) => {
									e.stopPropagation();
									onRemove(item);
								}}
								hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
								activeOpacity={0.7}>
								<Ionicons
									name="close"
									size={12}
									color={Palette.onSurface}
								/>
							</TouchableOpacity>
						)}

						{/* Yüzde + kalan süre yan yana, ilerleme çubuğunun üstünde. */}
						<View style={styles.remainingPill}>
							<Text style={styles.progressText} numberOfLines={1}>
								%{progressPercent}
							</Text>
							{remainingLabel ? (
								<Text
									style={styles.remainingText}
									numberOfLines={1}>
									{remainingLabel}
								</Text>
							) : null}
						</View>

						<View style={styles.progressTrack}>
							<View
								style={[
									styles.progressFill,
									{ width: `${progressPercent}%` },
								]}
							/>
						</View>
					</View>

					{/* Sığmayan başlıkta punto küçülür, "..." olmaz. */}
					<Text
						style={[styles.title, focused && styles.titleFocused]}
						numberOfLines={1}
						adjustsFontSizeToFit
						minimumFontScale={0.7}>
						{seriesTitle}
					</Text>
					{episodeLabel ? (
						<Text style={styles.subtitle} numberOfLines={1}>
							{episodeLabel}
						</Text>
					) : null}
				</View>
			)}
		</TVPressable>
	);
}

const styles = StyleSheet.create({
	card: {
		width: CONTINUE_CARD_WIDTH,
	},
	cardFocused: {
		// Ölçek, satırdaki boşluk sayesinde komşunun altına girmiyor.
		transform: [{ scale: 1.06 }],
	},
	thumbnailWrapper: {
		width: "100%",
		// Kategori kartıyla aynı görsel oranı ve odak halkası.
		aspectRatio: CARD_POSTER_RATIO,
		borderRadius: CARD_POSTER_RADIUS,
		overflow: "hidden",
		position: "relative",
		backgroundColor: Palette.surfaceHighest,
		borderWidth: 3,
		borderColor: POSTER_BORDER_IDLE,
	},
	thumbnailWrapperFocused: {
		// TV performans: odak anında elevation/shadow değiştirilmez.
		borderColor: Palette.primary,
	},
	thumbnail: {
		width: "100%",
		height: "100%",
	},
	overlay: {
		...StyleSheet.absoluteFill,
		backgroundColor: "rgba(14, 14, 16, 0.3)",
	},
	playButtonCircle: {
		position: "absolute",
		top: "50%",
		left: "50%",
		transform: [{ translateX: -20 }, { translateY: -20 }],
		width: 40,
		height: 40,
		borderRadius: 20,
		backgroundColor: "rgba(19, 19, 21, 0.9)",
		justifyContent: "center",
		alignItems: "center",
	},
	bottomFade: {
		position: "absolute",
		left: 0,
		right: 0,
		bottom: 0,
		height: "34%",
	},
	remainingPill: {
		position: "absolute",
		bottom: 22,
		right: 8,
		flexDirection: "row",
		alignItems: "center",
		gap: 4,
		paddingHorizontal: 8,
		paddingVertical: 2,
		borderRadius: 999,
		backgroundColor: "rgba(0, 0, 0, 0.75)",
		borderWidth: 1,
		borderColor: "rgba(255, 255, 255, 0.15)",
	},
	progressText: {
		color: PROGRESS_COLOR,
		fontFamily: FontFamily.semiBold,
		fontSize: 10,
		lineHeight: 13,
	},
	remainingText: {
		color: Palette.onSurface,
		fontFamily: FontFamily.semiBold,
		fontSize: 10,
		lineHeight: 13,
		letterSpacing: 0.2,
	},
	removeButton: {
		position: "absolute",
		top: 6,
		right: 6,
		width: 20,
		height: 20,
		borderRadius: 10,
		backgroundColor: "rgba(19, 19, 21, 0.85)",
		justifyContent: "center",
		alignItems: "center",
	},
	pluginBadge: {
		position: "absolute",
		top: 8,
		left: 8,
		maxWidth: "70%",
		paddingHorizontal: 6,
		paddingVertical: 2,
		borderRadius: 4,
		backgroundColor: "rgba(53, 52, 55, 0.9)",
	},
	pluginBadgeText: {
		color: Palette.secondary,
		fontFamily: FontFamily.semiBold,
		fontSize: 10,
		lineHeight: 13,
		letterSpacing: 0.3,
		textTransform: "uppercase",
	},
	progressTrack: {
		position: "absolute",
		bottom: 10,
		left: 8,
		right: 8,
		height: 6,
		borderRadius: 3,
		backgroundColor: "rgba(255, 255, 255, 0.25)",
		overflow: "hidden",
	},
	progressFill: {
		height: "100%",
		borderRadius: 3,
		backgroundColor: PROGRESS_COLOR,
	},
	title: {
		color: Palette.onSurface,
		fontFamily: FontFamily.semiBold,
		fontSize: 14,
		lineHeight: CARD_TITLE_LINE_HEIGHT,
		letterSpacing: -0.1,
		marginTop: CARD_TITLE_MARGIN_TOP,
	},
	titleFocused: {
		color: Palette.primary,
	},
	subtitle: {
		color: Palette.onSurfaceVariant,
		fontFamily: FontFamily.regular,
		fontSize: 12,
		lineHeight: CARD_SUBTITLE_HEIGHT,
		marginTop: CARD_SUBTITLE_MARGIN_TOP,
	},
});
