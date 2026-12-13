import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  ArrowRight,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSun,
  Globe,
  Headphones,
  Map as MapIcon,
  MessageSquareText,
  Navigation,
  Route,
  ShieldCheck,
  Smartphone,
  Star,
  Sun,
  Trophy,
  User,
} from 'lucide-react-native';
import { Text } from './Typography';
import { BrandLogo } from './BrandLogo';
import { HeritageSite, SupportedLanguage } from '../types/heritage';
import { AuthSessionState } from '../services/authService';
import { WeatherSnapshot } from '../services/weatherService';
import {
  computeWebHomeStats,
  findNearestWebSite,
  selectFeaturedWebSites,
} from '../utils/webHomeUtils';
import { COLORS, SPACING } from '../theme';

export type WebHomeAppTarget = 'explore' | 'map' | 'journey' | 'ranking';

export interface WebHomePageProps {
  sites: HeritageSite[];
  selectedLanguage: SupportedLanguage;
  userLocation?: [number, number] | null;
  weather: WeatherSnapshot | null;
  authState: AuthSessionState;
  embeddedInShell?: boolean;
  onScrollProgressChange?: (ratio: number) => void;
  onEnterApp: (tab?: WebHomeAppTarget) => void;
  onSelectSite: (site: HeritageSite) => void;
  onOpenSmartTour: () => void;
  onOpenAiChat: () => void;
  onOpenAuth: () => void;
  onOpenWeather: () => void;
}

type RevealDirection = 'up' | 'down' | 'left' | 'right' | 'curtain' | 'curtain-h' | 'line';
type RevealDelay = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const CATEGORY_LABELS: Record<string, string> = {
  monument: 'DI TÍCH LỊCH SỬ',
  museum: 'BẢO TÀNG',
  temple: 'ĐỀN CHÙA',
  imperial: 'DINH THỰ',
  ancient_town: 'KHÔNG GIAN DI SẢN',
};

const HOW_IT_WORKS_STEPS = [
  {
    num: '01',
    tag: 'KHỞI HÀNH',
    title: 'Chọn điểm đến hoặc bật GPS',
    desc: 'Tìm nhanh di tích lịch sử, bảo tàng và quán ăn đặc sản bản địa quanh vị trí của bạn.',
  },
  {
    num: '02',
    tag: 'TRẢI NGHIỆM',
    title: 'Di chuyển 3D & Nghe thuyết minh',
    desc: 'Dẫn đường trực quan trên bản đồ 3D, tự động kể chuyện lịch sử bằng 5 ngôn ngữ khi đến gần.',
  },
  {
    num: '03',
    tag: 'LƯU GIỮ',
    title: 'Check-in ảnh & Lưu hành trình',
    desc: 'Chụp ảnh kỷ niệm, nhận diện công trình bằng AI, mở khóa 6 huy hiệu và đồng bộ Cloud.',
  },
];

function revealProps(
  direction: RevealDirection,
  delay: RevealDelay = 0
): Record<string, unknown> {
  if (Platform.OS !== 'web') return {};
  const dataSet: Record<string, string> = { digoReveal: direction };
  if (delay > 0) {
    dataSet.digoDelay = String(delay);
  }
  return { dataSet };
}

function webData(dataSet: Record<string, string>): Record<string, unknown> {
  if (Platform.OS !== 'web') return {};
  return { dataSet };
}

interface ArchButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'outline';
  compact?: boolean;
  iconLeft?: React.ReactNode;
  showArrow?: boolean;
  accessibilityLabel?: string;
}

const ArchButton: React.FC<ArchButtonProps> = ({
  label,
  onPress,
  variant = 'primary',
  compact = false,
  iconLeft,
  showArrow = true,
  accessibilityLabel,
}) => {
  const isPrimary = variant === 'primary';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      style={[
        styles.archBtnBase,
        isPrimary ? styles.archBtnPrimary : styles.archBtnOutline,
        compact && styles.archBtnCompact,
      ]}
      {...webData({ digoBtn: variant })}
    >
      {iconLeft ? <View style={styles.archBtnIconLeft}>{iconLeft}</View> : null}
      <Text
        style={[
          styles.archBtnText,
          isPrimary ? styles.archBtnTextPrimary : styles.archBtnTextOutline,
          compact && styles.archBtnTextCompact,
        ]}
      >
        {label}
      </Text>
      {showArrow && (
        <View style={styles.archBtnArrowWrap} {...webData({ digoArrow: 'true' })}>
          <ArrowRight
            size={compact ? 14 : 16}
            color={isPrimary ? COLORS.onAccent : COLORS.accentDeep}
            strokeWidth={2.2}
          />
        </View>
      )}
    </Pressable>
  );
};

