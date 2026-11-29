import { SkeletonLine } from "@/components/common/Skeleton";
import {
	CARD_POSTER_RATIO,
	CARD_SUBTITLE_HEIGHT,
	CARD_SUBTITLE_MARGIN_TOP,
	CARD_TITLE_HEIGHT,
	CARD_TITLE_MARGIN_TOP,
	ROW_CARD_GAP,
	ROW_CARD_WIDTH,
	ROW_LIST_PAD_H,
} from "@/components/content/CategoryCard";
import CategoryCardSkeleton from "@/components/content/CategoryCardSkeleton";
import { FontFamily, Palette } from "@/constants/theme";
import { fetchPlatformMainPage, getCachedCategoryMovies } from "@/services/api";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import CategoryRowBody from "./CategoryRowBody";

/**
 * Ana sayfadaki tek kategori satırı (yatay kart dizisi).
 *
 * ⚠️ Kartın kendisi `components/content/CategoryCard.jsx` — kategori sayfası
 * da aynı bileşeni kullanıyor. Burada yalnızca satır kabuğu, veri çekme ve
 * "tümünü göster" girişi var. Kartın görünümüne/oynaklanmasına burada dokunma;
 * değişiklik her ekranda otomatik uygulanır.
 *
 * Kart geometrisi tek kaynaktan yönetilir (`CategoryCard`); hem stiller hem
 * `getItemLayout` aynı sabitleri kullanır, böylece ölçüm kaymaz.
 */
/**
 * Bir "row" kartının gerçek yüksekliği: 2:3 poster + başlık satırı +
 * alt satır (sezon/bölüm ya da yıl).
 *
 * Satır sonu kutusu bu yüksekliğe BİREBİR eşit olmalı; aksi hâlde
 * `getItemLayout` (sabit adım) son öğeye doğru kayar.
 */
const ROW_CARD_HEIGHT =
  ROW_CARD_WIDTH / CARD_POSTER_RATIO +
  CARD_TITLE_MARGIN_TOP +
  CARD_TITLE_HEIGHT +
  CARD_SUBTITLE_MARGIN_TOP +
  CARD_SUBTITLE_HEIGHT;

/**
 * SORUN 1 — "Tümünü göster" düğmesine ulaşmak zor.
 *
 * ⚠️ KÖK NEDEN: Düğme satır başlığının SAĞ ucundaydı. Android TV odak
 * yöneticisi düğmeyi "yukarı" ararken yalnızca odaklı kartın üstündeki
 * ışınla KESİŞEN öğeleri aday sayar. Başlıktaki ok ekranın sağ
 * ucunda olduğu için, kullanıcı satırın sol tarafındaki bir kartın
 * üstündeyken ışın oka hiç ulaşmıyor — önce satırı sağa kaydırıp
 * sonra yukarı basmak gerekiyordu.
 *
 * ÇÖZÜM: TV'de (ve sol rayı olan yatay tabletlerde) satırın SONUNA
 * odaklanabilir bir "Tümünü Gör" kutusu ekleniyor. Sağa doğru ilerlemek
 * zaten kullanıcının yaptığı hareket; kutu satırın sonuna gelindiğinde
 * odaklanabilir olduğu için ışın sorunu yaşanmıyor.
 *
 * Başlıktaki ok korunuyor: dokunmatik cihazlarda (ve TV'de satırın
 * sonuna kadar gidildiğinde) aynı işlevi görüyor.
 */

/**
 * memo: üst bileşen (ana sayfa) yeniden render olduğunda, prop'ları değişmeyen
 * kategori satırları yeniden render olmaz. index.jsx'deki callback'ler
 * useCallback ile sabitlendiği için bu gerçekten tutarlı çalışır.
 */
