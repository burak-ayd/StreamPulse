import { FontFamily, Palette } from "@/constants/theme";
import TVPressable from "@/components/common/TVPressable";
import Image from "@/components/common/SmartImage";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useEffect, useState } from "react";
import {
	Platform,
	StyleSheet,
	Text,
	View,
	useWindowDimensions,
} from "react-native";

/**
 * Peek menüsünün görünümü — telefon, tablet ve TV için TEK liste.
 *
 * Satır düzeni tek satırlık bilgi taşır: solda ikon + başlık, sağda değer
 * rozeti (`value`). "Durum: İzleniyor" gibi bilgiler başlığın ALTINA değil,
 * aynı satırın sağına yazılır.
 *
 * Uzun menüler (oynatıcı altyazı/parça seçimi, içerik eylemleri) YAN YANA
 * KOLONLARA bölünür: `{ type: "columns", groups: [{ title, items }] }`.
 * Böylece menü ekran yüksekliğini aşmaz; altyazı seçenekleri solda,
 * gecikme ayarı sağda durur.
 *
 * @param {object} props
 * @param {Array<object>} props.items
 * @param {(item: object) => void} props.onItemPress
 * @param {boolean} [props.autoFocusFirst]  TV panelinde ilk satıra odak ver
 * @param {number} [props.width]
 */
