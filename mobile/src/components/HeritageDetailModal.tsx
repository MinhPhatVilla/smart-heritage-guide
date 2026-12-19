import { Text } from './Typography';
import { TripText } from './TripText';
import { ArrowLeft } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  ExternalLink,
  Film,
  Headphones,
  Map as MapIcon,
  MapPin,
  Navigation,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Star,
  Ticket,
  X,
} from 'lucide-react-native';
import {
  DocumentaryMedia,
  HeritageSite,
  NearbyRestaurant,
  SupportedLanguage,
  VisitedSiteRecord,
} from '../types/heritage';
import {
  formatDistance,
  getRecommendedRestaurants,
} from '../utils/geoUtils';
import {
  AudioGuidePlayer,
  AudioPlaybackSnapshot,
  formatAudioClock,
} from './AudioGuidePlayer';
import { SiteMiniMap } from './SiteMiniMap';
import { speechService } from '../services/speechService';
import {
  SiteReviewItem,
  fetchSiteReviews,
} from '../services/reviewsService';
import { COLORS, RADII, SHADOWS } from '../theme';

export type HeritageDetailTab = 'overview' | 'dining' | 'media' | 'reviews';

export interface HeritageDetailModalProps {
  visible?: boolean;
  site: HeritageSite;
  visitedRecord?: VisitedSiteRecord;
  currentUserId?: string | null;
  initialTab?: HeritageDetailTab;
  userLocation: [number, number];
  selectedLanguage: SupportedLanguage;
  onLanguageChange: (lang: SupportedLanguage) => void;
  onClose: () => void;
  onBack: () => void;
  onTabChange: (tab: HeritageDetailTab) => void;
  scrollOffset: React.MutableRefObject<number>;

  onStartNavigation: (site: HeritageSite) => void;
  onPreviewRestaurant: (restaurant: NearbyRestaurant, parentSite: HeritageSite) => void;
  onNavigateToRestaurant: (
    restaurant: NearbyRestaurant,
    parentSite: HeritageSite
  ) => void;
  onOpenPhotoCheckIn: (site: HeritageSite) => void;
  onAskAiAboutSite?: (site: HeritageSite) => void;
}

const FALLBACK_FOOD_IMG =
  'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80';

const VND_PER_USD = 25000;

interface DetailModalCopy {
  closeA11y: string;
  tabs: Record<HeritageDetailTab, string>;
  unescoBadge: string;
  nationalBadge: string;
  freeEntry: string;
  openingHoursLabel: string;
  ticketLabel: string;
  addressLabel: string;
  introHeading: string;
  showBtn: string;
  hideBtn: string;
  askAiLabel: string;
  mapToggleLabel: string;
  emptyDining: (minRating: number) => string;
  emptyMedia: string;
  videoBadge: string;
  openExternalVideo: string;
  mediaFallbackSource: string;
  reviewsCount: (count: number) => string;
  yourReviewLabel: string;
  emptyReviews: string;
  showMoreReviews: (remaining: number) => string;
  collapseReviews: string;
  playingAudio: string;
  pausedAudio: string;
  directionsCta: string;
  checkInCta: string;
  checkedInPrefix: string;
  navToDiningA11y: string;
  photoFromPrefix: string;
  dateLocale: string;
  formatMinutes: (secs: number) => string;
}

