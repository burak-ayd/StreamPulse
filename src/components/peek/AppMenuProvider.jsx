import TVFocusTrap from "@/components/common/TVFocusTrap";
import { FontFamily, Palette } from "@/constants/theme";
import { useTvMetrics } from "@/utils/tvMetrics";
import { PeekMenuProvider } from "react-native-peek-menu";
import { FullWindowOverlay } from "react-native-screens";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";
import {
	BackHandler,
	Modal,
	Platform,
	ScrollView,
	StyleSheet,
	Text,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AppMenuList from "./AppMenuList";

/**
 * Uygulamanın menü sağlayıcısı.
 *
 * Telefon/tablet: `react-native-peek-menu` sağlayıcısı. Menü, basılan kartın
 * üstünde açılır; liste görünümü `AppMenuList`.
 *
 * TV: peek menüsü parmak jestine dayanır, kumandada karşılığı yoktur.
 * Bu yüzden TV'de aynı liste, odaklanabilir satırlarla `TVMenuPanel` içinde
 * merkezî bir panel olarak açılır. Menü içeriği (item listesi) iki platformda
 * AYNI; yalnızca açılış biçimi ve ölçek değişir.
 */

const AppMenuContext = createContext({
	open: () => {},
	close: () => {},
});

export function useAppMenu() {
	return useContext(AppMenuContext);
}

const isIOS = Platform.OS === "ios";

export function AppMenuProvider({ children }) {
	const insets = useSafeAreaInsets();
	const [tvMenu, setTvMenu] = useState(null);

	const open = useCallback((menu) => {
		if (!Platform.isTV || !menu) return;
		setTvMenu(menu);
	}, []);

	const close = useCallback(() => setTvMenu(null), []);

	const value = useMemo(() => ({ open, close }), [open, close]);

	return (
		<AppMenuContext.Provider value={value}>
			{Platform.isTV ? (
				<>
					{children}
					<TVMenuPanel menu={tvMenu} onClose={close} />
				</>
			) : (
				<PeekMenuProvider
					safeAreaInsets={insets}
					colorScheme="dark"
					backdropColor="rgba(0, 0, 0, 0.62)"
					renderMenu={({ items, onItemPress }) => (
						<AppMenuList
							items={items}
							onItemPress={onItemPress}
						/>
					)}
					overlayContainer={isIOS ? FullWindowOverlay : undefined}>
					{children}
				</PeekMenuProvider>
			)}
		</AppMenuContext.Provider>
	);
}

function TVMenuPanel({ menu, onClose }) {
	const { sp, width, height } = useTvMetrics();
	const [contentReady, setContentReady] = useState(false);

	useEffect(() => {
		if (!menu) return;
		setContentReady(false);
		const sub = BackHandler.addEventListener(
			"hardwareBackPress",
			() => {
				onClose();
				return true;
			},
		);
		// İçerik, Modal penceresi bağlandıktan SONRA mount edilir: ilk
		// satırın `hasTVPreferredFocus`'u ancak o zaman requestFocus edebilir.
		const timer = setTimeout(() => setContentReady(true), 300);
		return () => {
			clearTimeout(timer);
			sub.remove();
		};
	}, [menu, onClose]);

	if (!menu) return null;

	const panelWidth = Math.min(sp(760), width - sp(140));
	const contentWidth = Math.round(panelWidth - sp(28));

	const handleItemPress = (item) => {
		if (item.disabled) return;
		onClose();
		item.onPress?.();
	};

	return (
		<Modal
			transparent
			animationType="fade"
			statusBarTranslucent
			visible
			onRequestClose={onClose}>
			<View style={styles.backdrop}>
				<TVFocusTrap active onDeactivate={onClose}>
					<View
						style={[
							styles.panel,
							{
								width: panelWidth,
								maxHeight: height * 0.82,
								padding: sp(14),
							},
						]}>
						<Text
							style={[
								styles.title,
								{ fontSize: sp(13), marginBottom: sp(8) },
							]}>
							İŞLEMLER
						</Text>
						{contentReady ? (
							menu.render ? (
								<ScrollView
									focusable={false}
									showsVerticalScrollIndicator={false}
									style={{ maxHeight: height * 0.62 }}>
									{menu.render({
										close: onClose,
										autoFocus: true,
										compact: true,
										width: contentWidth,
									})}
								</ScrollView>
							) : (
								<ScrollView
									focusable={false}
									showsVerticalScrollIndicator={false}
									style={{ maxHeight: height * 0.62 }}>
									<AppMenuList
										items={menu.items}
										onItemPress={handleItemPress}
										autoFocusFirst
										compact
										width={contentWidth}
									/>
								</ScrollView>
							)
						) : null}
					</View>
				</TVFocusTrap>
			</View>
		</Modal>
	);
}

const styles = StyleSheet.create({
	backdrop: {
		flex: 1,
		backgroundColor: "rgba(0, 0, 0, 0.72)",
		alignItems: "center",
		justifyContent: "center",
	},
	panel: {
		backgroundColor: Palette.background,
		borderRadius: 22,
		borderWidth: 1,
		borderColor: "rgba(229, 225, 228, 0.12)",
	},
	title: {
		fontFamily: FontFamily.bold,
		letterSpacing: 0.8,
		color: Palette.onSurfaceVariant,
	},
});

export default AppMenuProvider;