export default function AppMenuList({
	items = [],
	onItemPress,
	autoFocusFirst = false,
	width,
}) {
	const { width: windowWidth } = useWindowDimensions();
	// Menü telefon genişliğine göre ölçeklenir (Netflix tarzı geniş menü):
	// iki kolon rahat sığsın diye ekranın %90'ı, tablette 520dp tavan.
	const resolvedWidth = width ?? Math.min(windowWidth * 0.9, 520);

	/*
	 * TV odak: `hasTVPreferredFocus` YALNIZCA view pencereye eklendikten
	 * sonra `true`'ya geçerse `requestFocus()` çağırır. Statik `autoFocus`
	 * Modal açılırken uygulanıp kayboluyordu; bu yüzden ilk satır kısa bir
	 * gecikmeyle "arm" edilir (RN TV'de programatik focus komutu kapalı).
	 */
	const [focusArmed, setFocusArmed] = useState(false);
	useEffect(() => {
		if (!autoFocusFirst || !Platform.isTV) return;
		const timer = setTimeout(() => setFocusArmed(true), 150);
		return () => clearTimeout(timer);
	}, [autoFocusFirst]);
	const renderRow = (item, index, { compact = false, autoFocus = false } = {}) => {
		if (item.type === "header") {
			return (
				<View key={item.key || item.title} style={styles.header}>
					{item.posterUri ? (
						<Image
							source={{ uri: item.posterUri }}
							style={styles.poster}
							contentFit="cover"
						/>
					) : null}
					<View style={styles.headerText}>
						<Text style={styles.headerTitle} numberOfLines={2}>
							{item.title}
						</Text>
						{Boolean(item.subtitle) && (
							<Text
								style={styles.headerSubtitle}
								numberOfLines={1}>
								{item.subtitle}
							</Text>
						)}
					</View>
				</View>
			);
		}
		if (item.type === "info") {
			return (
				<View
					key={item.key || item.title}
					style={[styles.infoRow, compact && styles.compactInfoRow]}>
					<Text style={styles.infoTitle}>{item.title}</Text>
					<Text
						style={[
							styles.infoValue,
							item.valueColor && { color: item.valueColor },
						]}
						numberOfLines={1}>
						{item.value}
					</Text>
				</View>
			);
		}
		if (item.type === "label") {
			return (
				<Text key={item.key || item.title} style={styles.sectionLabel}>
					{item.title}
				</Text>
			);
		}

		return (
			<TVPressable
				key={item.key || item.title}
				style={[
					styles.row,
					compact && styles.rowCompact,
					item.selected && styles.rowSelected,
					item.destructive && styles.rowDestructive,
				]}
				focusedStyle={
					item.destructive
						? styles.rowFocusedDestructive
						: styles.rowFocused
				}
				autoFocus={autoFocus}
				disabled={item.disabled}
				onPress={() => onItemPress?.(item)}
				activeOpacity={0.75}>
				{item.icon ? (
					<Ionicons
						name={item.icon}
						size={compact ? 16 : 18}
						color={
							item.iconColor ||
							(item.destructive
								? Palette.error
								: Palette.onSurfaceVariant)
						}
						style={styles.rowIcon}
					/>
				) : null}

				<View style={styles.textCol}>
					<Text
						style={[
							styles.title,
							compact && styles.titleCompact,
							item.selected && styles.titleSelected,
							item.destructive && styles.titleDestructive,
							item.disabled && styles.titleDisabled,
						]}
						numberOfLines={1}>
						{item.title}
					</Text>
					{!compact && Boolean(item.description) && (
						<Text style={styles.description} numberOfLines={1}>
							{item.description}
						</Text>
					)}
				</View>

				{Boolean(item.value) && (
					<View
						style={[
							styles.valueBadge,
							compact && styles.valueBadgeCompact,
							item.valueColor && {
								borderColor: `${item.valueColor}66`,
								backgroundColor: `${item.valueColor}1f`,
							},
						]}>
						<Text
							style={[
								styles.valueText,
								compact && styles.valueTextCompact,
								item.valueColor && { color: item.valueColor },
							]}
							numberOfLines={1}>
							{item.value}
						</Text>
					</View>
				)}

				{item.selected ? (
					<Ionicons
						name="checkmark"
						size={compact ? 14 : 17}
						color={Palette.primary}
					/>
				) : null}
			</TVPressable>
		);
	};

	return (
		<View style={[styles.menu, { width: resolvedWidth, maxWidth: "100%" }]}>
			{items.map((item, index) => {
				if (item.type === "columns") {
					return (
						<View
							key={item.key || "columns"}
							style={styles.columns}>
							{item.groups.map((group, groupIndex) => (
								<View
									key={group.key || group.title}
									style={styles.column}>
									{Boolean(group.title) && (
										<Text style={styles.columnLabel}>
											{group.title}
										</Text>
									)}
									<View
										style={styles.columnScrollContent}>
										{group.items.map((sub, subIndex) =>
											renderRow(sub, subIndex, {
												compact: true,
												autoFocus:
													autoFocusFirst &&
													focusArmed &&
													groupIndex === 0 &&
													subIndex === 0,
											}),
										)}
									</View>
								</View>
							))}
						</View>
					);
				}
				return renderRow(item, index, {
					autoFocus: autoFocusFirst && focusArmed && index === 0,
				});
			})}
		</View>
	);
}