const DETAIL_COPY: Record<SupportedLanguage, DetailModalCopy> = {
  vi: {
    closeA11y: 'Đóng chi tiết di sản',
    tabs: {
      overview: 'Thuyết minh',
      dining: 'Ẩm thực',
      media: 'Tư liệu',
      reviews: 'Đánh giá',
    },
    unescoBadge: 'UNESCO',
    nationalBadge: 'Di tích QG Đặc biệt',
    freeEntry: 'Miễn phí',
    openingHoursLabel: 'Giờ mở cửa',
    ticketLabel: 'Giá vé',
    addressLabel: 'Địa chỉ',
    introHeading: 'Giới thiệu & Kiến trúc',
    showBtn: 'Xem',
    hideBtn: 'Ẩn',
    askAiLabel: 'Hỏi DiGo về di sản này',
    mapToggleLabel: 'Bản đồ',
    emptyDining: (min) => `Không có quán nào đạt từ ${min}★. Chạm lại mức lọc để xem tất cả.`,
    emptyMedia: 'Chưa có thêm tư liệu ảnh hoặc video cho địa điểm này.',
    videoBadge: 'Video',
    openExternalVideo: 'Mở nguồn gốc',
    mediaFallbackSource: 'Tư liệu lịch sử',
    reviewsCount: (n) => `${n.toLocaleString()} đánh giá`,
    yourReviewLabel: 'Đánh giá của bạn',
    emptyReviews: 'Chưa có đánh giá nào. Hãy check-in để chia sẻ cảm nhận đầu tiên.',
    showMoreReviews: (n) => `Xem thêm ${n} đánh giá`,
    collapseReviews: 'Thu gọn',
    playingAudio: 'Đang phát',
    pausedAudio: 'Tạm dừng',
    directionsCta: 'Dẫn đường',
    checkInCta: 'Check-in',
    checkedInPrefix: 'Đã check-in',
    navToDiningA11y: 'Dẫn đường tới quán',
    photoFromPrefix: 'Ảnh từ',
    dateLocale: 'vi-VN',
    formatMinutes: (secs) => `${Math.max(1, Math.round(secs / 60))} phút`,
  },
  en: {
    closeA11y: 'Close site details',
    tabs: {
      overview: 'Audio',
      dining: 'Dining',
      media: 'Media',
      reviews: 'Reviews',
    },
    unescoBadge: 'UNESCO',
    nationalBadge: 'National Monument',
    freeEntry: 'Free entry',
    openingHoursLabel: 'Hours',
    ticketLabel: 'Admission',
    addressLabel: 'Address',
    introHeading: 'Story & Architecture',
    showBtn: 'Show',
    hideBtn: 'Hide',
    askAiLabel: 'Ask DiGo Guide about this place',
    mapToggleLabel: 'Map',
    emptyDining: (min) => `No dining spots rated ${min}★ or higher. Tap active filter to reset.`,
    emptyMedia: 'No additional photos or documentary clips available yet.',
    videoBadge: 'Video',
    openExternalVideo: 'Open source',
    mediaFallbackSource: 'Archival media',
    reviewsCount: (n) => `${n.toLocaleString()} reviews`,
    yourReviewLabel: 'Your check-in',
    emptyReviews: 'No reviews yet. Check in to share the first impression.',
    showMoreReviews: (n) => `Show ${n} more reviews`,
    collapseReviews: 'Show less',
    playingAudio: 'Playing',
    pausedAudio: 'Paused',
    directionsCta: 'Directions',
    checkInCta: 'Check in',
    checkedInPrefix: 'Checked in',
    navToDiningA11y: 'Directions to restaurant',
    photoFromPrefix: 'Photo by',
    dateLocale: 'en-US',
    formatMinutes: (secs) => `${Math.max(1, Math.round(secs / 60))} min`,
  },
  fr: {
    closeA11y: 'Fermer les détails',
    tabs: {
      overview: 'Audio',
      dining: 'Restos',
      media: 'Médias',
      reviews: 'Avis',
    },
    unescoBadge: 'UNESCO',
    nationalBadge: 'Monument national',
    freeEntry: 'Entrée libre',
    openingHoursLabel: 'Horaires',
    ticketLabel: 'Tarif',
    addressLabel: 'Adresse',
    introHeading: 'Histoire & Architecture',
    showBtn: 'Voir',
    hideBtn: 'Masquer',
    askAiLabel: 'Interroger Guide DiGo sur ce lieu',
    mapToggleLabel: 'Carte',
    emptyDining: (min) => `Aucun lieu noté ≥ ${min}★. Appuyez sur le filtre pour réinitialiser.`,
    emptyMedia: 'Aucun média supplémentaire disponible.',
    videoBadge: 'Vidéo',
    openExternalVideo: 'Source',
    mediaFallbackSource: 'Archives historiques',
    reviewsCount: (n) => `${n.toLocaleString()} avis`,
    yourReviewLabel: 'Votre avis',
    emptyReviews: 'Aucun avis pour le moment.',
    showMoreReviews: (n) => `Voir ${n} avis de plus`,
    collapseReviews: 'Réduire',
    playingAudio: 'Lecture',
    pausedAudio: 'En pause',
    directionsCta: 'Itinéraire',
    checkInCta: 'Check-in',
    checkedInPrefix: 'Visité',
    navToDiningA11y: 'Itinéraire vers le restaurant',
    photoFromPrefix: 'Photo de',
    dateLocale: 'fr-FR',
    formatMinutes: (secs) => `${Math.max(1, Math.round(secs / 60))} min`,
  },
  zh: {
    closeA11y: '关闭详情',
    tabs: {
      overview: '导览',
      dining: '美食',
      media: '资料',
      reviews: '评价',
    },
    unescoBadge: 'UNESCO',
    nationalBadge: '国家级遗迹',
    freeEntry: '免费参观',
    openingHoursLabel: '开放时间',
    ticketLabel: '门票',
    addressLabel: '地址',
    introHeading: '简介与建筑亮点',
    showBtn: '展开',
    hideBtn: '收起',
    askAiLabel: '向 DiGo 导游咨询此景点',
    mapToggleLabel: '地图',
    emptyDining: (min) => `暂无评分 ≥ ${min}★ 的餐厅，点击当前筛选重置。`,
    emptyMedia: '暂无更多历史图片或影像资料。',
    videoBadge: '视频',
    openExternalVideo: '原链接',
    mediaFallbackSource: '历史档案',
    reviewsCount: (n) => `${n.toLocaleString()} 条评价`,
    yourReviewLabel: '我的打卡',
    emptyReviews: '暂无评价，打卡分享您的第一条体验吧。',
    showMoreReviews: (n) => `展开其余 ${n} 条评价`,
    collapseReviews: '收起',
    playingAudio: '播放中',
    pausedAudio: '已暂停',
    directionsCta: '导航',
    checkInCta: '打卡',
    checkedInPrefix: '已打卡',
    navToDiningA11y: '导航至餐厅',
    photoFromPrefix: '来自',
    dateLocale: 'zh-CN',
    formatMinutes: (secs) => `${Math.max(1, Math.round(secs / 60))} 分钟`,
  },
  ja: {
    closeA11y: '詳細を閉じる',
    tabs: {
      overview: '音声',
      dining: 'グルメ',
      media: '資料',
      reviews: '口コミ',
    },
    unescoBadge: 'UNESCO',
    nationalBadge: '国家特別史跡',
    freeEntry: '入場無料',
    openingHoursLabel: '開館時間',
    ticketLabel: '入場料',
    addressLabel: '住所',
    introHeading: '概要・建築の見どころ',
    showBtn: '表示',
    hideBtn: '閉じる',
    askAiLabel: 'DiGo ガイドにこの場所を質問',
    mapToggleLabel: '地図',
    emptyDining: (min) => `評価 ${min}★ 以上のお店がありません。フィルターを解除してください。`,
    emptyMedia: '追加の写真・映像資料はまだありません。',
    videoBadge: '動画',
    openExternalVideo: '元動画',
    mediaFallbackSource: '歴史資料',
    reviewsCount: (n) => `${n.toLocaleString()}件の口コミ`,
    yourReviewLabel: 'あなたのチェックイン',
    emptyReviews: 'まだ口コミはありません。チェックインして感想を残しましょう。',
    showMoreReviews: (n) => `さらに ${n} 件を表示`,
    collapseReviews: '閉じる',
    playingAudio: '再生中',
    pausedAudio: '一時停止',
    directionsCta: 'ルート案内',
    checkInCta: 'チェックイン',
    checkedInPrefix: '訪問済み',
    navToDiningA11y: 'お店へのルート案内',
    photoFromPrefix: '撮影:',
    dateLocale: 'ja-JP',
    formatMinutes: (secs) => `${Math.max(1, Math.round(secs / 60))}分`,
  },
};

function formatUsdAmount(vnd: number): string {
  const usd = vnd / VND_PER_USD;
  if (usd < 1) return `$${usd.toFixed(2)}`;
  if (usd < 10) return `$${usd.toFixed(1)}`;
  return `$${Math.round(usd)}`;
}

/**
 * Hiển thị giá VND gốc; khi người dùng chọn ngôn ngữ quốc tế (EN/FR/ZH/JA),
 * tự động bổ sung quy đổi ước tính sang USD (vd: `30.000đ ≈ $1.2`) hoặc dịch `Miễn phí`.
 */
