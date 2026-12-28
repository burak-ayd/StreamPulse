import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import TVPressable from "@components/common/TVPressable";
import { FontFamily, Palette } from "@/constants/theme";

/**
 * Standart hata ekranı — uygulamadaki TÜM hata durumları bunu kullanır.
 *
 * Sabit düzen: başlık → düzenlenmiş mesaj → teknik kod → [İptal] [Tekrar Dene].
 * Kod satırı bilinçli olarak gizlenmez: kullanıcı "hata oldu" değil, "hangi
 * hata" bilgisini de görür ve destek talebinde kopyalayabilir.
 */
export default function ErrorScreen({
	title = "Bir Hata Oluştu",
	message,
	code,
	onRetry,
	onCancel,
	retryLabel = "Tekrar Dene",
	cancelLabel = "İptal",
}) {
	return (
		<View style={styles.container}>
			<Ionicons name="alert-circle-outline" size={56} color={Palette.error} />

			<Text style={styles.title}>{title}</Text>

			{message ? <Text style={styles.message}>{message}</Text> : null}

			{code ? (
				<View style={styles.codeBox}>
					<Text style={styles.codeText} selectable>
						{code}
					</Text>
				</View>
			) : null}

			<View style={styles.buttonsRow}>
				{onRetry ? (
					<TVPressable
						autoFocus={!onCancel}
						onPress={onRetry}
						style={styles.retryButton}
						focusedStyle={styles.buttonFocused}>
						<Ionicons name="refresh" size={18} color={Palette.onPrimary} />
						<Text style={styles.retryText}>{retryLabel}</Text>
					</TVPressable>
				) : null}

				{onCancel ? (
					<TVPressable
						autoFocus={!onRetry}
						onPress={onCancel}
						style={styles.cancelButton}
						focusedStyle={styles.buttonFocused}>
						<Text style={styles.cancelText}>{cancelLabel}</Text>
					</TVPressable>
				) : null}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
		alignItems: "center",
		justifyContent: "center",
		paddingHorizontal: 32,
		paddingVertical: 48,
		backgroundColor: Palette.background,
	},
	title: {
		fontFamily: FontFamily.semiBold,
		fontSize: 20,
		color: Palette.onSurface,
		textAlign: "center",
		marginTop: 16,
	},
	message: {
		fontFamily: FontFamily.regular,
		fontSize: 14,
		lineHeight: 20,
		color: Palette.onSurfaceVariant,
		textAlign: "center",
		marginTop: 8,
		maxWidth: 520,
	},
	codeBox: {
		marginTop: 12,
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 8,
		backgroundColor: Palette.surface,
		maxWidth: 520,
	},
	codeText: {
		fontFamily: FontFamily.regular,
		fontSize: 12,
		color: Palette.tertiary,
		textAlign: "center",
	},
	buttonsRow: {
		flexDirection: "row",
		flexWrap: "wrap",
		justifyContent: "center",
		gap: 12,
		marginTop: 24,
	},
	retryButton: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		paddingHorizontal: 22,
		paddingVertical: 12,
		borderRadius: 12,
		backgroundColor: Palette.primary,
		borderWidth: 2,
		borderColor: "transparent",
	},
	retryText: {
		fontFamily: FontFamily.semiBold,
		fontSize: 15,
		color: Palette.onPrimary,
	},
	cancelButton: {
		alignItems: "center",
		justifyContent: "center",
		paddingHorizontal: 22,
		paddingVertical: 12,
		borderRadius: 12,
		backgroundColor: Palette.surface,
		borderWidth: 2,
		borderColor: Palette.outlineVariant,
	},
	cancelText: {
		fontFamily: FontFamily.semiBold,
		fontSize: 15,
		color: Palette.onSurface,
	},
	buttonFocused: {
		borderColor: "#FFFFFF",
		transform: [{ scale: 1.05 }],
	},
});
