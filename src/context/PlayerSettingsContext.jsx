import React, { createContext, useContext, useEffect, useState } from "react";
import { getDeviceTierSync } from "@/utils/deviceTier";
import { startProxy } from "@/utils/streamProxy";
import { setPerformanceMode } from "@/utils/imageQuality";
import { resolvePlayerSettings } from "@/utils/playerSettingsDefaults";
import {
	DEFAULT_PLAYER_SETTINGS,
	getPlayerSettings,
	savePlayerSettings,
	resetPlayerSettings as resetStorageSettings,
} from "@/utils/storage";

const PlayerSettingsContext = createContext({
	settings: DEFAULT_PLAYER_SETTINGS,
	updateSettings: async () => {},
	resetSettings: async () => {},
	isLoading: true,
});

export function PlayerSettingsProvider({ children }) {
	// İlk render'da ayarlar henüz diskten gelmedi: cihaz tier'ının
	// varsayılanlarıyla başla (tvstick'te performans modu hemen açık görünür).
	const [settings, setSettings] = useState(() =>
		resolvePlayerSettings(
			DEFAULT_PLAYER_SETTINGS,
			null,
			getDeviceTierSync().tier,
		),
	);
	const [isLoading, setIsLoading] = useState(true);

	useEffect(() => {
		let isMounted = true;
		getPlayerSettings()
			.then((loaded) => {
				setPerformanceMode(loaded?.performanceMode);
				if (isMounted) setSettings(loaded);
			})
			.finally(() => {
				if (isMounted) setIsLoading(false);
			});

		return () => {
			isMounted = false;
		};
	}, []);

	const updateSettings = async (updates) => {
		try {
			const updated = await savePlayerSettings(updates);
			setPerformanceMode(updated?.performanceMode);
			setSettings(updated);
			// Ayar açıldıysa vekili ısıt (önbellekli çağrı ucuz). Hata sessiz.
			if (updated?.localProxy) startProxy().catch(() => {});
			return updated;
		} catch (error) {
			console.error("Player settings update error:", error);
		}
	};

	const resetSettings = async () => {
		try {
			const reset = await resetStorageSettings();
			setPerformanceMode(reset?.performanceMode);
			setSettings(reset);
			if (reset?.localProxy) startProxy().catch(() => {});
			return reset;
		} catch (error) {
			console.error("Player settings reset error:", error);
		}
	};

	return (
		<PlayerSettingsContext.Provider
			value={{
				settings,
				updateSettings,
				resetSettings,
				isLoading,
			}}>
			{children}
		</PlayerSettingsContext.Provider>
	);
}

export function usePlayerSettings() {
	const context = useContext(PlayerSettingsContext);
	if (!context) {
		return {
			settings: DEFAULT_PLAYER_SETTINGS,
			updateSettings: async () => {},
			resetSettings: async () => {},
			isLoading: false,
		};
	}
	return context;
}