function MovieCategorySection({
  platformName,
  category,
  rowIndex,
  onMoviePress,
  onMovieLongPress,
  onSeeAll,
  /**
   * Odak bir karta geldiğinde çağrılır. Ana sayfa bunu kullanarak
   * kendi dikey listesinde satırı ekranın ORTASINA taşır (sorun 5).
   */
  onRowFocused,
  /** Satır yüksekliği ölçüldüğünde çağrılır (ana sayfa offset hesabı için). */
  onRowMeasured,
  /** Sol ray bulunan düzenlerde (TV / yatay tablet) satır sonu kutusu. */
  showSeeAllTile = false,
  /** Ana sayfanın son satırı: aşağı odak kaçışını engeller. */
  isLastRow = false,
}) {
  const initialCached = getCachedCategoryMovies(platformName, category?.url, 1);
  const [movies, setMovies] = useState(initialCached || []);
  const [loading, setLoading] = useState(
    !initialCached || initialCached.length === 0,
  );

  // useFocusCentering must be called unconditionally at the top level (hooks rules)

  useEffect(() => {
    let isMounted = true;

    async function loadCategoryMovies() {
      const currentCached = getCachedCategoryMovies(
        platformName,
        category?.url,
        1,
      );
      if (currentCached && currentCached.length > 0) {
        if (isMounted) {
          setMovies(currentCached);
          setLoading(false);
        }
        return;
      }

      try {
        setLoading(true);
        const data = await fetchPlatformMainPage(platformName, category.url);
        const items = Array.isArray(data)
          ? data
          : data?.results || data?.data || [];

        if (isMounted) {
          setMovies(items);
        }
      } catch (error) {
        console.error(`[${category.name}] içerikleri yüklenirken hata:`, error);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    if (platformName && category?.url) {
      loadCategoryMovies();
    }

    return () => {
      isMounted = false;
    };
  }, [platformName, category?.url, category?.name]);

  const handleRowFocused = useCallback(() => {
    onRowFocused?.(rowIndex);
  }, [onRowFocused, rowIndex]);

  const handleRowMeasured = useCallback(
    (height) => {
      onRowMeasured?.(rowIndex, height);
    },
    [onRowMeasured, rowIndex],
  );

  /*
   * Satır yüklenirken spinner DEĞİL, iskelet.
   *
   * Spinner 140px'lik ince bir şeritti; satırın gerçek yüksekliği
   * başlık + 124×182 kart + başlık satırı ≈ 230px. İçerik gelince
   * ekran zıplıyordu. `MovieCategoryRowSkeleton` aynı başlığı, aynı
   * kenar boşluğunu ve aynı kart boyutunu kullanıyor.
   */
  if (loading) {
    return <MovieCategoryRowSkeleton categoryName={category?.name} />;
  }

  if (!movies || movies.length === 0) {
    return null;
  }

  return (
    <CategoryRowBody
      category={category}
      movies={movies}
      platformName={platformName}
      onMoviePress={onMoviePress}
      onMovieLongPress={onMovieLongPress}
      onSeeAll={onSeeAll}
      onRowFocused={handleRowFocused}
      onRowMeasured={handleRowMeasured}
      showSeeAllTile={showSeeAllTile}
      isLastRow={isLastRow}
    />
  );
}

/**
 * Yüklenen kategori satırının iskeleti.
 *
 * Satırın gerçek geometrisinin TAMAMINI taklit eder:
 *   • başlık + ok yerleşimi → `styles.sectionHeader`
 *   • kart genişliği / aralığı / kenar payı → `CategoryCard` sabitleri
 *   • kart içi → `CategoryCardSkeleton`
 *
 * Görünen kart adedi EKRANA GÖRE hesaplanır (sabit sayı değil): 360dp
 * telefonda ~3, 1080p TV'de ~9 kart sığar. Sabit bir sayı TV'de satırın
 * yarısını boş bırakır, telefonda ise taşıp kırpılırdı.
 *
 * ⚠️ Başlık iskelet DEĞİL, gerçek metindir: kategori adı satır render
 * edildiği anda elimizdedir. Başlığı da iskelet yapmak ekranı daha da
 * boş gösterirdi, üstelik içerik gelince metin zıplardı.
 */
export function MovieCategoryRowSkeleton({ categoryName }) {
  const { width } = useWindowDimensions();

  const visibleCount = useMemo(() => {
    const usable = width - ROW_LIST_PAD_H * 2;
    const fit = Math.floor(
      (usable + ROW_CARD_GAP) / (ROW_CARD_WIDTH + ROW_CARD_GAP),
    );
    // En az 3: çok dar ekranda bile satır "yükleniyor" gibi görünmeli.
    return Math.max(3, fit);
  }, [width]);

  return (
    <View style={styles.sectionContainer} pointerEvents="none">
      <View style={styles.sectionHeader}>
        <View style={styles.sectionTitleRow}>
          <View style={styles.sectionDot} />
          {categoryName ? (
            <Text style={styles.sectionTitle} numberOfLines={1}>
              {categoryName}
            </Text>
          ) : (
            <SkeletonLine width={140} height={16} />
          )}
        </View>
        {/* "Tümünü Gör" bağlantısı yerine iskelet çubuk. */}
        <SkeletonLine width={76} height={12} />
      </View>

      <View style={styles.horizontalList}>
        <CategoryCardSkeleton
          variant="row"
          count={visibleCount}
          gap={ROW_CARD_GAP}
        />
      </View>
    </View>
  );
}

export default memo(MovieCategorySection);

const styles = StyleSheet.create({
  sectionContainer: {
    marginBottom: 24,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: ROW_LIST_PAD_H,
    marginBottom: 12,
    gap: 12,
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1,
  },
  /** Referans: başlığın solundaki 8×8 vurgu noktası. */
  sectionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Palette.primary,
  },
  sectionTitle: {
    color: Palette.onSurface,
    fontFamily: FontFamily.semiBold,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  arrowButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "transparent",
  },
  arrowButtonFocused: {
    borderColor: Palette.primary,
  },
  arrowText: {
    color: Palette.primary,
    fontFamily: FontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
  },
  horizontalList: {
    paddingHorizontal: ROW_LIST_PAD_H,
    gap: ROW_CARD_GAP,
    paddingVertical: 6,
  },

  // ── Satır sonu "Tümünü İncele" kutusu (sorun 1) ──────────────────
  // Kartla AYNI yükseklikte ve aynı adımda; bu yüzden `getItemLayout`
  // dokunulmadan doğru kalır.
  seeAllTile: {
    width: ROW_CARD_WIDTH,
    height: ROW_CARD_HEIGHT,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(70, 69, 84, 0.4)",
    backgroundColor: Palette.surfaceHigh,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  seeAllTileFocused: {
    borderColor: Palette.primary,
  },
  seeAllIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(192, 193, 255, 0.1)",
  },
  seeAllText: {
    color: Palette.onSurface,
    fontFamily: FontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
});
