import React, { useMemo, useState } from 'react';
import {
  Image,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSun,
  Crosshair,
  MessageSquareText,
  Navigation,
  Route,
  Search,
  SlidersHorizontal,
  Star,
  Sun,
  User,
  UtensilsCrossed,
  X,
} from 'lucide-react-native';
import { Text } from './Typography';
import { BrandLogo } from './BrandLogo';
import { WebHomePage, WebHomeAppTarget } from './WebHomePage';
import { RecommendedForYouSection } from './RecommendedForYouSection';
import {
  HeritageCategory,
  HeritageSite,
  NearbyRestaurant,
  SupportedLanguage,
  VisitedSiteRecord,
} from '../types/heritage';
import { AuthSessionState } from '../services/authService';
import { WeatherSnapshot } from '../services/weatherService';
import { normalizeVietnamese } from '../utils/geoUtils';
import { COLORS, SPACING } from '../theme';

export type WebShellRoute = 'home' | 'explore' | 'map' | 'journey' | 'ranking';

export interface WebAppShellProps {
  activeRoute: WebShellRoute;
  onChangeRoute: (route: WebShellRoute) => void;
  sites: HeritageSite[];
  visitedRecords: VisitedSiteRecord[];
  selectedLanguage: SupportedLanguage;
  userLocation: [number, number];
  weather: WeatherSnapshot | null;
  authState: AuthSessionState;
  onSelectSite: (site: HeritageSite) => void;
  onNavigateToSite: (site: HeritageSite) => void;
  onNavigateToRestaurant: (restaurant: NearbyRestaurant, parentSite: HeritageSite) => void;
  onRequestPhotoCheckIn: (site: HeritageSite) => void;
  onDetectRealGps: () => void;
  onOpenSmartTour: () => void;
  onOpenAiChat: () => void;
  onOpenAuth: () => void;
  onOpenWeather: () => void;
  onOpenSettings: () => void;
  renderMapView: () => React.ReactNode;
  renderJourneyView: () => React.ReactNode;
  renderRankingView: () => React.ReactNode;
}

const CATEGORY_TABS: Array<{ id: 'all' | HeritageCategory; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'monument', label: 'Di tích' },
  { id: 'museum', label: 'Bảo tàng' },
  { id: 'temple', label: 'Đền Chùa' },
  { id: 'imperial', label: 'Dinh thự' },
  { id: 'ancient_town', label: 'Chợ & Sinh quyển' },
];

const CATEGORY_LABELS: Record<string, string> = {
  monument: 'DI TÍCH LỊCH SỬ',
  museum: 'BẢO TÀNG',
  temple: 'ĐỀN CHÙA',
  imperial: 'DINH THỰ',
  ancient_town: 'KHÔNG GIAN DI SẢN',
};