export const WebHomePage: React.FC<WebHomePageProps> = ({
  sites,
  selectedLanguage,
  userLocation,
  weather,
  authState,
  embeddedInShell = false,
  onScrollProgressChange,
  onEnterApp,
  onSelectSite,
  onOpenSmartTour,
  onOpenAiChat,
  onOpenAuth,
  onOpenWeather,
}) => {
  const { width: viewportWidth } = useWindowDimensions();
  const isDesktop = viewportWidth >= 1040;
  const isTablet = viewportWidth >= 720 && viewportWidth < 1040;
  const isCompact = viewportWidth < 720;

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const [featuresY, setFeaturesY] = useState<number>(680);
  const [showcaseY, setShowcaseY] = useState<number>(1240);
  const [scrollProgress, setScrollProgress] = useState<number>(0);
  const [activeNav, setActiveNav] = useState<'home' | 'features' | 'showcase'>('home');

  const stats = useMemo(() => computeWebHomeStats(sites), [sites]);
  const featuredSites = useMemo(() => selectFeaturedWebSites(sites, 6), [sites]);
  const nearestSite = useMemo(
    () => findNearestWebSite(sites, userLocation),
    [sites, userLocation]
  );

  // Bidirectional Scroll-Triggered Reveal Observer on Web
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    if (typeof IntersectionObserver === 'undefined') {
      document.querySelectorAll('[data-digo-reveal]').forEach((el) => {
        el.setAttribute('data-digo-visible', 'true');
      });
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const target = entry.target as HTMLElement;
          if (entry.isIntersecting) {
            target.setAttribute('data-digo-visible', 'true');
          } else {
            // Re-arm animation once element fully leaves the viewport
            target.removeAttribute('data-digo-visible');
          }
        });
      },
      {
        root: null,
        rootMargin: '0px 0px -36px 0px',
        threshold: 0.05,
      }
    );

    const rafId = requestAnimationFrame(() => {
      const vh = window.innerHeight || 900;
      const elements = document.querySelectorAll('[data-digo-reveal]');
      elements.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < vh && rect.bottom > 0) {
          el.setAttribute('data-digo-visible', 'true');
        }
        observer.observe(el);
      });
    });

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [featuredSites.length, isDesktop, isTablet]);

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const maxScroll = Math.max(1, contentSize.height - layoutMeasurement.height);
    const ratio = Math.min(1, Math.max(0, contentOffset.y / maxScroll));
    setScrollProgress(ratio);
    onScrollProgressChange?.(ratio);

    if (contentOffset.y >= showcaseY - 220) {
      setActiveNav('showcase');
    } else if (contentOffset.y >= featuresY - 220) {
      setActiveNav('features');
    } else {
      setActiveNav('home');
    }
  };

  const scrollToY = (y: number) => {
    scrollRef.current?.scrollTo({ y: Math.max(0, y - 80), animated: true });
  };

  const handleFeaturesLayout = (e: LayoutChangeEvent) => {
    setFeaturesY(e.nativeEvent.layout.y);
  };

  const handleShowcaseLayout = (e: LayoutChangeEvent) => {
    setShowcaseY(e.nativeEvent.layout.y);
  };

  const featureCards = [
    {
      id: 'map',
      num: '01',
      icon: Navigation,
      eyebrow: 'BẢN ĐỒ 3D · ĐA PHƯƠNG TIỆN',
      title: 'Bản đồ 3D & Dẫn đường thông minh',
      desc: 'Khối kiến trúc 3D sống động, ánh sáng thay đổi theo giờ thực tế, chỉ đường chi tiết cho Đi bộ, Xe máy và Ô tô.',
      cta: 'Mở bản đồ 3D',
      onPress: () => onEnterApp('map'),
    },
    {
      id: 'audio',
      num: '02',
      icon: Headphones,
      eyebrow: 'AUDIO AI · 5 NGÔN NGỮ',
      title: 'Thuyết minh âm thanh tự động',
      desc: 'Tự động phát thuyết minh khi bạn đến gần di tích dưới 150m với giọng đọc tự nhiên Nam/Nữ và văn bản đồng bộ.',
      cta: 'Khám phá di tích',
      onPress: () => onEnterApp('explore'),
    },
    {
      id: 'ai',
      num: '03',
      icon: Route,
      eyebrow: 'LỊCH TRÌNH 2-OPT · TRỢ LÝ RAG',
      title: 'Lập lịch trình & Hỏi đáp tư liệu',
      desc: 'Tối ưu tuyến tham quan theo quỹ thời gian và thời tiết trực tiếp, đồng thời giải đáp kiến trúc & ẩm thực ngay tức thì.',
      cta: 'Lập lịch trình ngay',
      onPress: onOpenSmartTour,
    },
    {
      id: 'journey',
      num: '04',
      icon: Trophy,
      eyebrow: 'HỘ CHIẾU DI SẢN · CLOUD SYNC',
      title: 'Nhật ký hành trình & Bảng xếp hạng',
      desc: 'Check-in lưu ảnh kỷ niệm, nhận diện công trình bằng AI Vision, thu thập 6 huy hiệu thành tựu và đua top cộng đồng.',
      cta: 'Xem hành trình',
      onPress: () => onEnterApp('journey'),
    },
  ];

  const featureGridColumns = isDesktop ? 4 : isTablet ? 2 : 1;
  const showcaseColumns = isDesktop ? 3 : isTablet ? 2 : 1;

  return (
    <View style={styles.pageRoot}>
      {/* SECTION 1: STICKY SHARP ARCHITECTURAL NAVBAR (hidden when hosted inside WebAppShell) */}
      {!embeddedInShell && (
      <View style={styles.navbar}>
        <View style={styles.navbarInner}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => scrollToY(0)}
            accessibilityRole="button"
            accessibilityLabel="Về đầu trang chủ DiGo"
          >
            <BrandLogo variant="lockup" size={isCompact ? 38 : 44} />
          </TouchableOpacity>

          {isDesktop && (
            <View style={styles.navLinksRow}>
              <Pressable
                onPress={() => scrollToY(0)}
                style={styles.navLinkItem}
                {...webData({
                  digoLink: 'true',
                  digoActive: activeNav === 'home' ? 'true' : 'false',
                })}
              >
                <Text
                  style={[
                    styles.navLinkText,
                    activeNav === 'home' && styles.navLinkTextActive,
                  ]}
                >
                  Trang chủ
                </Text>
              </Pressable>

              <Pressable
                onPress={() => onEnterApp('explore')}
                style={styles.navLinkItem}
                {...webData({ digoLink: 'true' })}
              >
                <Text style={styles.navLinkText}>Khám phá</Text>
              </Pressable>

              <Pressable
                onPress={() => onEnterApp('map')}
                style={styles.navLinkItem}
                {...webData({ digoLink: 'true' })}
              >
                <Text style={styles.navLinkText}>Bản đồ 3D</Text>
              </Pressable>

              <Pressable
                onPress={() => scrollToY(featuresY)}
                style={styles.navLinkItem}
                {...webData({
                  digoLink: 'true',
                  digoActive: activeNav === 'features' ? 'true' : 'false',
                })}
              >
                <Text
                  style={[
                    styles.navLinkText,
                    activeNav === 'features' && styles.navLinkTextActive,
                  ]}
                >
                  Tính năng
                </Text>
              </Pressable>

              <Pressable
                onPress={() => scrollToY(showcaseY)}
                style={styles.navLinkItem}
                {...webData({
                  digoLink: 'true',
                  digoActive: activeNav === 'showcase' ? 'true' : 'false',
                })}
              >
                <Text
                  style={[
                    styles.navLinkText,
                    activeNav === 'showcase' && styles.navLinkTextActive,
                  ]}
                >
                  Di tích nổi bật
                </Text>
              </Pressable>
            </View>
          )}

          <View style={styles.navRightActions}>
            {!isCompact && (
              <Pressable
                onPress={onOpenWeather}
                style={styles.navWeatherChip}
                accessibilityLabel="Xem thời tiết trực tiếp tại TP.HCM"
                {...webData({ digoBtn: 'outline' })}
              >
                {weather?.conditionKind === 'sunny' ? (
                  <Sun size={14} color={COLORS.amberStar} strokeWidth={2} />
                ) : weather?.conditionKind === 'cloudy' ? (
                  <Cloud size={14} color={COLORS.inkSecondary} strokeWidth={2} />
                ) : weather?.conditionKind === 'rain' ? (
                  <CloudRain size={14} color={COLORS.gpsBlue} strokeWidth={2} />
                ) : weather?.conditionKind === 'storm' ? (
                  <CloudLightning
                    size={14}
                    color={COLORS.accentDeep}
                    strokeWidth={2}
                  />
                ) : (
                  <CloudSun size={14} color={COLORS.amberStar} strokeWidth={2} />
                )}
                <Text style={styles.navWeatherText}>
                  {weather ? `${weather.temperatureC}°C` : 'TP.HCM'}
                </Text>
              </Pressable>
            )}

            <Pressable
              onPress={onOpenAuth}
              style={styles.navAuthBtn}
              accessibilityLabel="Đăng nhập hoặc quản lý tài khoản"
              {...webData({ digoBtn: 'outline' })}
            >
              <User size={14} color={COLORS.accentDeep} strokeWidth={2} />
              <Text style={styles.navAuthText} numberOfLines={1}>
                {authState.isAuthenticated && authState.profile
                  ? authState.profile.display_name
                  : 'Đăng nhập'}
              </Text>
            </Pressable>

            <ArchButton
              label={isCompact ? 'Vào app' : 'Vào ứng dụng'}
              onPress={() => onEnterApp('explore')}
              variant="primary"
              compact
            />
          </View>
        </View>

        {/* Live Scroll Reading Progress Hairline */}
        <View style={styles.scrollProgressTrack}>
          <View
            style={[
              styles.scrollProgressFill,
              { width: `${Math.round(scrollProgress * 100)}%` as `${number}%` },
            ]}
          />
        </View>
      </View>
      )}

      {/* MAIN SCROLLABLE EDITORIAL CONTENT */}
      <ScrollView
        ref={scrollRef}
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
      >
        {/* SECTION 2: SEAMLESS FULL-BLEED HERO (NEAREST HERITAGE BACKDROP + CONTINUOUS LOGO DRAWING) */}
        <View style={styles.heroBand}>
          {/* Full-bleed blurred photo of the nearest heritage site under both left text & right logo */}
          {nearestSite ? (
            <View
              style={styles.heroFullBackdrop}
              pointerEvents="none"
              {...webData({ digoHeroBackdrop: 'true' })}
            >
              <Image
                source={{ uri: nearestSite.coverImage }}
                style={styles.heroFullBackdropImg}
                resizeMode="cover"
              />
            </View>
          ) : null}

          {/* Seamless luminous ivory gradient veil — crisp under left typography, translucent behind right logo */}
          <View
            style={styles.heroFullVeil}
            pointerEvents="none"
            {...webData({ digoHeroVeil: 'true' })}
          />

          <View
            style={[
              styles.container,
              styles.heroContentLayer,
              isDesktop ? styles.heroSplitRow : styles.heroSplitCol,
            ]}
          >
            {/* LEFT COLUMN: TYPOGRAPHY + CTAS + ARCHITECTURAL STATS GRID */}
            <View style={[styles.heroLeftCol, isDesktop && styles.heroLeftColDesktop]}>
              <View style={styles.heroEyebrowBar} {...revealProps('left', 0)}>
                <View style={styles.heroEyebrowAccent} />
                <Text style={styles.heroEyebrowText}>
                  HƯỚNG DẪN VIÊN DI SẢN THÔNG MINH · OFFLINE-FIRST
                </Text>
              </View>

              <View {...revealProps('up', 1)}>
                <Text
                  style={[
                    styles.heroHeadline,
                    isDesktop
                      ? styles.heroHeadlineDesktop
                      : isTablet
                        ? styles.heroHeadlineTablet
                        : styles.heroHeadlineCompact,
                  ]}
                >
                  Chạm vào lịch sử, bước qua từng{' '}
                  <Text style={styles.heroHeadlineAccent}>công trình di sản Việt.</Text>
                </Text>
              </View>

              <View {...revealProps('up', 2)}>
                <Text style={styles.heroSubtitle}>
                  DiGo kết hợp bản đồ kiến trúc 3D sống động, thuyết minh âm thanh AI 5 ngôn ngữ,
                  gợi ý ẩm thực bản địa và trợ lý lập lịch trình thông minh theo thời tiết thực tế.
                </Text>
              </View>

              <View
                style={[styles.heroCtaRow, isCompact && styles.heroCtaRowCompact]}
                {...revealProps('up', 3)}
              >
                <ArchButton
                  label="Bắt đầu khám phá"
                  onPress={() => onEnterApp('explore')}
                  variant="primary"
                />

                <ArchButton
                  label="Mở bản đồ 3D"
                  onPress={() => onEnterApp('map')}
                  variant="outline"
                  iconLeft={<MapIcon size={16} color={COLORS.accentDeep} strokeWidth={2} />}
                />
              </View>

              {/* ARCHITECTURAL LIVE STATS GRID (SHARP 1PX CELLS) */}
              <View style={[styles.statsGrid, isCompact && styles.statsGridCompact]}>
                <View style={styles.statCell} {...revealProps('up', 1)}>
                  <Text style={styles.statValue}>{stats.totalSites}+</Text>
                  <Text style={styles.statLabel}>Di tích & bảo tàng</Text>
                </View>
                <View style={styles.statCell} {...revealProps('up', 2)}>
                  <Text style={styles.statValue}>{stats.totalRestaurants}+</Text>
                  <Text style={styles.statLabel}>Quán ngon bản địa</Text>
                </View>
                <View style={styles.statCell} {...revealProps('up', 3)}>
                  <Text style={styles.statValue}>5</Text>
                  <Text style={styles.statLabel}>Ngôn ngữ thuyết minh</Text>
                </View>
                <View style={[styles.statCell, styles.statCellLast]} {...revealProps('up', 4)}>
                  <Text style={styles.statValue}>100%</Text>
                  <Text style={styles.statLabel}>Hoạt động Offline</Text>
                </View>
              </View>
            </View>

            {/* RIGHT COLUMN: PURE BORDERLESS CONTINUOUS DIGO LOGO-DRAWING CENTERPIECE */}
            <View
              style={[styles.heroRightCol, isDesktop && styles.heroRightColDesktop]}
              {...webData({ digoLogoStage: 'true' })}
            >
              <View style={styles.logoFloatingCenter}>
                {Platform.OS === 'web' ? (
                  <svg
                    viewBox="0 0 240 236"
                    width={isDesktop ? 268 : 210}
                    height={isDesktop ? 262 : 206}
                    fill="none"
                    aria-label="Biểu tượng DiGo đang tự động vẽ nét liên tục"
                  >
                    {/* Subtle Architectural Guide Ring */}
                    <circle
                      cx="120"
                      cy="120"
                      r="106"
                      stroke="#166E53"
                      strokeOpacity="0.24"
                      strokeWidth="1.2"
                      strokeDasharray="4 7"
                      className="digo-guide-ring"
                    />

                    {/* Stroke 1: Left Conical Hat (Nón Lá) Brim — Emerald */}
                    <path
                      d="M 120 34 L 46 102 C 36 112 44 128 76 135"
                      stroke="#166E53"
                      strokeWidth="8.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="digo-stroke digo-stroke-1"
                    />

                    {/* Stroke 2: Right Conical Hat Brim — Terracotta Orange */}
                    <path
                      d="M 120 34 L 194 102 C 204 112 196 128 164 135"
                      stroke="#EA580C"
                      strokeWidth="8.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="digo-stroke digo-stroke-2"
                    />

                    {/* Stroke 3: Sunlit Conical Hat Ribs — Terracotta Orange */}
                    <path
                      d="M 120 40 L 89 92 M 120 40 L 151 92"
                      stroke="#EA580C"
                      strokeWidth="4.8"
                      strokeLinecap="round"
                      className="digo-stroke digo-stroke-3"
                    />

                    {/* Stroke 4: Architectural Letter D — Deep Emerald */}
                    <path
                      d="M 84 102 L 84 166 M 66 102 C 140 90 178 112 175 154 C 172 192 140 206 108 202"
                      stroke="#166E53"
                      strokeWidth="12.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="digo-stroke digo-stroke-4"
                    />

                    {/* Stroke 5: Heritage River / Path Edge — Emerald */}
                    <path
                      d="M 58 204 C 58 176 96 174 114 162 C 128 152 126 140 104 136"
                      stroke="#166E53"
                      strokeWidth="6.5"
                      strokeLinecap="round"
                      className="digo-stroke digo-stroke-5"
                    />

                    {/* Stroke 6: Sunlit Golden Heritage Path — Amber Gold */}
                    <path
                      d="M 86 206 C 90 184 126 180 138 164 C 148 150 138 138 108 135"
                      stroke="#D99B26"
                      strokeWidth="9.5"
                      strokeLinecap="round"
                      className="digo-stroke digo-stroke-6"
                    />
                  </svg>
                ) : null}

                <View style={styles.logoStageWordmarkWrap}>
                  <Text style={styles.logoStageWordmark}>DiGo</Text>
                  <View style={styles.logoStageSubtitleRow}>
                    <View style={styles.logoStageSubtitleRule} />
                    <Text style={styles.logoStageSubtitle}>KHÁM PHÁ DI SẢN VIỆT</Text>
                    <View style={styles.logoStageSubtitleRule} />
                  </View>
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* ANIMATED ARCHITECTURAL RULE 01 */}
        <View style={styles.container}>
          <View style={styles.sectionDividerRule} {...revealProps('line', 0)} />
        </View>

        {/* SECTION 3: 4 CORE FEATURE PILLARS (ARCHITECTURAL GRID) */}
        <View style={styles.sectionBlock} onLayout={handleFeaturesLayout}>
          <View style={styles.container}>
            <View
              style={[styles.sectionHeaderSplit, isCompact && styles.sectionHeaderSplitCompact]}
            >
              <View style={styles.sectionHeaderMain} {...revealProps('left', 0)}>
                <Text style={styles.sectionEyebrow}>01 / TRẢI NGHIỆM TRỌN VẸN</Text>
                <Text style={styles.sectionTitle}>
                  Mọi công cụ cho hành trình khám phá di sản trong một nền tảng
                </Text>
              </View>
              <View style={styles.sectionHeaderAside} {...revealProps('right', 1)}>
                <Text style={styles.sectionLead}>
                  Từ bản đồ 3D thời gian thực đến thuyết minh tự động và hộ chiếu check-in — mọi
                  tính năng hoạt động mượt mà ngay trên trình duyệt lẫn điện thoại.
                </Text>
              </View>
            </View>

            <View style={styles.gridRow}>
              {featureCards.map((item, idx) => {
                const IconComp = item.icon;
                const widthPercent =
                  featureGridColumns === 4
                    ? '25%'
                    : featureGridColumns === 2
                      ? '50%'
                      : '100%';
                const dir: RevealDirection =
                  idx === 0 ? 'left' : idx === featureCards.length - 1 ? 'right' : 'up';
                const delay = ((idx % 4) + 1) as RevealDelay;
                return (
                  <View
                    key={item.id}
                    style={[styles.gridItem, { width: widthPercent }]}
                    {...revealProps(dir, delay)}
                  >
                    <Pressable
                      onPress={item.onPress}
                      style={styles.featureCard}
                      {...webData({ digoArchCard: 'true' })}
                    >
                      <View style={styles.featureCardTopRow}>
                        <View style={styles.featureIconSquare}>
                          <IconComp size={20} color={COLORS.accentDeep} strokeWidth={2} />
                        </View>
                        <Text style={styles.featureIndexNum}>{item.num}</Text>
                      </View>
                      <Text style={styles.featureEyebrow}>{item.eyebrow}</Text>
                      <Text style={styles.featureTitle}>{item.title}</Text>
                      <Text style={styles.featureDesc}>{item.desc}</Text>
                      <View style={styles.featureCtaBar}>
                        <Text style={styles.featureCtaText}>{item.cta}</Text>
                        <View {...webData({ digoArrow: 'true' })}>
                          <ArrowRight size={15} color={COLORS.accent} strokeWidth={2.2} />
                        </View>
                      </View>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>
        </View>

        {/* ANIMATED ARCHITECTURAL RULE 02 */}
        <View style={styles.container}>
          <View style={styles.sectionDividerRule} {...revealProps('line', 0)} />
        </View>

        {/* SECTION 4: INTERACTIVE FEATURED HERITAGE SHOWCASE */}
        <View style={styles.sectionBlock} onLayout={handleShowcaseLayout}>
          <View style={styles.container}>
            <View
              style={[styles.sectionHeaderSplit, isCompact && styles.sectionHeaderSplitCompact]}
            >
              <View style={styles.sectionHeaderMain} {...revealProps('left', 0)}>
                <Text style={styles.sectionEyebrow}>02 / BỘ SƯU TẬP DI TÍCH TIÊU BIỂU</Text>
                <Text style={styles.sectionTitle}>
                  Những điểm đến văn hóa & kiến trúc không thể bỏ lỡ
                </Text>
              </View>
              <View {...revealProps('right', 1)}>
                <ArchButton
                  label={`Xem tất cả ${stats.totalSites} di tích`}
                  onPress={() => onEnterApp('explore')}
                  variant="outline"
                  compact
                />
              </View>
            </View>

            <View style={styles.gridRow}>
              {featuredSites.map((site, idx) => {
                const tr = site.translations[selectedLanguage] || site.translations.vi;
                const categoryLabel =
                  CATEGORY_LABELS[site.category] || 'DI TÍCH VĂN HÓA';
                const widthPercent =
                  showcaseColumns === 3
                    ? '33.3333%'
                    : showcaseColumns === 2
                      ? '50%'
                      : '100%';
                const colPos = idx % 3;
                const dir: RevealDirection =
                  colPos === 0 ? 'left' : colPos === 1 ? 'up' : 'right';
                const delay = ((colPos + 1) as RevealDelay);
                return (
                  <View
                    key={site.id}
                    style={[styles.gridItem, { width: widthPercent }]}
                    {...revealProps(dir, delay)}
                  >
                    <Pressable
                      onPress={() => onSelectSite(site)}
                      style={styles.showcaseCard}
                      accessibilityRole="button"
                      accessibilityLabel={`Xem chi tiết ${tr.name}`}
                      {...webData({ digoArchCard: 'true' })}
                    >
                      <View
                        style={styles.showcaseMediaWrap}
                        {...webData({ digoMedia: 'true' })}
                      >
                        <Image
                          source={{ uri: site.coverImage }}
                          style={styles.showcaseImage}
                          resizeMode="cover"
                        />
                        <View style={styles.showcaseCategoryTag}>
                          <Text style={styles.showcaseCategoryText}>{categoryLabel}</Text>
                        </View>
                        <View style={styles.showcaseRatingTag}>
                          <Star
                            size={12}
                            color={COLORS.amberStar}
                            fill={COLORS.amberStar}
                            strokeWidth={1.8}
                          />
                          <Text style={styles.showcaseRatingText}>
                            {site.rating.toFixed(1)}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.showcaseBody}>
                        <Text style={styles.showcaseMeta} numberOfLines={1}>
                          {site.city}
                        </Text>
                        <Text style={styles.showcaseTitle} numberOfLines={1}>
                          {tr.name}
                        </Text>
                        <Text style={styles.showcaseDesc} numberOfLines={2}>
                          {tr.shortSummary}
                        </Text>

                        <View style={styles.showcaseFooter}>
                          <Text style={styles.showcaseExploreText}>Khám phá chi tiết</Text>
                          <View {...webData({ digoArrow: 'true' })}>
                            <ArrowRight size={15} color={COLORS.accent} strokeWidth={2.2} />
                          </View>
                        </View>
                      </View>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>
        </View>

        {/* SECTION 5: 3-STEP EXPERIENCE (SHARP EDITORIAL BAND) */}
        <View style={styles.stepsSectionBand}>
          <View style={styles.container}>
            <View style={styles.stepsHeader} {...revealProps('up', 0)}>
              <Text style={styles.sectionEyebrow}>03 / QUY TRÌNH TRẢI NGHIỆM</Text>
              <Text style={styles.sectionTitle}>3 bước đơn giản cùng DiGo</Text>
            </View>

            <View style={[styles.stepsGrid, isCompact && styles.stepsGridCompact]}>
              {HOW_IT_WORKS_STEPS.map((step, idx) => {
                const dir: RevealDirection =
                  idx === 0 ? 'left' : idx === 1 ? 'up' : 'right';
                const delay = ((idx + 1) as RevealDelay);
                return (
                  <View
                    key={step.num}
                    style={[
                      styles.stepCell,
                      idx > 0 && !isCompact && styles.stepCellBorderLeft,
                      idx > 0 && isCompact && styles.stepCellBorderTop,
                    ]}
                    {...revealProps(dir, delay)}
                  >
                    <View style={styles.stepTopLine}>
                      <Text style={styles.stepNumber}>{step.num}</Text>
                      <Text style={styles.stepTag}>{step.tag}</Text>
                    </View>
                    <Text style={styles.stepTitle}>{step.title}</Text>
                    <Text style={styles.stepDesc}>{step.desc}</Text>
                  </View>
                );
              })}
            </View>
          </View>
        </View>

        {/* SECTION 6: SHARP ARCHITECTURAL CTA BANNER */}
        <View style={styles.sectionBlock}>
          <View style={styles.container}>
            <View style={[styles.ctaBanner, isCompact && styles.ctaBannerCompact]}>
              <View style={styles.ctaBannerTextCol} {...revealProps('left', 0)}>
                <Text style={styles.ctaBannerEyebrow}>BẮT ĐẦU HÀNH TRÌNH NGAY HÔM NAY</Text>
                <Text style={styles.ctaBannerTitle}>
                  Sẵn sàng khám phá di sản văn hóa Việt Nam theo cách hoàn toàn mới?
                </Text>
                <Text style={styles.ctaBannerDesc}>
                  Mở ứng dụng trực tiếp trên trình duyệt hoặc dùng trợ lý AI lập lịch trình tham
                  quan phù hợp với thời tiết và quỹ thời gian của bạn.
                </Text>
              </View>

              <View
                style={[styles.ctaBannerActions, isCompact && styles.ctaBannerActionsCompact]}
                {...revealProps('right', 1)}
              >
                <ArchButton
                  label="Khám phá ngay"
                  onPress={() => onEnterApp('explore')}
                  variant="primary"
                />
                <ArchButton
                  label="Lập lịch trình thông minh"
                  onPress={onOpenSmartTour}
                  variant="outline"
                  iconLeft={<Route size={16} color={COLORS.accentDeep} strokeWidth={2} />}
                />
                <ArchButton
                  label="Hỏi trợ lý AI"
                  onPress={onOpenAiChat}
                  variant="outline"
                  iconLeft={
                    <MessageSquareText size={16} color={COLORS.accentDeep} strokeWidth={2} />
                  }
                />
              </View>
            </View>
          </View>
        </View>

        {/* FOOTER (SHARP 3-COLUMN ARCHITECTURAL FOOTER) */}
        <View style={styles.footerWrap}>
          <View style={styles.container}>
            <View style={[styles.footerGrid, isCompact && styles.footerGridCompact]}>
              <View style={styles.footerColBrand} {...revealProps('up', 1)}>
                <BrandLogo variant="lockup" size={44} />
                <Text style={styles.footerBrandDesc}>
                  Nền tảng hướng dẫn viên di sản thông minh chuẩn Offline-First, kết hợp bản đồ 3D,
                  thuyết minh âm thanh đa ngôn ngữ và trợ lý lịch trình AI.
                </Text>
              </View>

              <View style={styles.footerCol} {...revealProps('up', 2)}>
                <Text style={styles.footerColTitle}>KHÁM PHÁ NHANH</Text>
                <Pressable
                  onPress={() => onEnterApp('explore')}
                  style={styles.footerLinkBtn}
                  {...webData({ digoLink: 'true' })}
                >
                  <Text style={styles.footerLinkText}>Danh sách di tích ({stats.totalSites})</Text>
                </Pressable>
                <Pressable
                  onPress={() => onEnterApp('map')}
                  style={styles.footerLinkBtn}
                  {...webData({ digoLink: 'true' })}
                >
                  <Text style={styles.footerLinkText}>Bản đồ 3D & Dẫn đường</Text>
                </Pressable>
                <Pressable
                  onPress={() => onEnterApp('journey')}
                  style={styles.footerLinkBtn}
                  {...webData({ digoLink: 'true' })}
                >
                  <Text style={styles.footerLinkText}>Hộ chiếu hành trình</Text>
                </Pressable>
                <Pressable
                  onPress={() => onEnterApp('ranking')}
                  style={styles.footerLinkBtn}
                  {...webData({ digoLink: 'true' })}
                >
                  <Text style={styles.footerLinkText}>Bảng xếp hạng cộng đồng</Text>
                </Pressable>
              </View>

              <View style={styles.footerCol} {...revealProps('up', 3)}>
                <Text style={styles.footerColTitle}>ĐA NỀN TẢNG & CÔNG NGHỆ</Text>
                <View style={styles.footerBadgeRow}>
                  <Globe size={14} color={COLORS.accent} strokeWidth={2} />
                  <Text style={styles.footerMetaText}>Web App trực tuyến · 5 ngôn ngữ</Text>
                </View>
                <View style={styles.footerBadgeRow}>
                  <Smartphone size={14} color={COLORS.accent} strokeWidth={2} />
                  <Text style={styles.footerMetaText}>Ứng dụng iOS & Android (Expo)</Text>
                </View>
                <View style={styles.footerBadgeRow}>
                  <ShieldCheck size={14} color={COLORS.accent} strokeWidth={2} />
                  <Text style={styles.footerMetaText}>Hoạt động Offline-First & Cloud Sync</Text>
                </View>
              </View>
            </View>

            <View style={styles.footerBottomBar}>
              <Text style={styles.footerCopyright}>
                © {new Date().getFullYear()} DiGo — Khám phá di sản Việt.
              </Text>
              <Text style={styles.footerCopyright}>
                Kiến trúc · Lịch sử · Ẩm thực bản địa
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  pageRoot: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  container: {
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
    paddingHorizontal: SPACING.xl,
  },

  // ===== SHARP ARCHITECTURAL BUTTONS (0px) =====
  archBtnBase: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: 0,
    borderWidth: 1,
  },
  archBtnCompact: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },
  archBtnPrimary: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  archBtnOutline: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.accentBorder,
  },
  archBtnIconLeft: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  archBtnArrowWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  archBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  archBtnTextCompact: {
    fontSize: 12.5,
  },
  archBtnTextPrimary: {
    color: COLORS.onAccent,
  },
  archBtnTextOutline: {
    color: COLORS.accentDeep,
  },

  // ===== NAVBAR =====
  navbar: {
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    zIndex: 50,
  },
  navbarInner: {
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
    paddingHorizontal: SPACING.xl,
    height: 72,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  scrollProgressTrack: {
    width: '100%',
    height: 2,
    backgroundColor: 'transparent',
  },
  scrollProgressFill: {
    height: 2,
    backgroundColor: COLORS.accent,
  },
  navLinksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 28,
  },
  navLinkItem: {
    paddingVertical: 8,
    position: 'relative',
  },
  navLinkText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
    letterSpacing: 0.2,
  },
  navLinkTextActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  navRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  navWeatherChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 0,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  navWeatherText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  navAuthBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 0,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    maxWidth: 165,
  },
  navAuthText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },

  // ===== SCROLLVIEW =====
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 0,
  },

  // ===== SEAMLESS FULL-BLEED HERO =====
  heroBand: {
    paddingTop: 58,
    paddingBottom: 68,
    backgroundColor: COLORS.bg,
    position: 'relative',
    overflow: 'hidden',
  },
  heroFullBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  heroFullBackdropImg: {
    width: '100%',
    height: '100%',
  },
  heroFullVeil: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  heroContentLayer: {
    position: 'relative',
    zIndex: 2,
  },
  heroSplitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 48,
  },
  heroSplitCol: {
    flexDirection: 'column',
    gap: 36,
  },
  heroLeftCol: {
    width: '100%',
  },
  heroLeftColDesktop: {
    flex: 1.15,
  },
  heroRightCol: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroRightColDesktop: {
    flex: 0.85,
  },
  heroEyebrowBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: 0,
    marginBottom: 22,
  },
  heroEyebrowAccent: {
    width: 14,
    height: 2,
    backgroundColor: COLORS.accent,
  },
  heroEyebrowText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
    letterSpacing: 1.2,
  },
  heroHeadline: {
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -1.0,
    marginBottom: 20,
  },
  heroHeadlineDesktop: {
    fontSize: 48,
    lineHeight: 56,
  },
  heroHeadlineTablet: {
    fontSize: 40,
    lineHeight: 48,
  },
  heroHeadlineCompact: {
    fontSize: 32,
    lineHeight: 40,
  },
  heroHeadlineAccent: {
    color: COLORS.accent,
  },
  heroSubtitle: {
    fontSize: 16,
    lineHeight: 27,
    color: COLORS.inkSecondary,
    marginBottom: 30,
    maxWidth: 560,
  },
  heroCtaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 36,
  },
  heroCtaRowCompact: {
    alignItems: 'stretch',
  },

  // Architectural Stats Grid (Sharp 1px Cells)
  statsGrid: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 0,
  },
  statsGridCompact: {
    flexWrap: 'wrap',
  },
  statCell: {
    flex: 1,
    minWidth: 115,
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRightWidth: 1,
    borderRightColor: COLORS.border,
  },
  statCellLast: {
    borderRightWidth: 0,
  },
  statValue: {
    fontSize: 24,
    fontWeight: '800',
    color: COLORS.accentDeep,
    letterSpacing: -0.5,
  },
  statLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
    marginTop: 4,
  },

  // ===== BORDERLESS FLOATING LOGO-DRAWING CENTERPIECE =====
  logoFloatingCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  logoStageWordmarkWrap: {
    alignItems: 'center',
    marginTop: 10,
  },
  logoStageWordmark: {
    fontSize: 34,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: 1.2,
    lineHeight: 38,
  },
  logoStageSubtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
  },
  logoStageSubtitleRule: {
    width: 22,
    height: 1.5,
    backgroundColor: COLORS.accent,
  },
  logoStageSubtitle: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
    letterSpacing: 2.0,
  },

  // ===== ARCHITECTURAL DIVIDERS & SECTIONS =====
  sectionDividerRule: {
    width: '100%',
    height: 1,
    backgroundColor: COLORS.border,
  },
  sectionBlock: {
    paddingVertical: 56,
  },
  sectionHeaderSplit: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 28,
    marginBottom: 32,
  },
  sectionHeaderSplitCompact: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 16,
  },
  sectionHeaderMain: {
    flex: 1.2,
  },
  sectionHeaderAside: {
    flex: 0.9,
  },
  sectionEyebrow: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
    letterSpacing: 1.4,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 30,
    lineHeight: 38,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.6,
  },
  sectionLead: {
    fontSize: 14.5,
    lineHeight: 24,
    color: COLORS.inkSecondary,
  },

  // ===== GRID =====
  gridRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -8,
  },
  gridItem: {
    paddingHorizontal: 8,
    marginBottom: 16,
  },

  // ===== FEATURE CARDS (SHARP 0px) =====
  featureCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 0,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 24,
    justifyContent: 'space-between',
    minHeight: 278,
  },
  featureCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  featureIconSquare: {
    width: 44,
    height: 44,
    borderRadius: 0,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureIndexNum: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.accentBorder,
    letterSpacing: -0.5,
  },
  featureEyebrow: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
    letterSpacing: 1.0,
    marginBottom: 8,
  },
  featureTitle: {
    fontSize: 17.5,
    lineHeight: 24,
    fontWeight: '700',
    color: COLORS.ink,
    marginBottom: 10,
  },
  featureDesc: {
    fontSize: 13.5,
    lineHeight: 21,
    color: COLORS.inkSecondary,
    marginBottom: 20,
    flex: 1,
  },
  featureCtaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  featureCtaText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accent,
  },

  // ===== SHOWCASE CARDS (SHARP 0px) =====
  showcaseCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 0,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  showcaseMediaWrap: {
    width: '100%',
    height: 214,
    backgroundColor: COLORS.surfaceMuted,
    position: 'relative',
    overflow: 'hidden',
  },
  showcaseImage: {
    width: '100%',
    height: '100%',
  },
  showcaseCategoryTag: {
    position: 'absolute',
    top: 0,
    left: 0,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
  },
  showcaseCategoryText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.accentDeep,
    letterSpacing: 0.9,
  },
  showcaseRatingTag: {
    position: 'absolute',
    top: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
  },
  showcaseRatingText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  showcaseBody: {
    padding: 20,
  },
  showcaseMeta: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.inkMuted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  showcaseTitle: {
    fontSize: 17.5,
    fontWeight: '700',
    color: COLORS.ink,
    marginBottom: 8,
  },
  showcaseDesc: {
    fontSize: 13.5,
    lineHeight: 21,
    color: COLORS.inkSecondary,
    minHeight: 42,
    marginBottom: 16,
  },
  showcaseFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  showcaseExploreText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },

  // ===== 3-STEP EDITORIAL BAND =====
  stepsSectionBand: {
    backgroundColor: COLORS.surfaceMuted,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 56,
  },
  stepsHeader: {
    marginBottom: 30,
  },
  stepsGrid: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 0,
  },
  stepsGridCompact: {
    flexDirection: 'column',
  },
  stepCell: {
    flex: 1,
    padding: 28,
  },
  stepCellBorderLeft: {
    borderLeftWidth: 1,
    borderLeftColor: COLORS.border,
  },
  stepCellBorderTop: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  stepTopLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  stepNumber: {
    fontSize: 34,
    fontWeight: '800',
    color: COLORS.accent,
    letterSpacing: -1,
  },
  stepTag: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.inkMuted,
    letterSpacing: 1.2,
  },
  stepTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.ink,
    marginBottom: 10,
  },
  stepDesc: {
    fontSize: 13.5,
    lineHeight: 22,
    color: COLORS.inkSecondary,
  },

  // ===== CTA BANNER (SHARP 0px) =====
  ctaBanner: {
    backgroundColor: COLORS.accentSoft,
    borderRadius: 0,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.accent,
    padding: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 32,
  },
  ctaBannerCompact: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    padding: 26,
  },
  ctaBannerTextCol: {
    flex: 1.2,
  },
  ctaBannerEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
    letterSpacing: 1.3,
    marginBottom: 10,
  },
  ctaBannerTitle: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.5,
    marginBottom: 12,
  },
  ctaBannerDesc: {
    fontSize: 14.5,
    lineHeight: 23,
    color: COLORS.inkSecondary,
    maxWidth: 580,
  },
  ctaBannerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    justifyContent: 'flex-end',
  },
  ctaBannerActionsCompact: {
    justifyContent: 'flex-start',
    width: '100%',
  },

  // ===== FOOTER =====
  footerWrap: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingTop: 48,
    paddingBottom: 32,
  },
  footerGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 36,
    paddingBottom: 32,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  footerGridCompact: {
    flexDirection: 'column',
  },
  footerColBrand: {
    flex: 1.4,
    gap: 14,
  },
  footerBrandDesc: {
    fontSize: 13.5,
    lineHeight: 22,
    color: COLORS.inkSecondary,
    maxWidth: 360,
  },
  footerCol: {
    flex: 1,
    gap: 12,
  },
  footerColTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.ink,
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  footerLinkBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  footerLinkText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  footerBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footerMetaText: {
    fontSize: 13,
    color: COLORS.inkSecondary,
  },
  footerBottomBar: {
    paddingTop: 22,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 12,
  },
  footerCopyright: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
});

export default WebHomePage;
