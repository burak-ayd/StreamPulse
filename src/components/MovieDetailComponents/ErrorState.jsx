import React, { useEffect } from "react";
import ErrorScreen from "@components/common/ErrorScreen";
import { reportError } from "@/services/errorReporter";
import { hataBilgisi } from "@/utils/errorInfo";

/**
 * İçerik detayı yüklenemediğinde gösterilen standart hata ekranı.
 * (Ortak görünüm ve davranış: `components/common/ErrorScreen`.)
 */
export default function ErrorState({ error, onRetry, onCancel }) {
	const { mesaj, kod } = hataBilgisi(
		error,
		"İçerik yüklenirken bir sorun oluştu.",
	);

	useEffect(() => {
		reportError({
			message: mesaj,
			error: error instanceof Error ? error : undefined,
			action: "icerik_detay",
			extra: { kod: kod || null },
		});
	}, [mesaj, kod, error]);

	return (
		<ErrorScreen
			title="İçerik Yüklenemedi"
			message={mesaj}
			code={kod}
			onRetry={onRetry}
			onCancel={onCancel}
		/>
	);
}