function webData(dataSet: Record<string, string>): Record<string, unknown> {
  if (Platform.OS !== 'web') return {};
  return { dataSet };
}

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistanceLabel(meters: number): string {
  if (!Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatWalkMinutes(meters: number): string {
  const mins = Math.max(1, Math.round(meters / 75));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `~${h}g ${m}p đi bộ` : `~${h} giờ đi bộ`;
  }
  return `~${mins} phút đi bộ`;
}

export const WebAppShell: React.FC<WebAppShellProps> = ({
  activeRoute,
  onChangeRoute,
  sites,
  visitedRecords,
  selectedLanguage,
  userLocation,
  weather,
  authState,
  onSelectSite,
  onNavigateToSite,
  onNavigateToRestaurant,
  onRequestPhotoCheckIn,
  onDetectRealGps,
  onOpenSmartTour,
  onOpenAiChat,
  onOpenAuth,
  onOpenWeather,
  onOpenSettings,
  renderMapView,
  renderJourneyView,
  renderRankingView,
}) => {
  const { width: viewportWidth } = useWindowDimensions();
  const isDesktop = viewportWidth >= 1040;
  const isTablet = viewportWidth >= 720 && viewportWidth < 1040;
  const isCompact = viewportWidth < 720;

  const [scrollProgress, setScrollProgress] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | HeritageCategory>('all');
  const [exploreSegment, setExploreSegment] = useState<'sites' | 'dining'>('sites');

  const visitedSiteIds = useMemo(
    () => new Set(visitedRecords.map((r) => r.siteId)),
    [visitedRecords]
  );

  // Heritage sites sorted by distance from userLocation & filtered by search/category
  const filteredSites = useMemo(() => {
    const q = normalizeVietnamese(searchQuery);
    const withDist = sites.map((site) => ({
      site,
      distanceMeters: haversineMeters(
        userLocation[0],
        userLocation[1],
        site.lat,
        site.lng
      ),
    }));

    return withDist
      .filter(({ site }) => {
        if (selectedCategory !== 'all' && site.category !== selectedCategory) {
          return false;
        }
        if (!q) return true;
        const tr = site.translations[selectedLanguage] || site.translations.vi;
        const haystack = normalizeVietnamese(
          `${tr.name} ${site.city} ${site.district || ''} ${tr.shortSummary}`
        );
        return haystack.includes(q);
      })
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
  }, [sites, searchQuery, selectedCategory, selectedLanguage, userLocation]);

  // Flatten nearby restaurants with parent site reference & distance
  const filteredRestaurants = useMemo(() => {
    const q = normalizeVietnamese(searchQuery);
    const list: Array<{
      restaurant: NearbyRestaurant;
      parentSite: HeritageSite;
      distanceMeters: number;
    }> = [];
    const seenIds = new Set<string>();

    for (const site of sites) {
      if (!Array.isArray(site.nearbyRestaurants)) continue;
      for (const r of site.nearbyRestaurants) {
        if (seenIds.has(r.id)) continue;
        seenIds.add(r.id);
        if (q) {
          const hay = normalizeVietnamese(
            `${r.name} ${r.cuisine} ${r.specialtyDishes.join(' ')} ${r.address} ${site.city}`
          );
          if (!hay.includes(q)) continue;
        }
        list.push({
          restaurant: r,
          parentSite: site,
          distanceMeters: haversineMeters(userLocation[0], userLocation[1], r.lat, r.lng),
        });
      }
    }

    return list.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, 60);
  }, [sites, searchQuery, userLocation]);

  const handleExploreScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const maxScroll = Math.max(1, contentSize.height - layoutMeasurement.height);
    setScrollProgress(Math.min(1, Math.max(0, contentOffset.y / maxScroll)));
  };

  const handleRouteSwitch = (nextRoute: WebShellRoute) => {
    setScrollProgress(0);
    onChangeRoute(nextRoute);
  };

  const handleEnterFromHome = (tab?: WebHomeAppTarget) => {
    handleRouteSwitch(tab || 'explore');
  };

  const gridColumns = isDesktop ? 3 : isTablet ? 2 : 1;
  const colWidthPercent =
    gridColumns === 3 ? '33.3333%' : gridColumns === 2 ? '50%' : '100%';

  const navItems: Array<{ id: WebShellRoute; label: string; badge?: number }> = [
    { id: 'home', label: 'Trang chủ' },
    { id: 'explore', label: 'Khám phá' },
    { id: 'map', label: 'Bản đồ 3D' },
    { id: 'journey', label: 'Hành trình', badge: visitedRecords.length || undefined },
    { id: 'ranking', label: 'Xếp hạng' },
  ];

  return (
    <View style={styles.shellRoot} {...webData({ digoWebShell: 'true' })}>
      {/* UNIFIED PERSISTENT STICKY WEB TOP NAVBAR (SHARP 0px) */}
      <View style={styles.navbar}>
        <View style={styles.navbarInner}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => handleRouteSwitch('home')}
            accessibilityRole="button"
            accessibilityLabel="Về Trang chủ DiGo"
          >
            <BrandLogo variant="lockup" size={isCompact ? 38 : 44} />
          </TouchableOpacity>

          {!isCompact && (
            <View style={styles.navLinksRow}>
              {navItems.map((item) => {
                const isActive = activeRoute === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => handleRouteSwitch(item.id)}
                    style={styles.navLinkItem}
                    {...webData({
                      digoLink: 'true',
                      digoActive: isActive ? 'true' : 'false',
                    })}
                  >
                    <Text
                      style={[
                        styles.navLinkText,
                        isActive && styles.navLinkTextActive,
                      ]}
                    >
                      {item.label}
                    </Text>
                    {item.badge ? (
                      <View style={styles.navBadgeSquare}>
                        <Text style={styles.navBadgeText}>{item.badge}</Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          )}

          <View style={styles.navRightActions}>
            {!isCompact && (
              <Pressable
                onPress={onOpenWeather}
                style={styles.navOutlineChip}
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
                  <CloudLightning size={14} color={COLORS.accentDeep} strokeWidth={2} />
                ) : (
                  <CloudSun size={14} color={COLORS.amberStar} strokeWidth={2} />
                )}
                <Text style={styles.navChipText}>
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

            <Pressable
              onPress={onOpenSettings}
              style={styles.navIconBtn}
              accessibilityLabel="Cài đặt ngôn ngữ và âm thanh"
              {...webData({ digoBtn: 'outline' })}
            >
              <SlidersHorizontal size={15} color={COLORS.accentDeep} strokeWidth={2} />
            </Pressable>

            {isDesktop && (
              <Pressable
                onPress={
                  activeRoute === 'home'
                    ? () => handleRouteSwitch('explore')
                    : onOpenSmartTour
                }
                style={styles.navPrimaryBtn}
                {...webData({ digoBtn: 'primary' })}
              >
                <Text style={styles.navPrimaryBtnText}>
                  {activeRoute === 'home' ? 'Vào khám phá' : 'Lập lịch trình'}
                </Text>
                <View {...webData({ digoArrow: 'true' })}>
                  <ArrowRight size={14} color={COLORS.onAccent} strokeWidth={2.2} />
                </View>
              </Pressable>
            )}
          </View>
        </View>

        {/* Compact Web Secondary Horizontal Nav (only on narrow browser screens < 720px) */}
        {isCompact && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.compactSubNav}
            contentContainerStyle={styles.compactSubNavContent}
          >
            {navItems.map((item) => {
              const isActive = activeRoute === item.id;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => handleRouteSwitch(item.id)}
                  style={[
                    styles.compactSubNavItem,
                    isActive && styles.compactSubNavItemActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.compactSubNavText,
                      isActive && styles.compactSubNavTextActive,
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {/* Live 2px Reading Progress Hairline */}
        <View style={styles.scrollProgressTrack}>
          <View
            style={[
              styles.scrollProgressFill,
              { width: `${Math.round(scrollProgress * 100)}%` as `${number}%` },
            ]}
          />
        </View>
      </View>

      {/* ROUTE 1: WEB HOME PAGE */}
      {activeRoute === 'home' && (
        <WebHomePage
          sites={sites}
          selectedLanguage={selectedLanguage}
          userLocation={userLocation}
          weather={weather}
          authState={authState}
          embeddedInShell={true}
          onScrollProgressChange={setScrollProgress}
          onEnterApp={handleEnterFromHome}
          onSelectSite={onSelectSite}
          onOpenSmartTour={onOpenSmartTour}
          onOpenAiChat={onOpenAiChat}
          onOpenAuth={onOpenAuth}
          onOpenWeather={onOpenWeather}
        />
      )}

      {/* ROUTE 2: PURE-WEB EDITORIAL EXPLORE PAGE (SHARP 0px) */}
      {activeRoute === 'explore' && (
        <ScrollView
          style={styles.mainScroll}
          contentContainerStyle={styles.exploreScrollContent}
          showsVerticalScrollIndicator={false}
          onScroll={handleExploreScroll}
          scrollEventThrottle={16}
        >
          <View style={styles.container}>
            {/* Editorial Page Header */}
            <View
              style={[
                styles.exploreHeaderRow,
                isCompact && styles.exploreHeaderRowCompact,
              ]}
            >
              <View style={styles.exploreHeaderText}>
                <Text style={styles.sectionEyebrow}>
                  KHÁM PHÁ DI SẢN · THƯ VIỆN TRỰC TUYẾN
                </Text>
                <Text style={styles.exploreTitle}>
                  Di tích lịch sử & ẩm thực bản địa
                </Text>
                <Text style={styles.exploreSubtitle}>
                  Sắp xếp tự động theo khoảng cách gần vị trí của bạn nhất. Nhấn vào từng
                  công trình để nghe thuyết minh 5 ngôn ngữ hoặc dẫn đường 3D.
                </Text>
              </View>

              <View style={styles.exploreHeaderActions}>
                <Pressable
                  onPress={onOpenSmartTour}
                  style={styles.webBtnPrimary}
                  {...webData({ digoBtn: 'primary' })}
                >
                  <Route size={15} color={COLORS.onAccent} strokeWidth={2.2} />
                  <Text style={styles.webBtnPrimaryText}>Lập lịch trình AI</Text>
                  <View {...webData({ digoArrow: 'true' })}>
                    <ArrowRight size={14} color={COLORS.onAccent} strokeWidth={2.2} />
                  </View>
                </Pressable>

                <Pressable
                  onPress={onOpenAiChat}
                  style={styles.webBtnOutline}
                  {...webData({ digoBtn: 'outline' })}
                >
                  <MessageSquareText size={15} color={COLORS.accentDeep} strokeWidth={2} />
                  <Text style={styles.webBtnOutlineText}>Hỏi trợ lý</Text>
                </Pressable>
              </View>
            </View>

            {/* Sharp 0px Search & Filter Bar */}
            <View style={styles.toolbarPanel}>
              <View
                style={[
                  styles.searchAndGpsRow,
                  isCompact && styles.searchAndGpsRowCompact,
                ]}
              >
                <View style={styles.searchInputWrap}>
                  <Search size={16} color={COLORS.inkMuted} strokeWidth={2} />
                  <TextInput
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Tìm di tích, quận, bảo tàng, món đặc sản..."
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.searchInput}
                  />
                  {searchQuery.length > 0 && (
                    <Pressable
                      onPress={() => setSearchQuery('')}
                      style={styles.clearSearchBtn}
                      accessibilityLabel="Xóa từ khóa tìm kiếm"
                    >
                      <X size={14} color={COLORS.inkMuted} strokeWidth={2} />
                    </Pressable>
                  )}
                </View>

                <View style={styles.segmentGroup}>
                  <Pressable
                    onPress={() => setExploreSegment('sites')}
                    style={[
                      styles.segmentBtn,
                      exploreSegment === 'sites' && styles.segmentBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentBtnText,
                        exploreSegment === 'sites' && styles.segmentBtnTextActive,
                      ]}
                    >
                      Địa điểm ({filteredSites.length})
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setExploreSegment('dining')}
                    style={[
                      styles.segmentBtn,
                      styles.segmentBtnRight,
                      exploreSegment === 'dining' && styles.segmentBtnActive,
                    ]}
                  >
                    <UtensilsCrossed
                      size={13}
                      color={
                        exploreSegment === 'dining'
                          ? COLORS.onAccent
                          : COLORS.inkSecondary
                      }
                      strokeWidth={2}
                    />
                    <Text
                      style={[
                        styles.segmentBtnText,
                        exploreSegment === 'dining' && styles.segmentBtnTextActive,
                      ]}
                    >
                      Ẩm thực ({filteredRestaurants.length})
                    </Text>
                  </Pressable>
                </View>

                <Pressable
                  onPress={onDetectRealGps}
                  style={styles.gpsBtn}
                  {...webData({ digoBtn: 'outline' })}
                >
                  <Crosshair size={14} color={COLORS.accentDeep} strokeWidth={2} />
                  <Text style={styles.gpsBtnText}>Vị trí của bạn</Text>
                </Pressable>
              </View>

              {exploreSegment === 'sites' && (
                <View style={styles.categoryRow}>
                  {CATEGORY_TABS.map((cat) => {
                    const active = selectedCategory === cat.id;
                    return (
                      <Pressable
                        key={cat.id}
                        onPress={() => setSelectedCategory(cat.id)}
                        style={[
                          styles.categoryBtn,
                          active && styles.categoryBtnActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.categoryBtnText,
                            active && styles.categoryBtnTextActive,
                          ]}
                        >
                          {cat.label}
                        </Text>
                      </Pressable>
                    );
                  })}

                  {(selectedCategory !== 'all' || searchQuery.trim().length > 0) && (
                    <Pressable
                      onPress={() => {
                        setSelectedCategory('all');
                        setSearchQuery('');
                      }}
                      style={styles.resetFilterBtn}
                    >
                      <X size={13} color={COLORS.inkSecondary} strokeWidth={2} />
                      <Text style={styles.resetFilterText}>Đặt lại</Text>
                    </Pressable>
                  )}
                </View>
              )}
            </View>

            {/* PERSONALIZED RECOMMENDATIONS (JOURNEY + WEATHER AWARE) */}
            {exploreSegment === 'sites' &&
              selectedCategory === 'all' &&
              searchQuery.trim().length === 0 && (
                <RecommendedForYouSection
                  variant="web"
                  sites={sites}
                  userLocation={userLocation}
                  visitedRecords={visitedRecords}
                  language={selectedLanguage}
                  weather={weather}
                  onSelectSite={onSelectSite}
                  onNavigateToSite={onNavigateToSite}
                />
              )}

            {/* SHARP 0px HERITAGE GALLERY GRID (SORTED BY DISTANCE) */}
            {exploreSegment === 'sites' ? (
              <>
                <View style={styles.distanceListHeader}>
                  <Text style={styles.distanceListTitle}>
                    Tất cả di tích ({filteredSites.length}) — Xếp theo khoảng cách gần bạn
                  </Text>
                </View>
                {filteredSites.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyTitle}>
                    Không tìm thấy di tích phù hợp với từ khóa hiện tại.
                  </Text>
                  <Pressable
                    onPress={() => {
                      setSearchQuery('');
                      setSelectedCategory('all');
                    }}
                    style={styles.webBtnOutline}
                    {...webData({ digoBtn: 'outline' })}
                  >
                    <Text style={styles.webBtnOutlineText}>Xem toàn bộ danh sách</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.gridRow}>
                  {filteredSites.map(({ site, distanceMeters }) => {
                    const tr =
                      site.translations[selectedLanguage] || site.translations.vi;
                    const categoryLabel =
                      CATEGORY_LABELS[site.category] || 'DI TÍCH VĂN HÓA';
                    const isVisited = visitedSiteIds.has(site.id);
                    return (
                      <View
                        key={site.id}
                        style={[styles.gridItem, { width: colWidthPercent }]}
                      >
                        <View
                          style={styles.siteCard}
                          {...webData({ digoArchCard: 'true' })}
                        >
                          <Pressable
                            onPress={() => onSelectSite(site)}
                            style={styles.cardMediaWrap}
                            {...webData({ digoMedia: 'true' })}
                          >
                            <Image
                              source={{ uri: site.coverImage }}
                              style={styles.cardImage}
                              resizeMode="cover"
                            />
                            <View style={styles.cardTopLeftTag}>
                              <Text style={styles.cardTopLeftTagText}>
                                {categoryLabel}
                              </Text>
                            </View>
                            <View style={styles.cardTopRightTag}>
                              <Star
                                size={12}
                                color={COLORS.amberStar}
                                fill={COLORS.amberStar}
                                strokeWidth={1.8}
                              />
                              <Text style={styles.cardTopRightTagText}>
                                {site.rating.toFixed(1)}
                              </Text>
                            </View>
                            {isVisited && (
                              <View style={styles.cardVisitedTag}>
                                <CheckCircle2
                                  size={12}
                                  color={COLORS.onAccent}
                                  strokeWidth={2.2}
                                />
                                <Text style={styles.cardVisitedText}>ĐÃ GHÉ THĂM</Text>
                              </View>
                            )}
                          </Pressable>

                          <View style={styles.cardBody}>
                            <View style={styles.cardMetaRow}>
                              <Text style={styles.cardCityText} numberOfLines={1}>
                                {site.city}
                              </Text>
                              <Text style={styles.cardDistText} numberOfLines={1}>
                                {formatWalkMinutes(distanceMeters)} ·{' '}
                                {formatDistanceLabel(distanceMeters)}
                              </Text>
                            </View>

                            <Pressable onPress={() => onSelectSite(site)}>
                              <Text style={styles.cardTitle} numberOfLines={2}>
                                {tr.name}
                              </Text>
                            </Pressable>

                            <Text style={styles.cardDesc} numberOfLines={2}>
                              {tr.shortSummary}
                            </Text>

                            <View style={styles.cardActionRow}>
                              <Pressable
                                onPress={() => onSelectSite(site)}
                                style={styles.cardPrimaryAction}
                                {...webData({ digoBtn: 'primary' })}
                              >
                                <Text style={styles.cardPrimaryActionText}>
                                  Chi tiết & Thuyết minh
                                </Text>
                                <View {...webData({ digoArrow: 'true' })}>
                                  <ArrowRight
                                    size={14}
                                    color={COLORS.onAccent}
                                    strokeWidth={2.2}
                                  />
                                </View>
                              </Pressable>

                              <Pressable
                                onPress={() => onNavigateToSite(site)}
                                style={styles.cardSquareIconBtn}
                                accessibilityLabel={`Chỉ đường đến ${tr.name}`}
                                {...webData({ digoBtn: 'outline' })}
                              >
                                <Navigation
                                  size={15}
                                  color={COLORS.accentDeep}
                                  strokeWidth={2}
                                />
                              </Pressable>

                              <Pressable
                                onPress={() => onRequestPhotoCheckIn(site)}
                                style={styles.cardSquareIconBtn}
                                accessibilityLabel={`Check-in ảnh tại ${tr.name}`}
                                {...webData({ digoBtn: 'outline' })}
                              >
                                <Camera
                                  size={15}
                                  color={COLORS.accentDeep}
                                  strokeWidth={2}
                                />
                              </Pressable>
                            </View>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
              </>
            ) : (
              /* SHARP 0px CULINARY GALLERY GRID */
              <View style={styles.gridRow}>
                {filteredRestaurants.map(({ restaurant, parentSite, distanceMeters }) => (
                  <View
                    key={restaurant.id}
                    style={[styles.gridItem, { width: colWidthPercent }]}
                  >
                    <View
                      style={styles.siteCard}
                      {...webData({ digoArchCard: 'true' })}
                    >
                      <View
                        style={styles.cardMediaWrap}
                        {...webData({ digoMedia: 'true' })}
                      >
                        <Image
                          source={{ uri: restaurant.imageUrl || parentSite.coverImage }}
                          style={styles.cardImage}
                          resizeMode="cover"
                        />
                        <View style={styles.cardTopLeftTag}>
                          <Text style={styles.cardTopLeftTagText}>
                            {restaurant.cuisine.toUpperCase()}
                          </Text>
                        </View>
                        <View style={styles.cardTopRightTag}>
                          <Star
                            size={12}
                            color={COLORS.amberStar}
                            fill={COLORS.amberStar}
                            strokeWidth={1.8}
                          />
                          <Text style={styles.cardTopRightTagText}>
                            {restaurant.rating.toFixed(1)}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.cardBody}>
                        <View style={styles.cardMetaRow}>
                          <Text style={styles.cardCityText} numberOfLines={1}>
                            {restaurant.priceRange}
                          </Text>
                          <Text style={styles.cardDistText} numberOfLines={1}>
                            {formatDistanceLabel(distanceMeters)}
                          </Text>
                        </View>

                        <Text style={styles.cardTitle} numberOfLines={1}>
                          {restaurant.name}
                        </Text>

                        <Text style={styles.cardDesc} numberOfLines={2}>
                          {restaurant.specialtyDishes.length > 0
                            ? `Món nổi bật: ${restaurant.specialtyDishes.join(', ')}`
                            : restaurant.address}
                        </Text>

                        <View style={styles.cardActionRow}>
                          <Pressable
                            onPress={() =>
                              onNavigateToRestaurant(restaurant, parentSite)
                            }
                            style={styles.cardPrimaryAction}
                            {...webData({ digoBtn: 'primary' })}
                          >
                            <Text style={styles.cardPrimaryActionText}>
                              Chỉ đường tới quán
                            </Text>
                            <View {...webData({ digoArrow: 'true' })}>
                              <ArrowRight
                                size={14}
                                color={COLORS.onAccent}
                                strokeWidth={2.2}
                              />
                            </View>
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
        </ScrollView>
      )}

      {/* ROUTE 3: PURE-WEB FULL-CANVAS 3D MAP WORKSPACE */}
      {activeRoute === 'map' && (
        <View style={styles.mapWorkspace}>{renderMapView()}</View>
      )}

      {/* ROUTE 4: PURE-WEB JOURNEY WORKSPACE */}
      {activeRoute === 'journey' && (
        <View style={styles.subpageWorkspace}>
          <View style={styles.subpageInner}>{renderJourneyView()}</View>
        </View>
      )}

      {/* ROUTE 5: PURE-WEB RANKING WORKSPACE */}
      {activeRoute === 'ranking' && (
        <View style={styles.subpageWorkspace}>
          <View style={styles.subpageInner}>{renderRankingView()}</View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  shellRoot: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  container: {
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
    paddingHorizontal: SPACING.xl,
  },

  // ===== UNIFIED STICKY WEB TOP NAVBAR =====
  navbar: {
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    zIndex: 60,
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
  navLinksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 26,
  },
  navLinkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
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
  navBadgeSquare: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 0,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  navRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  navOutlineChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 0,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  navChipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  navAuthBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 0,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    maxWidth: 160,
  },
  navAuthText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  navIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 0,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 0,
    backgroundColor: COLORS.accent,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  navPrimaryBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  compactSubNav: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  compactSubNavContent: {
    paddingHorizontal: SPACING.md,
    gap: 4,
  },
  compactSubNavItem: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  compactSubNavItemActive: {
    borderBottomColor: COLORS.accent,
  },
  compactSubNavText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  compactSubNavTextActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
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

  // ===== EXPLORE WEB PAGE =====
  mainScroll: {
    flex: 1,
  },
  exploreScrollContent: {
    paddingTop: 36,
    paddingBottom: 64,
  },
  exploreHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 24,
    marginBottom: 28,
  },
  exploreHeaderRowCompact: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  exploreHeaderText: {
    flex: 1,
  },
  sectionEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
    letterSpacing: 1.4,
    marginBottom: 8,
  },
  exploreTitle: {
    fontSize: 32,
    lineHeight: 40,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.6,
    marginBottom: 8,
  },
  exploreSubtitle: {
    fontSize: 14.5,
    lineHeight: 22,
    color: COLORS.inkSecondary,
    maxWidth: 640,
  },
  exploreHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  webBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 0,
    backgroundColor: COLORS.accent,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  webBtnPrimaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  webBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 0,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  webBtnOutlineText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },

  // Toolbar Panel (Sharp 0px)
  toolbarPanel: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 0,
    padding: 18,
    marginBottom: 28,
    gap: 14,
  },
  searchAndGpsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  searchAndGpsRowCompact: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  searchInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 0,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: COLORS.ink,
    height: 42,
  },
  clearSearchBtn: {
    padding: 4,
  },
  segmentGroup: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 0,
  },
  segmentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    height: 44,
    backgroundColor: COLORS.surface,
    borderRadius: 0,
  },
  segmentBtnRight: {
    borderLeftWidth: 1,
    borderLeftColor: COLORS.border,
  },
  segmentBtnActive: {
    backgroundColor: COLORS.accent,
  },
  segmentBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  segmentBtnTextActive: {
    color: COLORS.onAccent,
  },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 15,
    height: 44,
    borderRadius: 0,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  gpsBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  categoryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  categoryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 0,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  categoryBtnActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  categoryBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  categoryBtnTextActive: {
    color: COLORS.onAccent,
    fontWeight: '700',
  },
  resetFilterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 0,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  resetFilterText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },

  // Sharp 0px Gallery Grid
  distanceListHeader: {
    marginBottom: 16,
  },
  distanceListTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.ink,
    letterSpacing: -0.2,
  },
  gridRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -10,
  },
  gridItem: {
    paddingHorizontal: 10,
    marginBottom: 20,
  },
  siteCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 0,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  cardMediaWrap: {
    width: '100%',
    height: 210,
    backgroundColor: COLORS.surfaceMuted,
    position: 'relative',
    overflow: 'hidden',
  },
  cardImage: {
    width: '100%',
    height: '100%',
  },
  cardTopLeftTag: {
    position: 'absolute',
    top: 0,
    left: 0,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
  },
  cardTopLeftTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.accentDeep,
    letterSpacing: 0.9,
  },
  cardTopRightTag: {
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
  cardTopRightTagText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  cardVisitedTag: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 0,
    backgroundColor: COLORS.accent,
  },
  cardVisitedText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.onAccent,
    letterSpacing: 0.8,
  },
  cardBody: {
    padding: 18,
    flex: 1,
    justifyContent: 'space-between',
  },
  cardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  cardCityText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.inkMuted,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    flex: 1,
  },
  cardDistText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  cardTitle: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '700',
    color: COLORS.ink,
    marginBottom: 8,
  },
  cardDesc: {
    fontSize: 13.5,
    lineHeight: 20,
    color: COLORS.inkSecondary,
    minHeight: 40,
    marginBottom: 16,
  },
  cardActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  cardPrimaryAction: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    height: 40,
    borderRadius: 0,
    backgroundColor: COLORS.accent,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  cardPrimaryActionText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  cardSquareIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 0,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 0,
    padding: 40,
    alignItems: 'center',
    gap: 16,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },

  // ===== MAP / JOURNEY / RANKING WEB WORKSPACES =====
  mapWorkspace: {
    flex: 1,
    width: '100%',
  },
  subpageWorkspace: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  subpageInner: {
    flex: 1,
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
  },
});

export default WebAppShell;
