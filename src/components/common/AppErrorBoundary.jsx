import React from "react";
import ErrorScreen from "@/components/common/ErrorScreen";
import { reportError } from "@/services/errorReporter";
import { hataBilgisi } from "@/utils/errorInfo";

/**
 * Render sırasında patlayan bileşenleri yakalar. Aksi hâlde tek bir
 * bileşen hatası tüm uygulamayı boş ekrana düşürür ve kullanıcının
 * yapabileceği hiçbir şey kalmaz (yeniden dene / iptal).
 */
export default class AppErrorBoundary extends React.Component {
	state = { error: null };

	static getDerivedStateFromError(error) {
		return { error };
	}

	componentDidCatch(error, info) {
		reportError({
			level: "fatal",
			message: error?.message || "Arayüz çizilirken hata",
			error: error instanceof Error ? error : undefined,
			extra: { componentStack: info?.componentStack || null },
		});
	}

	render() {
		const { error } = this.state;
		if (!error) return this.props.children;

		const { mesaj, kod } = hataBilgisi(
			error,
			"Uygulama beklenmeyen bir hatayla karşılaştı.",
		);

		return (
			<ErrorScreen
				title="Uygulama Hatası"
				message={mesaj}
				code={kod}
				onRetry={() => this.setState({ error: null })}
				onCancel={this.props.onCancel}
			/>
		);
	}
}