function formatPriceForTourist(
  rawPrice: string | undefined,
  lang: SupportedLanguage,
  freeLabel: string,
  compactUsd = false
): string {
  const clean = (rawPrice || '').trim();
  if (!clean) return freeLabel;
  if (/miễn phí|free/i.test(clean) && !/\d/.test(clean)) {
    return freeLabel;
  }
  if (lang === 'vi') return clean;

  const matches = clean.match(/\d[\d.,]{2,}/g);
  if (!matches || matches.length === 0) return clean;

  const values = matches
    .map((m) => Number(m.replace(/[.,]/g, '')))
    .filter((n) => Number.isFinite(n) && n >= 5000);

  if (values.length === 0) return clean;
  if (values.length === 1) {
    return compactUsd
      ? `≈ ${formatUsdAmount(values[0])}`
      : `${clean} (≈ ${formatUsdAmount(values[0])})`;
  }
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  if (minVal === maxVal) {
    return compactUsd
      ? `≈ ${formatUsdAmount(minVal)}`
      : `${clean} (≈ ${formatUsdAmount(minVal)})`;
  }
  return compactUsd
    ? `≈ ${formatUsdAmount(minVal)}–${formatUsdAmount(maxVal)}`
    : `${clean} (≈ ${formatUsdAmount(minVal)}–${formatUsdAmount(maxVal)})`;
}

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildVideoPlayerHtml(url: string, poster?: string): string {
  const safeUrl = escapeHtmlAttr(url);
  const posterAttr = poster ? `poster="${escapeHtmlAttr(poster)}"` : '';
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #141413; display: flex; align-items: center; justify-content: center; overflow: hidden; }
    video { width: 100%; height: 100%; object-fit: contain; background: #141413; }
  </style>
</head>
<body>
  <video controls autoplay playsinline ${posterAttr}>
    <source src="${safeUrl}" type="video/mp4" />
  </video>
</body>
</html>`;
}

function getAuthorInitials(name: string): string {
  const parts = (name || 'D').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'D';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export const HeritageDetailModal: React.FC<HeritageDetailModalProps> = ({
  visible = true,
  site,
  visitedRecord,
  currentUserId,
  initialTab = 'overview',
  userLocation,
  selectedLanguage,
  onLanguageChange,
  onClose, onBack, onTabChange, scrollOffset,
  onStartNavigation,
  onPreviewRestaurant,
  onNavigateToRestaurant,
  onOpenPhotoCheckIn,
  onAskAiAboutSite,
}) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isDesktop = Platform.OS === 'web' && width >= 680;
  const copy = DETAIL_COPY[selectedLanguage] || DETAIL_COPY.vi;

  const activeTab = initialTab;
  const setActiveTab = (tab: HeritageDetailTab) => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    onTabChange(tab);
  };
  const scrollRef = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const restoreOffset = React.useRef(scrollOffset.current);
  const [minRatingFilter, setMinRatingFilter] = useState<number>(0);
  const [showDiningMap, setShowDiningMap] = useState<boolean>(false);
  const [showIntroDetails, setShowIntroDetails] = useState<boolean>(false);
  const [communityReviews, setCommunityReviews] = useState<SiteReviewItem[]>(
    []
  );
  const [isLoadingReviews, setIsLoadingReviews] = useState<boolean>(false);
  const [showAllReviews, setShowAllReviews] = useState<boolean>(false);
  const [audioSnapshot, setAudioSnapshot] = useState<AudioPlaybackSnapshot>({
    playState: 'idle',
    progressPercent: 0,
    currentSeconds: 0,
    durationSeconds: 0,
    activeSegment: 0,
    totalSegments: 0,
    isBuffering: false,
  });
  const [lightboxMedia, setLightboxMedia] = useState<{
    url: string;
    caption: string;
    source: string;
  } | null>(null);
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);

  const handleCloseModal = useCallback(() => {
    try {
      speechService.stop();
    } catch {
      // Never block dismissal
    }
    setPlayingVideoId(null);
    setLightboxMedia(null);
    onClose();
  }, [onClose]);

  useEffect(() => {

    setMinRatingFilter(0);
    setShowDiningMap(false);
    setShowIntroDetails(false);
    setShowAllReviews(false);
    setLightboxMedia(null);
    setPlayingVideoId(null);
  }, [site.id]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setIsLoadingReviews(true);
    void fetchSiteReviews(site, {
      excludeUserId: currentUserId,
      excludeJourneyId: visitedRecord?.cloudJourneyId,
    })
      .then((res) => {
        if (!cancelled) setCommunityReviews(res.items);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingReviews(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, site.id, currentUserId, visitedRecord?.cloudJourneyId]);

  useEffect(() => {
    if (!visible || Platform.OS !== 'web') return;
    const win = globalThis as unknown as {
      addEventListener?: (ev: string, fn: (e: { key?: string }) => void) => void;
      removeEventListener?: (ev: string, fn: (e: { key?: string }) => void) => void;
    };
    if (!win.addEventListener || !win.removeEventListener) return;
    const onKeyDown = (e: { key?: string }) => {
      if (e.key === 'Escape') {
        if (lightboxMedia) setLightboxMedia(null);
        else onBack();
      }
    };
    win.addEventListener('keydown', onKeyDown);
    return () => win.removeEventListener?.('keydown', onKeyDown);
  }, [visible, lightboxMedia, onBack]);

  const localized = site.translations?.[selectedLanguage] ||
    site.translations?.vi || {
      name: site.id,
      shortSummary: '',
      historicalEra: '',
      openingHours: '07:00 – 18:00',
      architecturalHighlights: [],
      audioScript: [],
    };

  const safeGallery = useMemo(
    () => (Array.isArray(site.mediaGallery) ? site.mediaGallery : []),
    [site.mediaGallery]
  );

  const safeRestaurants = useMemo(
    () => (Array.isArray(site.nearbyRestaurants) ? site.nearbyRestaurants : []),
    [site.nearbyRestaurants]
  );

  const safeHighlights = useMemo(
    () =>
      Array.isArray(localized.architecturalHighlights)
        ? localized.architecturalHighlights
        : [],
    [localized.architecturalHighlights]
  );

  const topRestaurants = useMemo(
    () =>
      getRecommendedRestaurants(
        safeRestaurants,
        site.lat,
        site.lng,
        minRatingFilter
      ),
    [safeRestaurants, site.lat, site.lng, minRatingFilter]
  );

  const safeRating = Number.isFinite(site.rating) ? site.rating : 4.7;
  const safeReviewCount = Number.isFinite(site.reviewCount)
    ? site.reviewCount
    : 0;

  const totalDisplayedReviews = Math.max(
    safeReviewCount,
    communityReviews.length + (visitedRecord ? 1 : 0)
  );

  const formattedTicket = formatPriceForTourist(
    site.ticketPrice,
    selectedLanguage,
    copy.freeEntry
  );



  const handleOpenExternalVideo = async (url: string) => {
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) await Linking.openURL(url);
    } catch {
      // Ignore
    }
  };

  const renderVideoBlock = (media: DocumentaryMedia) => {
    const isPlaying = playingVideoId === media.id;
    return (
      <View style={styles.videoBox}>
        {isPlaying ? (
          Platform.OS === 'web' ? (
            <View style={styles.webVideoWrap}>
              {React.createElement('video', {
                controls: true,
                autoPlay: true,
                playsInline: true,
                poster: media.thumbnailUrl,
                style: {
                  width: '100%',
                  height: 210,
                  backgroundColor: '#141413',
                  objectFit: 'contain',
                },
                src: media.url,
              })}
            </View>
          ) : (
            <WebView
              source={{
                html: buildVideoPlayerHtml(media.url, media.thumbnailUrl),
              }}
              style={styles.videoWebView}
              allowsInlineMediaPlayback
              mediaPlaybackRequiresUserAction={false}
            />
          )
        ) : (
          <TouchableOpacity
            onPress={() => setPlayingVideoId(media.id)}
            style={styles.videoPosterWrap}
            activeOpacity={0.85}
          >
            <Image
              source={{ uri: media.thumbnailUrl || site.coverImage }}
              style={styles.videoPosterImg}
              resizeMode="cover"
            />
            <View style={styles.videoScrim} />
            <View style={styles.videoPlayCircle}>
              <Play
                size={22}
                color={COLORS.white}
                fill={COLORS.white}
                style={{ marginLeft: 2 }}
              />
            </View>
            <View style={styles.videoCornerBadge}>
              <Film size={11} color={COLORS.white} />
              <Text style={styles.videoCornerBadgeText}>{copy.videoBadge}</Text>
            </View>
          </TouchableOpacity>
        )}

        {isPlaying && (
          <TouchableOpacity
            onPress={() => void handleOpenExternalVideo(media.url)}
            style={styles.externalVideoBtn}
            activeOpacity={0.75}
          >
            <ExternalLink size={12} color={COLORS.inkSecondary} />
            <Text style={styles.externalVideoText}>
              {copy.openExternalVideo}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  if (!visible && Platform.OS !== 'web') restoreOffset.current = scrollOffset.current;

  const visibleReviews = showAllReviews
    ? communityReviews
    : communityReviews.slice(0, 6);

  const modalBody = (
    <View
      style={[
        styles.surfaceRoot,
        isDesktop
          ? styles.surfaceDesktop
          : { paddingTop: Platform.OS === 'web' ? 0 : Math.max(insets.top, 6) },
      ]}
    >

      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Quay lại" onPress={onBack} style={styles.closeBtn}>
          <ArrowLeft size={19} color={COLORS.accentDeep} />
        </TouchableOpacity>
        <View style={styles.headerTitleCol}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {localized.name}
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {site.city}
          </Text>
        </View>
        <TouchableOpacity
          onPress={handleCloseModal}
          style={styles.closeBtn}
          accessibilityLabel={copy.closeA11y}
          activeOpacity={0.75}
        >
          <X size={16} color={COLORS.inkSecondary} strokeWidth={2.2} />
        </TouchableOpacity>
      </View>

      {/* Clean iOS Segmented Tab Bar */}
      <View style={styles.tabsOuter}>
        <View style={styles.tabsTrack}>
          {(
            ['overview', 'dining', 'media', 'reviews'] as HeritageDetailTab[]
          ).map((tabId) => {
            const active = activeTab === tabId;
            return (
              <Pressable
                key={tabId}
                onPress={() => setActiveTab(tabId)}
                style={[styles.tabPill, active && styles.tabPillActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Text
                  style={[styles.tabText, active && styles.tabTextActive]}
                  numberOfLines={1}
                >
                  {copy.tabs[tabId]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Pure White Flat Editorial Scroll Body */}
      <ScrollView
        ref={scrollRef}
        onScroll={e => { scrollOffset.current = e.nativeEvent.contentOffset.y; }}
        scrollEventThrottle={64}
        onContentSizeChange={() => {
          if (restoreOffset.current > 0) {
            scrollRef.current?.scrollTo({ y: restoreOffset.current, animated: false });
            restoreOffset.current = 0;
          }
        }}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* TAB 1: THUYẾT MINH (Kept mounted so audio never stops when switching tabs!) */}
        <View
          style={[styles.tabPane, activeTab !== 'overview' && styles.hiddenTab]}
        >
          {/* Clean Uncluttered Hero Photo — ONLY on Tab 1 */}
          <View style={styles.heroPhotoWrap}>
            <Image
              source={{ uri: site.coverImage }}
              style={styles.heroPhoto}
              resizeMode="cover"
            />
            <View style={styles.heroBadgeRow}>
              {site.unescoRecognized ? (
                <View style={styles.heroBadge}>
                  <Text style={styles.heroBadgeText}>{copy.unescoBadge}</Text>
                </View>
              ) : site.nationalSpecialMonument ? (
                <View style={styles.heroBadge}>
                  <Text style={styles.heroBadgeText}>{copy.nationalBadge}</Text>
                </View>
              ) : (
                <View />
              )}

              <TouchableOpacity
                onPress={() => setActiveTab('reviews')}
                style={styles.heroRatingPill}
                activeOpacity={0.82}
              >
                <Star size={12} color={COLORS.amberStar} fill={COLORS.amberStar} />
                <Text style={styles.heroRatingText}>
                  {safeRating.toFixed(1)}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Editorial Title + Quick Facts Row */}
          <View style={styles.editorialTitleBlock}>
            <Text style={styles.editorialTitle}>{localized.name}</Text>
            <View style={styles.quickFactsRow}>
              <Text style={styles.quickFactText}><TripText place={site} interactive /></Text>
              {localized.historicalEra ? (
                <>
                  <Text style={styles.quickFactDot}>·</Text>
                  <Text style={styles.quickFactText} numberOfLines={1}>
                    {localized.historicalEra}
                  </Text>
                </>
              ) : null}
            </View>
          </View>

          {/* Unified Flat Single-Track Audio Guide + Collapsible Transcript */}
          <AudioGuidePlayer
            site={site}
            selectedLanguage={selectedLanguage}
            onLanguageChange={onLanguageChange}
            compact
            showTranscriptToggle
            onPlaybackSnapshotChange={setAudioSnapshot}
          />

          {/* Flat Info Rows (No nested card borders, no green icon squares) */}
          <View style={styles.flatGroup}>
            <View style={styles.infoRow}>
              <Clock size={15} color={COLORS.inkMuted} strokeWidth={1.9} />
              <Text style={styles.infoLabel}>{copy.openingHoursLabel}</Text>
              <Text style={styles.infoValue} numberOfLines={1}>
                {localized.openingHours || '07:00 – 18:00'}
              </Text>
            </View>

            <View style={styles.hairline} />

            <View style={styles.infoRow}>
              <Ticket size={15} color={COLORS.inkMuted} strokeWidth={1.9} />
              <Text style={styles.infoLabel}>{copy.ticketLabel}</Text>
              <Text style={styles.infoValue} numberOfLines={1}>
                {formattedTicket}
              </Text>
            </View>

            {site.address ? (
              <>
                <View style={styles.hairline} />
                <View style={styles.infoRowTop}>
                  <MapPin
                    size={15}
                    color={COLORS.inkMuted}
                    strokeWidth={1.9}
                    style={{ marginTop: 2 }}
                  />
                  <Text style={styles.infoLabel}>{copy.addressLabel}</Text>
                  <Text style={styles.infoValueWrap}>{site.address}</Text>
                </View>
              </>
            ) : null}
          </View>

          {/* Flat Collapsible Story & Highlights */}
          <View style={styles.flatGroup}>
            <TouchableOpacity
              onPress={() => setShowIntroDetails((prev) => !prev)}
              style={styles.accordionRow}
              activeOpacity={0.72}
            >
              <Text style={styles.accordionTitle}>{copy.introHeading}</Text>
              <View style={styles.accordionRight}>
                <Text style={styles.accordionAction}>
                  {showIntroDetails ? copy.hideBtn : copy.showBtn}
                </Text>
                {showIntroDetails ? (
                  <ChevronUp size={15} color={COLORS.inkMuted} strokeWidth={2} />
                ) : (
                  <ChevronDown size={15} color={COLORS.inkMuted} strokeWidth={2} />
                )}
              </View>
            </TouchableOpacity>

            {showIntroDetails && (
              <View style={styles.accordionBody}>
                <Text style={styles.storyParagraph}>
                  {localized.shortSummary}
                </Text>
                {safeHighlights.length > 0 && (
                  <View style={styles.highlightsList}>
                    {safeHighlights.map((item, idx) => (
                      <View key={idx} style={styles.highlightRow}>
                        <View style={styles.highlightDot} />
                        <Text style={styles.highlightText}>{item}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
          </View>

          {/* Sleek 1-Line Ask DiGo Guide Row */}
          {onAskAiAboutSite && (
            <TouchableOpacity
              onPress={() => onAskAiAboutSite(site)}
              style={styles.askRow}
              activeOpacity={0.75}
            >
              <View style={styles.askIconBadge}>
                <Sparkles size={15} color={COLORS.accentDeep} strokeWidth={2} />
              </View>
              <Text style={styles.askRowText} numberOfLines={1}>
                {copy.askAiLabel}
              </Text>
              <ChevronRight size={16} color={COLORS.inkMuted} strokeWidth={2} />
            </TouchableOpacity>
          )}
        </View>

        {/* TAB 2: ẨM THỰC (Immediate Dining List — Zero Repeated Hero!) */}
        {activeTab === 'dining' && (
          <View style={styles.tabPane}>
            {/* Clean 1-Row Filter Pills + Map Toggle */}
            <View style={styles.diningToolbar}>
              <View style={styles.ratingPillsRow}>
                {[4.5, 4.7, 4.8].map((val) => {
                  const active = minRatingFilter === val;
                  return (
                    <TouchableOpacity
                      key={val}
                      onPress={() =>
                        setMinRatingFilter((prev) => (prev === val ? 0 : val))
                      }
                      style={[
                        styles.softPill,
                        active && styles.softPillActive,
                      ]}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={[
                          styles.softPillText,
                          active && styles.softPillTextActive,
                        ]}
                      >
                        {val}+ ★
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                onPress={() => setShowDiningMap((prev) => !prev)}
                style={[
                  styles.softPill,
                  showDiningMap && styles.softPillActive,
                ]}
                activeOpacity={0.78}
              >
                <MapIcon
                  size={13}
                  color={showDiningMap ? COLORS.onAccent : COLORS.inkSecondary}
                  strokeWidth={2}
                />
                <Text
                  style={[
                    styles.softPillText,
                    showDiningMap && styles.softPillTextActive,
                  ]}
                >
                  {copy.mapToggleLabel}
                </Text>
              </TouchableOpacity>
            </View>

            {showDiningMap && (
              <View style={styles.miniMapWrap}>
                <SiteMiniMap
                  site={site}
                  userLocation={userLocation}
                  restaurants={topRestaurants}
                  onSelectRestaurant={(res) =>
                    onPreviewRestaurant(res, site)
                  }
                  height={190}
                />
              </View>
            )}

            {topRestaurants.length === 0 ? (
              <Text style={styles.emptyMessage}>
                {copy.emptyDining(minRatingFilter)}
              </Text>
            ) : (
              <View style={styles.flatList}>
                {topRestaurants.map((res, idx) => {
                  const priceDisplay = res.priceRange
                    ? formatPriceForTourist(
                        res.priceRange,
                        selectedLanguage,
                        copy.freeEntry,
                        true
                      )
                    : null;
                  return (
                    <View key={res.id}>
                      <View style={styles.diningRow}>
                        <Image
                          source={{ uri: res.imageUrl || FALLBACK_FOOD_IMG }}
                          style={styles.diningThumb}
                          resizeMode="cover"
                        />
                        <TouchableOpacity style={styles.diningMain} onPress={() => onPreviewRestaurant(res, site)}>
                          <Text style={styles.diningName} numberOfLines={1}>
                            {res.name}
                          </Text>
                          <View style={styles.diningMetaLine}>
                            <Star
                              size={11.5}
                              color={COLORS.amberStar}
                              fill={COLORS.amberStar}
                            />
                            <Text style={styles.diningRating}>
                              {(res.rating ?? 4.5).toFixed(1)}
                            </Text>
                            <Text style={[styles.diningMuted, { flexShrink: 1 }]}>
                              ({res.reviewCount ?? 0}) ·{' '}
                              <TripText place={res} interactive />
                            </Text>
                          </View>
                          <Text style={styles.diningSub} numberOfLines={1}>
                            {res.cuisine}
                            {priceDisplay ? ` · ${priceDisplay}` : ''}
                          </Text>
                          {Array.isArray(res.specialtyDishes) &&
                          res.specialtyDishes.length > 0 ? (
                            <Text style={styles.diningDishes} numberOfLines={1}>
                              {res.specialtyDishes.join(' · ')}
                            </Text>
                          ) : null}
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => onNavigateToRestaurant(res, site)}
                          style={styles.diningNavCircle}
                          activeOpacity={0.78}
                          accessibilityLabel={copy.navToDiningA11y}
                        >
                          <Navigation
                            size={15}
                            color={COLORS.accentDeep}
                            strokeWidth={2.1}
                          />
                        </TouchableOpacity>
                      </View>
                      {idx < topRestaurants.length - 1 && (
                        <View style={styles.hairlineIndented} />
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {/* TAB 3: TƯ LIỆU (Clean Magazine Gallery — Zero Repeated Hero!) */}
        {activeTab === 'media' && (
          <View style={styles.tabPane}>
            {safeGallery.length === 0 ? (
              <Text style={styles.emptyMessage}>{copy.emptyMedia}</Text>
            ) : (
              <View style={styles.mediaGallery}>
                {safeGallery.map((media) => {
                  const captionText =
                    media.caption?.[selectedLanguage] ||
                    media.caption?.vi ||
                    localized.name;
                  return (
                    <View key={media.id} style={styles.mediaItem}>
                      {media.type === 'video' ? (
                        renderVideoBlock(media)
                      ) : (
                        <TouchableOpacity
                          onPress={() =>
                            setLightboxMedia({
                              url: media.url,
                              caption: captionText,
                              source:
                                media.yearOrSource || copy.mediaFallbackSource,
                            })
                          }
                          activeOpacity={0.88}
                          style={styles.mediaImgWrap}
                        >
                          <Image
                            source={{ uri: media.url }}
                            style={styles.mediaImg}
                            resizeMode="cover"
                          />
                        </TouchableOpacity>
                      )}
                      <View style={styles.mediaCaptionBlock}>
                        <Text style={styles.mediaCaption}>{captionText}</Text>
                        <Text style={styles.mediaSource}>
                          {media.yearOrSource || copy.mediaFallbackSource}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {/* TAB 4: ĐÁNH GIÁ (Flat Apple Rating Summary + Reviews — Zero Repeated Hero!) */}
        {activeTab === 'reviews' && (
          <View style={styles.tabPane}>
            {/* Flat Rating Overview */}
            <View style={styles.ratingSummaryBar}>
              <Text style={styles.bigRatingNumber}>
                {safeRating.toFixed(1)}
              </Text>
              <View style={styles.ratingSummaryRight}>
                <View style={styles.starsRowCompact}>
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      size={14}
                      color={
                        s <= Math.round(safeRating)
                          ? COLORS.amberStar
                          : COLORS.borderStrong
                      }
                      fill={
                        s <= Math.round(safeRating)
                          ? COLORS.amberStar
                          : 'transparent'
                      }
                    />
                  ))}
                </View>
                <Text style={styles.ratingCountLabel}>
                  {copy.reviewsCount(totalDisplayedReviews)}
                </Text>
              </View>
            </View>

            {/* User's Own Check-in Review Pinned at Top */}
            {visitedRecord && (
              <View style={styles.myReviewStrip}>
                <View style={styles.reviewHeaderRow}>
                  <Text style={styles.myReviewBadge}>
                    {copy.yourReviewLabel}
                  </Text>
                  <Text style={styles.reviewDate}>
                    {new Date(visitedRecord.visitedAt).toLocaleDateString(
                      copy.dateLocale
                    )}
                  </Text>
                </View>
                <View style={styles.starsRowCompact}>
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      size={12}
                      color={
                        s <= (visitedRecord.userRating || 5)
                          ? COLORS.amberStar
                          : COLORS.borderStrong
                      }
                      fill={
                        s <= (visitedRecord.userRating || 5)
                          ? COLORS.amberStar
                          : 'transparent'
                      }
                    />
                  ))}
                </View>
                {visitedRecord.userNote ? (
                  <Text style={styles.reviewBody}>{visitedRecord.userNote}</Text>
                ) : null}
                {visitedRecord.photos?.some(
                  (p) => p.dataUrl && p.dataUrl !== site.coverImage
                ) && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.reviewPhotosRow}
                  >
                    {visitedRecord.photos
                      .filter((p) => p.dataUrl && p.dataUrl !== site.coverImage)
                      .map((p) => (
                        <TouchableOpacity
                          key={p.id}
                          activeOpacity={0.85}
                          onPress={() =>
                            setLightboxMedia({
                              url: p.dataUrl,
                              caption:
                                p.caption ||
                                visitedRecord.userNote ||
                                localized.name,
                              source: copy.yourReviewLabel,
                            })
                          }
                        >
                          <Image
                            source={{ uri: p.dataUrl }}
                            style={styles.reviewPhotoThumb}
                            resizeMode="cover"
                          />
                        </TouchableOpacity>
                      ))}
                  </ScrollView>
                )}
              </View>
            )}

            {/* Flat Community Reviews */}
            {isLoadingReviews ? (
              <View style={styles.loadingReviewsWrap}>
                <ActivityIndicator size="small" color={COLORS.accent} />
              </View>
            ) : visibleReviews.length === 0 && !visitedRecord ? (
              <Text style={styles.emptyMessage}>{copy.emptyReviews}</Text>
            ) : (
              <View style={styles.flatList}>
                {visibleReviews.map((review, idx) => (
                  <View key={review.id}>
                    <View style={styles.reviewItem}>
                      <View style={styles.reviewAuthorRow}>
                        {review.authorAvatarUrl ? (
                          <Image
                            source={{ uri: review.authorAvatarUrl }}
                            style={styles.reviewAvatarImg}
                          />
                        ) : (
                          <View style={styles.reviewAvatarCircle}>
                            <Text style={styles.reviewAvatarInitials}>
                              {getAuthorInitials(review.authorName)}
                            </Text>
                          </View>
                        )}
                        <View style={styles.reviewAuthorCol}>
                          <View style={styles.reviewNameLine}>
                            <Text
                              style={styles.reviewAuthorName}
                              numberOfLines={1}
                            >
                              {review.authorName}
                            </Text>
                            {review.source === 'cloud' && (
                              <ShieldCheck
                                size={12}
                                color={COLORS.accent}
                                strokeWidth={2.2}
                              />
                            )}
                          </View>
                          <View style={styles.reviewMetaSub}>
                            <View style={styles.starsRowCompact}>
                              {[1, 2, 3, 4, 5].map((star) => (
                                <Star
                                  key={star}
                                  size={11}
                                  color={
                                    star <= review.rating
                                      ? COLORS.amberStar
                                      : COLORS.borderStrong
                                  }
                                  fill={
                                    star <= review.rating
                                      ? COLORS.amberStar
                                      : 'transparent'
                                  }
                                />
                              ))}
                            </View>
                            <Text style={styles.reviewDate}>
                              {new Date(review.visitedAt).toLocaleDateString(
                                copy.dateLocale
                              )}
                            </Text>
                          </View>
                        </View>
                      </View>

                      {review.comment ? (
                        <Text style={styles.reviewBody}>{review.comment}</Text>
                      ) : null}

                      {review.photos.length > 0 && (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.reviewPhotosRow}
                        >
                          {review.photos.map((photo) => (
                            <TouchableOpacity
                              key={photo.id}
                              activeOpacity={0.85}
                              onPress={() =>
                                setLightboxMedia({
                                  url: photo.publicUrl,
                                  caption:
                                    photo.caption ||
                                    review.comment ||
                                    localized.name,
                                  source: `${copy.photoFromPrefix} ${review.authorName}`,
                                })
                              }
                            >
                              <Image
                                source={{ uri: photo.publicUrl }}
                                style={styles.reviewPhotoThumb}
                                resizeMode="cover"
                              />
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                      )}
                    </View>
                    {idx < visibleReviews.length - 1 && (
                      <View style={styles.hairline} />
                    )}
                  </View>
                ))}

                {communityReviews.length > 6 && (
                  <TouchableOpacity
                    onPress={() => setShowAllReviews((prev) => !prev)}
                    style={styles.moreReviewsBtn}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.moreReviewsText}>
                      {showAllReviews
                        ? copy.collapseReviews
                        : copy.showMoreReviews(communityReviews.length - 6)}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* Persistent Mini Audio Bar while browsing Dining / Media / Reviews */}
      {activeTab !== 'overview' && audioSnapshot.playState !== 'idle' && (
        <View style={styles.miniAudioWrap}>
          <View style={styles.miniAudioProgressTrack}>
            <View
              style={[
                styles.miniAudioProgressFill,
                { width: `${audioSnapshot.progressPercent}%` },
              ]}
            />
          </View>
          <View style={styles.miniAudioRow}>
            <TouchableOpacity
              activeOpacity={0.78}
              onPress={() => setActiveTab('overview')}
              style={styles.miniAudioLeft}
            >
              <Headphones size={15} color={COLORS.accentDeep} strokeWidth={2} />
              <Text style={styles.miniAudioText} numberOfLines={1}>
                {audioSnapshot.playState === 'playing'
                  ? copy.playingAudio
                  : copy.pausedAudio}{' '}
                · {formatAudioClock(audioSnapshot.currentSeconds)} /{' '}
                {formatAudioClock(audioSnapshot.durationSeconds)}
              </Text>
            </TouchableOpacity>

            <View style={styles.miniAudioControls}>
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => speechService.seekBySeconds(-10)}
                style={styles.miniAudioBtn}
              >
                <RotateCcw size={14} color={COLORS.ink} strokeWidth={2} />
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => {
                  if (audioSnapshot.playState === 'playing') {
                    speechService.pause();
                  } else {
                    speechService.resume();
                  }
                }}
                style={styles.miniAudioPlayBtn}
              >
                {audioSnapshot.playState === 'playing' ? (
                  <Pause
                    size={13}
                    color={COLORS.onAccent}
                    fill={COLORS.onAccent}
                  />
                ) : (
                  <Play
                    size={13}
                    color={COLORS.onAccent}
                    fill={COLORS.onAccent}
                    style={{ marginLeft: 1 }}
                  />
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Clean Sticky Bottom Bar */}
      <View
        style={[
          styles.footer,
          {
            paddingBottom: isDesktop
              ? 16
              : Math.max(insets.bottom, 12),
          },
        ]}
      >
        <TouchableOpacity
          onPress={() => onStartNavigation(site)}
          style={styles.footerPrimaryBtn}
          activeOpacity={0.85}
        >
          <Navigation size={15} color={COLORS.onAccent} strokeWidth={2.2} />
          <Text style={styles.footerPrimaryText}>{copy.directionsCta}</Text>
        </TouchableOpacity>

        {visitedRecord ? (
          <View style={styles.footerCheckedPill}>
            <Check size={15} color={COLORS.accentDeep} strokeWidth={2.4} />
            <Text style={styles.footerCheckedText} numberOfLines={1}>
              {copy.checkedInPrefix} · {(visitedRecord.userRating || 5).toFixed(1)}★
            </Text>
          </View>
        ) : (
          <TouchableOpacity
            onPress={() => onOpenPhotoCheckIn(site)}
            style={styles.footerSecondaryBtn}
            activeOpacity={0.8}
          >
            <Camera size={15} color={COLORS.ink} strokeWidth={2} />
            <Text style={styles.footerSecondaryText}>{copy.checkInCta}</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Fullscreen Image Lightbox */}
      {lightboxMedia && (
        <View style={styles.lightboxOverlay}>
          <View
            style={[
              styles.lightboxTopBar,
              {
                paddingTop:
                  Platform.OS === 'web' ? 16 : Math.max(insets.top, 12),
              },
            ]}
          >
            <Text style={styles.lightboxSource} numberOfLines={1}>
              {lightboxMedia.source}
            </Text>
            <TouchableOpacity
              onPress={() => setLightboxMedia(null)}
              style={styles.lightboxCloseBtn}
              activeOpacity={0.78}
            >
              <X size={18} color={COLORS.white} />
            </TouchableOpacity>
          </View>
          <Image
            source={{ uri: lightboxMedia.url }}
            style={styles.lightboxImg}
            resizeMode="contain"
          />
          <Text style={styles.lightboxCaption}>{lightboxMedia.caption}</Text>
        </View>
      )}
    </View>
  );

  const wrappedView = isDesktop ? (
    <View style={styles.desktopBackdrop}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={handleCloseModal}
        accessibilityLabel={copy.closeA11y}
      />
      {modalBody}
    </View>
  ) : (
    modalBody
  );

  if (Platform.OS === 'web') {
    return <View style={[styles.webFixedPortal, !visible && { display: 'none' }]}>{wrappedView}</View>;
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onBack}
      allowSwipeDismissal
    >
      {wrappedView}
    </Modal>
  );
};

const styles = StyleSheet.create({
  webFixedPortal: {
    position: 'fixed' as unknown as 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9998,
  },
  desktopBackdrop: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(15, 23, 20, 0.42)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
        } as object)
      : {}),
  },
  surfaceRoot: {
    flex: 1,
    backgroundColor: COLORS.surface,
    position: 'relative',
  },
  surfaceDesktop: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 'auto',
    width: '100%',
    maxWidth: 580,
    height: Platform.OS === 'web' ? ('88vh' as unknown as number) : '88%',
    maxHeight: 800,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHADOWS.floating,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 10,
    gap: 12,
  },
  headerTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: COLORS.ink,
  },
  headerSub: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabsOuter: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  tabsTrack: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 12,
    padding: 3,
    gap: 2,
  },
  tabPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7.5,
    paddingHorizontal: 4,
    borderRadius: 9,
  },
  tabPillActive: {
    backgroundColor: COLORS.surface,
    ...SHADOWS.card,
  },
  tabText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  tabTextActive: {
    color: COLORS.ink,
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 28,
  },
  tabPane: {
    gap: 16,
  },
  hiddenTab: {
    display: 'none',
  },
  // --- Tab 1: Editorial Overview ---
  heroPhotoWrap: {
    width: '100%',
    height: 204,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceMuted,
    position: 'relative',
  },
  heroPhoto: {
    width: '100%',
    height: '100%',
  },
  heroBadgeRow: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(15, 23, 20, 0.65)',
  },
  heroBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.white,
  },
  heroRatingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
  },
  heroRatingText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  editorialTitleBlock: {
    gap: 5,
  },
  editorialTitle: {
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 26,
    letterSpacing: -0.35,
    color: COLORS.ink,
  },
  quickFactsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexWrap: 'wrap',
  },
  quickFactText: {
    fontSize: 13,
    color: COLORS.inkSecondary,
    flexShrink: 1,
  },
  quickFactDot: {
    fontSize: 13,
    color: COLORS.inkMuted,
  },
  flatGroup: {
    borderTopWidth: 1,
    borderColor: COLORS.hairline,
    paddingTop: 12,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
  },
  infoRowTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 9,
  },
  infoLabel: {
    width: 82,
    fontSize: 13,
    color: COLORS.inkMuted,
  },
  infoValue: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.ink,
    textAlign: 'right',
  },
  infoValueWrap: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    color: COLORS.ink,
    textAlign: 'right',
  },
  hairline: {
    height: 1,
    backgroundColor: COLORS.hairline,
  },
  hairlineIndented: {
    height: 1,
    backgroundColor: COLORS.hairline,
    marginLeft: 76,
  },
  accordionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  accordionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  accordionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  accordionAction: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  accordionBody: {
    paddingTop: 10,
    gap: 12,
  },
  storyParagraph: {
    fontSize: 14,
    lineHeight: 21,
    color: COLORS.inkSecondary,
  },
  highlightsList: {
    gap: 8,
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  highlightDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: COLORS.accent,
    marginTop: 7.5,
  },
  highlightText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 20,
    color: COLORS.ink,
  },
  askRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 12,
  },
  askIconBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  askRowText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  // --- Tab 2: Flat Dining ---
  diningToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ratingPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  softPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
  },
  softPillActive: {
    backgroundColor: COLORS.accent,
  },
  softPillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  softPillTextActive: {
    color: COLORS.onAccent,
  },
  miniMapWrap: {
    borderRadius: 16,
    overflow: 'hidden',
  },
  flatList: {
    gap: 2,
  },
  diningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  diningThumb: {
    width: 64,
    height: 64,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceMuted,
  },
  diningMain: {
    flex: 1,
    minWidth: 0,
    gap: 2.5,
  },
  diningName: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  diningMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  diningRating: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  diningMuted: {
    fontSize: 12,
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  diningSub: {
    fontSize: 12.5,
    color: COLORS.inkSecondary,
  },
  diningDishes: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  diningNavCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyMessage: {
    fontSize: 13.5,
    lineHeight: 20,
    color: COLORS.inkMuted,
    textAlign: 'center',
    paddingVertical: 28,
  },
  // --- Tab 3: Clean Magazine Media Gallery ---
  mediaGallery: {
    gap: 20,
  },
  mediaItem: {
    gap: 8,
  },
  mediaImgWrap: {
    width: '100%',
    height: 220,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceMuted,
  },
  mediaImg: {
    width: '100%',
    height: '100%',
  },
  mediaCaptionBlock: {
    gap: 2,
    paddingHorizontal: 2,
  },
  mediaCaption: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
    color: COLORS.ink,
  },
  mediaSource: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  videoBox: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#141413',
  },
  webVideoWrap: {
    width: '100%',
    height: 210,
    backgroundColor: '#141413',
  },
  videoWebView: {
    width: '100%',
    height: 210,
    backgroundColor: '#141413',
  },
  videoPosterWrap: {
    width: '100%',
    height: 210,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  videoPosterImg: {
    width: '100%',
    height: '100%',
  },
  videoScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.25)',
  },
  videoPlayCircle: {
    position: 'absolute',
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(15, 23, 20, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoCornerBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
  },
  videoCornerBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.white,
  },
  externalVideoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    backgroundColor: COLORS.bg,
  },
  externalVideoText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  // --- Tab 4: Flat Reviews ---
  ratingSummaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  bigRatingNumber: {
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: -1,
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  ratingSummaryRight: {
    gap: 4,
  },
  starsRowCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  ratingCountLabel: {
    fontSize: 13,
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  myReviewStrip: {
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    padding: 13,
    gap: 6,
  },
  reviewHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  myReviewBadge: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  loadingReviewsWrap: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  reviewItem: {
    paddingVertical: 14,
    gap: 8,
  },
  reviewAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  reviewAvatarImg: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.surfaceMuted,
  },
  reviewAvatarCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewAvatarInitials: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  reviewAuthorCol: {
    flex: 1,
    gap: 2,
  },
  reviewNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  reviewAuthorName: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
  },
  reviewMetaSub: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  reviewDate: {
    fontSize: 12,
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  reviewBody: {
    fontSize: 14,
    lineHeight: 20.5,
    color: COLORS.inkSecondary,
  },
  reviewPhotosRow: {
    gap: 8,
    paddingTop: 2,
  },
  reviewPhotoThumb: {
    width: 72,
    height: 72,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceMuted,
  },
  moreReviewsBtn: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  moreReviewsText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  // --- Persistent Mini Audio Bar ---
  miniAudioWrap: {
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.bg,
  },
  miniAudioProgressTrack: {
    height: 2,
    backgroundColor: COLORS.border,
  },
  miniAudioProgressFill: {
    height: '100%',
    backgroundColor: COLORS.accent,
  },
  miniAudioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 9,
    gap: 10,
  },
  miniAudioLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  miniAudioText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  miniAudioControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  miniAudioBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniAudioPlayBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // --- Sticky Footer ---
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  footerPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 46,
    borderRadius: 14,
    backgroundColor: COLORS.accent,
  },
  footerPrimaryText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  footerSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 46,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceTint,
  },
  footerSecondaryText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  footerCheckedPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    borderRadius: 14,
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 10,
  },
  footerCheckedText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  // --- Fullscreen Lightbox ---
  lightboxOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#0B0F0E',
    zIndex: 100,
    justifyContent: 'space-between',
    paddingBottom: 24,
  },
  lightboxTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    gap: 12,
  },
  lightboxSource: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.82)',
  },
  lightboxCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxImg: {
    flex: 1,
    width: '100%',
    marginVertical: 12,
  },
  lightboxCaption: {
    paddingHorizontal: 20,
    fontSize: 13.5,
    lineHeight: 20,
    color: COLORS.white,
    textAlign: 'center',
  },
});