const styles = StyleSheet.create({
	menu: {
		backgroundColor: Palette.surfaceLow,
		borderRadius: 16,
		borderWidth: 1,
		borderColor: "rgba(229, 225, 228, 0.10)",
		padding: 6,
		overflow: "hidden",
	},
	columns: {
		flexDirection: "row",
		alignItems: "flex-start",
		gap: 6,
	},
	column: {
		flex: 1,
		minWidth: 0,
	},
	columnScrollContent: {
		paddingBottom: 2,
	},
	columnLabel: {
		fontSize: 9.5,
		fontFamily: FontFamily.bold,
		letterSpacing: 0.5,
		color: Palette.onSurfaceVariant,
		paddingHorizontal: 8,
		paddingTop: 6,
		paddingBottom: 4,
	},
	header: {
		flexDirection: "row",
		alignItems: "center",
		gap: 10,
		paddingHorizontal: 10,
		paddingTop: 6,
		paddingBottom: 10,
		marginBottom: 4,
		borderBottomWidth: 1,
		borderBottomColor: "rgba(229, 225, 228, 0.08)",
	},
	poster: {
		width: 34,
		height: 50,
		borderRadius: 6,
		backgroundColor: Palette.surfaceHigh,
	},
	headerText: {
		flex: 1,
		minWidth: 0,
	},
	headerTitle: {
		fontSize: 14,
		fontFamily: FontFamily.bold,
		color: Palette.onSurface,
	},
	headerSubtitle: {
		fontSize: 11,
		fontFamily: FontFamily.medium,
		color: Palette.onSurfaceVariant,
		marginTop: 2,
	},
	infoRow: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		gap: 8,
		paddingHorizontal: 10,
		paddingVertical: 8,
		borderRadius: 10,
		backgroundColor: "rgba(255, 255, 255, 0.04)",
	},
	compactInfoRow: {
		paddingHorizontal: 8,
		paddingVertical: 6,
	},
	infoTitle: {
		fontSize: 12,
		fontFamily: FontFamily.medium,
		color: Palette.onSurfaceVariant,
	},
	infoValue: {
		fontSize: 12,
		fontFamily: FontFamily.bold,
		color: Palette.onSurface,
		flexShrink: 1,
		textAlign: "right",
	},
	sectionLabel: {
		fontSize: 10,
		fontFamily: FontFamily.bold,
		letterSpacing: 0.6,
		color: Palette.onSurfaceVariant,
		paddingHorizontal: 10,
		paddingTop: 10,
		paddingBottom: 4,
	},
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: 10,
		paddingVertical: 9,
		paddingHorizontal: 10,
		borderRadius: 11,
		borderWidth: 2,
		borderColor: "transparent",
	},
	rowCompact: {
		gap: 8,
		paddingVertical: 7,
		paddingHorizontal: 9,
		borderRadius: 10,
	},
	rowSelected: {
		backgroundColor: "rgba(192, 193, 255, 0.10)",
	},
	rowDestructive: {
		backgroundColor: "rgba(255, 180, 171, 0.08)",
	},
	rowFocused: {
		borderColor: Palette.primary,
		backgroundColor: "rgba(192, 193, 255, 0.14)",
	},
	rowFocusedDestructive: {
		borderColor: Palette.error,
		backgroundColor: "rgba(255, 180, 171, 0.16)",
	},
	rowIcon: {
		marginTop: 1,
	},
	iconBox: {
		width: 30,
		height: 30,
		borderRadius: 9,
		alignItems: "center",
		justifyContent: "center",
	},
	iconBoxCompact: {
		width: 26,
		height: 26,
		borderRadius: 8,
	},
	textCol: {
		flex: 1,
		minWidth: 0,
	},
	title: {
		fontSize: 13.5,
		fontFamily: FontFamily.semiBold,
		color: Palette.onSurface,
		flexShrink: 1,
	},
	titleCompact: {
		fontSize: 12.5,
	},
	titleSelected: {
		color: Palette.primary,
	},
	titleDestructive: {
		color: Palette.error,
	},
	titleDisabled: {
		color: Palette.outline,
	},
	description: {
		fontSize: 10.5,
		fontFamily: FontFamily.regular,
		color: Palette.onSurfaceVariant,
		marginTop: 1,
	},
	valueBadge: {
		paddingHorizontal: 7,
		paddingVertical: 2,
		borderRadius: 6,
		borderWidth: 1,
		borderColor: "rgba(192, 193, 255, 0.35)",
		backgroundColor: "rgba(192, 193, 255, 0.12)",
		maxWidth: 132,
	},
	valueText: {
		fontSize: 10.5,
		fontFamily: FontFamily.bold,
		color: Palette.primary,
	},
	valueBadgeCompact: {
		paddingHorizontal: 5,
		paddingVertical: 1,
		maxWidth: 64,
	},
	valueTextCompact: {
		fontSize: 9.5,
	},
});