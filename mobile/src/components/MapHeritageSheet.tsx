import { TripText } from './TripText';
import { FlatList, PanResponder, useWindowDimensions } from 'react-native';
import React, { useState } from 'react';
import {
  Animated,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  BookOpen,
  Camera,
  Check,
  ChevronRight,
  Clock,
  Landmark,
  MessageSquareText,
  Navigation,
  Radio,
  Star,
  X,
} from 'lucide-react-native';
import { Text } from './Typography';
import { AudioGuidePlayer } from './AudioGuidePlayer';
import type { MapSuggestion, RestaurantSelection } from '../utils/mapSearch';
import { useSheetDragGesture } from '../hooks/useSheetDragGesture';
import {
  HeritageSite,
  SupportedLanguage,
  VisitedSiteRecord,
} from '../types/heritage';
import { formatDistance } from '../utils/geoUtils';
import { COLORS, RADII, SHADOWS, SPACING } from '../theme';

export interface MapHeritageSheetProps {
  nearbyState: React.MutableRefObject<{ level: number; offset: number; index: number }>;
  heading: string;
  topInset: number;
  bottomInset: number;
  isWideWeb: boolean;
  site: HeritageSite | null;
  noResults: boolean;
  siteDistanceMeters?: number;
  isVisited?: boolean;
  isGps: boolean;
  isProximityTriggered?: boolean;
  items: MapSuggestion[];
  onSelectFood: (item: RestaurantSelection) => void;
  visitedMap: Map<string, VisitedSiteRecord>;
  selectedLanguage: SupportedLanguage;
  onLanguageChange: (lang: SupportedLanguage) => void;
  onSelectSite: (site: HeritageSite) => void;
  onCloseSite: () => void;
  onStartNavigation: (site: HeritageSite) => void;
  onAskAiAboutSite: (site: HeritageSite) => void;
  onOpenPhotoCheckIn: (site: HeritageSite) => void;
  onOpenFullDetails: (site: HeritageSite) => void;
  onOpenCameraVision: () => void;
  onSheetHeightChange?: (height: number) => void;
}

interface HeritageSheetCopy {
  rightHere: string;
  nearestToYou: string;
  exploreHeritage: string;
  tapPinPrompt: string;
  noResults: string;
  nearbyHeading: string;
  visitedShort: string;
  checkedInBadge: string;
  proximityBanner: (dist: string) => string;
  ticketLabel: string;
  navigateBtn: string;
  askAiBtn: string;
  checkInBtn: string;
  detailsBtn: string;
  formatMinutes: (seconds: number) => string;
}

const HERITAGE_SHEET_COPY: Record<SupportedLanguage, HeritageSheetCopy> = {
  vi: {
    noResults: 'Không có kết quả phù hợp',
    rightHere: 'Ngay cạnh bạn',
    nearestToYou: 'Gần bạn nhất',
    exploreHeritage: 'Khám phá di sản',
    tapPinPrompt: 'Chạm ghim trên bản đồ',
    nearbyHeading: 'Gần vị trí của bạn',
    visitedShort: 'Đã đi',
    checkedInBadge: 'Đã check-in',
    proximityBanner: (dist) =>
      `Bạn đang ở gần (${dist}) · Bấm Play để nghe thuyết minh`,
    ticketLabel: 'Vé',
    navigateBtn: 'Dẫn đường',
    askAiBtn: 'Hỏi DiGo',
    checkInBtn: 'Check-in',
    detailsBtn: 'Chi tiết',
    formatMinutes: (sec) => `${Math.max(1, Math.round(sec / 60))} phút`,
  },
  en: {
    noResults: 'No matches found',
    rightHere: 'Right next to you',
    nearestToYou: 'Nearest to you',
    exploreHeritage: 'Explore heritage',
    tapPinPrompt: 'Tap a pin on the map',
    nearbyHeading: 'Nearby landmarks',
    visitedShort: 'Visited',
    checkedInBadge: 'Checked in',
    proximityBanner: (dist) =>
      `You are nearby (${dist}) · Tap Play for audio guide`,
    ticketLabel: 'Ticket',
    navigateBtn: 'Directions',
    askAiBtn: 'Ask DiGo',
    checkInBtn: 'Check in',
    detailsBtn: 'Details',
    formatMinutes: (sec) => `${Math.max(1, Math.round(sec / 60))} min`,
  },
  fr: {
    noResults: 'Aucun résultat',
    rightHere: 'Juste à côté',
    nearestToYou: 'Le plus proche',
    exploreHeritage: 'Explorer le patrimoine',
    tapPinPrompt: 'Touchez un repère',
    nearbyHeading: 'À proximité',
    visitedShort: 'Visité',
    checkedInBadge: 'Validé',
    proximityBanner: (dist) =>
      `Vous êtes tout près (${dist}) · Appuyez sur Play`,
    ticketLabel: 'Billet',
    navigateBtn: 'Itinéraire',
    askAiBtn: 'Guide',
    checkInBtn: 'Check-in',
    detailsBtn: 'Détails',
    formatMinutes: (sec) => `${Math.max(1, Math.round(sec / 60))} min`,
  },
  zh: {
    noResults: '没有匹配结果',
    rightHere: '就在您身旁',
    nearestToYou: '距离最近',
    exploreHeritage: '探索文化遗产',
    tapPinPrompt: '点击地图上的地标',
    nearbyHeading: '附近遗迹',
    visitedShort: '已去过',
    checkedInBadge: '已打卡',
    proximityBanner: (dist) => `您已靠近（${dist}）· 点击播放语音导览`,
    ticketLabel: '门票',
    navigateBtn: '导航',
    askAiBtn: '问 DiGo',
    checkInBtn: '打卡',
    detailsBtn: '详情',
    formatMinutes: (sec) => `${Math.max(1, Math.round(sec / 60))} 分钟`,
  },
  ja: {
    noResults: '該当する場所がありません',
    rightHere: 'すぐ近く',
    nearestToYou: '最寄りスポット',
    exploreHeritage: '遺産を探索',
    tapPinPrompt: '地図のピンをタップ',
    nearbyHeading: '周辺の遺産',
    visitedShort: '訪問済',
    checkedInBadge: 'チェックイン済',
    proximityBanner: (dist) => `すぐ近くです（${dist}）・再生をタップ`,
    ticketLabel: '料金',
    navigateBtn: 'ルート',
    askAiBtn: '質問',
    checkInBtn: '記録',
    detailsBtn: '詳細',
    formatMinutes: (sec) => `${Math.max(1, Math.round(sec / 60))} 分`,
  },
};

export const MapHeritageSheet: React.FC<MapHeritageSheetProps> = ({
  topInset, nearbyState, heading,
  bottomInset,
  isWideWeb,
  site,
  siteDistanceMeters = 0,
  isVisited = false,
  isGps, isProximityTriggered = false,
  items, onSelectFood,
  noResults,
  visitedMap,
  selectedLanguage,
  onLanguageChange,
  onSelectSite,
  onCloseSite,
  onStartNavigation,
  onAskAiAboutSite,
  onOpenPhotoCheckIn,
  onOpenFullDetails,
  onOpenCameraVision,
  onSheetHeightChange,
}) => {
  const copy = HERITAGE_SHEET_COPY[selectedLanguage] || HERITAGE_SHEET_COPY.vi;
  const { height } = useWindowDimensions();
  const [index, setIndex] = useState(nearbyState.current.index);
  const [visibleRows, setVisibleRows] = useState(() => new Set([0, 1, 2]));
  const viewability = React.useRef({ minimumViewTime: 200, itemVisiblePercentThreshold: 25 }).current;
  const onRowsChanged = React.useCallback(({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
    setVisibleRows(new Set(viewableItems.map(row => row.index ?? -1)));
  }, []);
  const closestItem = items[index] || items[0];
  const select = (item: typeof closestItem) =>
    'site' in item ? onSelectSite(item.site) : onSelectFood(item);
  const nameOf = (item: typeof closestItem) => 'site' in item
    ? (item.site.translations[selectedLanguage] || item.site.translations.vi).name : item.restaurant.name;
  const imageOf = (item: typeof closestItem) => 'site' in item ? item.site.coverImage : item.restaurant.imageUrl;
  // Reserve room above the sheet for the search bar, map layers, chat and GPS.
  const maxHeight = Math.max(145, Math.min(height * 0.78,
    height - topInset - bottomInset - (isWideWeb ? 132 : 318)));
  const stops = [96, Math.min(maxHeight, Math.max(196, height * 0.34)), maxHeight];
  const [level, setLevel] = useState(nearbyState.current.level);
  const target = items.length > 1 ? stops[level] : stops[0];
  const size = React.useRef(new Animated.Value(target)).current;
  const settle = (next: number) => {
    const value = items.length > 1 ? stops[next] : stops[0];
    nearbyState.current.level = next;
    setLevel(next);
    Animated.spring(size, { toValue: value, overshootClamping: true, speed: 22,
      bounciness: 0, useNativeDriver: false }).start();
    onSheetHeightChange?.(Math.round(value));
  };
  React.useEffect(() => {
    if (!site) settle(level);
  }, [site?.id, height, topInset, bottomInset, items.length > 1]);
  const peekDrag = useSheetDragGesture({
    enabled: !site,
    onDrag: dy => size.setValue(Math.max(96, Math.min(maxHeight, target - dy))),
    onSettle: (dy, vy) => {
      const delta = dy + vy * 90;
      settle(Math.max(0, Math.min(2, level + (delta < -32 ? 1 : delta > 32 ? -1 : 0))));
    },
    onTap: () => settle((level + 1) % 3),
  });
  // Browsers can emit a click on the newly displayed card after a swipe.
  const swiped = React.useRef(false);
  const horizontal = React.useMemo(() => PanResponder.create({
    onStartShouldSetPanResponderCapture: () => { swiped.current = false; return false; },
    onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) < 30) return;
      swiped.current = true;
      setIndex(prev => nearbyState.current.index = Math.max(0, Math.min(items.length - 1, prev + (g.dx < 0 ? 1 : -1))));
    },
  }), [items.length, nearbyState]);
  // Mode 2 Drag Gesture: Swipe Down -> close sheet; Swipe Up -> open Full Heritage Details
  const detailDrag = useSheetDragGesture({
    enabled: Boolean(site) && !isWideWeb,
    allowDragDown: true,
    allowDragUp: true,
    dismissOnSwipeDown: true,
    onSwipeDown: onCloseSite,
    onSwipeUp: () => {
      if (site) onOpenFullDetails(site);
    },
    resetKey: site?.id || 'none',
  });
  const positionStyle = isWideWeb
    ? [
        styles.containerWide,
        {
          top: Math.max(topInset, 8) + 106,
        },
      ]
    : [
        styles.containerMobile,
        {
          bottom: Math.max(bottomInset, 8) + 6,
        },
      ];

  // Mode 1: Apple Mini-Player Peek Bar (Real 44x44 Photo · Tappable Site Info · 2 Clean AI Icons)
  if (!site) {
    return (
      <View pointerEvents="box-none" style={[styles.wrapper, ...positionStyle]}>
        <Animated.View
          style={[styles.peekCard, { height: size, overflow: 'hidden' }]}
        >
          <View
            {...peekDrag.panHandlers}
            style={[styles.grabberHitArea, peekDrag.grabberWebStyle]}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={({ nativeEvent }) => settle(Math.max(0, Math.min(2,
              level + (nativeEvent.actionName === 'increment' ? 1 : -1))))}
            accessibilityRole="adjustable"
            accessibilityLabel={copy.nearbyHeading}
          >
            <View style={styles.grabberHandle} />
          </View>

          <View {...horizontal.panHandlers} style={[styles.peekTopRow, Platform.OS === 'web' && { touchAction: 'pan-y' } as object]}>
            {closestItem ? (
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => { if (!swiped.current) select(closestItem); }}
                style={styles.peekSiteTapArea}
              >
                <Image
                  source={{ uri: imageOf(closestItem) }}
                  style={styles.peekThumb}
                  resizeMode="cover"
                />
                <View style={styles.peekInfoCol}>
                  <View style={styles.peekEyebrowRow}>
                    <View
                      style={[
                        styles.livePulseDot,
                        'site' in closestItem && isGps && closestItem.distanceMeters < 150 &&
                          styles.livePulseDotActive,
                      ]}
                    />
                    <Text style={styles.peekEyebrow} numberOfLines={1}>
                      <TripText place={'site' in closestItem ? closestItem.site : closestItem.restaurant} />
                    </Text>
                  </View>
                  <Text style={styles.peekTitle} numberOfLines={1}>
                    {nameOf(closestItem)}
                  </Text>
                </View>
              </TouchableOpacity>
            ) : (
              <View style={styles.peekInfoCol}>
                <Text style={styles.peekEyebrow}>{copy.exploreHeritage}</Text>
                <Text style={styles.peekTitle}>{noResults ? copy.noResults : copy.tapPinPrompt}</Text>
              </View>
            )}

            <View style={styles.peekActionsRow}>
              <TouchableOpacity
                activeOpacity={0.78}
                onPress={onOpenCameraVision}
                style={styles.peekIconBtn}
                accessibilityLabel="Camera"
              >
                <Camera size={17} color={COLORS.ink} strokeWidth={1.85} />
              </TouchableOpacity>

              {closestItem && 'site' in closestItem && (
                <TouchableOpacity
                  activeOpacity={0.78}
                  onPress={() => onAskAiAboutSite(closestItem.site)}
                  style={styles.peekIconBtn}
                  accessibilityRole="button"
                  accessibilityLabel={`${copy.askAiBtn} · ${nameOf(closestItem)}`}
                >
                  <MessageSquareText size={17} color={COLORS.ink} strokeWidth={1.85} />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {items.length > 1 && (
            <View style={[styles.nearbyListSection, { flex: 1 }]}>
              <TouchableOpacity onPress={() => settle(level === 2 ? 0 : 2)}>
                <Text style={styles.nearbyListHeading}>{heading} · {items.length}   {level === 2 ? 'Thu gọn' : 'Xem tất cả'}</Text>
              </TouchableOpacity>
              <FlatList
                data={items}
                viewabilityConfig={viewability}
                onViewableItemsChanged={onRowsChanged}
                keyExtractor={entry => 'site' in entry ? entry.site.id : entry.parentSite.id + ':' + entry.restaurant.id}
                initialNumToRender={5}
                maxToRenderPerBatch={5}
                windowSize={3}
                nestedScrollEnabled
                contentOffset={{ x: 0, y: nearbyState.current.offset }}
                onScroll={e => { nearbyState.current.offset = e.nativeEvent.contentOffset.y; }}
                scrollEventThrottle={64}
                ItemSeparatorComponent={() => <View style={styles.nearbyHairline} />}
                renderItem={({ item: entry, index: row }) => (
                  <TouchableOpacity onPress={() => select(entry)} style={styles.nearbyRow}>
                    <Image source={{ uri: imageOf(entry) }} style={styles.nearbyThumb} />
                    <View style={styles.nearbyInfo}>
                      <Text style={styles.nearbyName} numberOfLines={1}>
                        {nameOf(entry)}
                      </Text>
                      <Text style={styles.nearbySub} numberOfLines={1}>
                        <TripText place={'site' in entry ? entry.site : entry.restaurant} preview={level > 0 && visibleRows.has(row)} interactive />
                        {'site' in entry && visitedMap.has(entry.site.id) ? ' · ' + copy.visitedShort : ''}
                      </Text>
                    </View>
                    {'site' in entry && <TouchableOpacity accessibilityLabel={copy.navigateBtn} style={styles.peekIconBtn}
                      onPress={() => onStartNavigation(entry.site)}>
                      <Navigation size={16} color={COLORS.accentDeep} />
                    </TouchableOpacity>}
                  </TouchableOpacity>
                )}
              />
            </View>
          )}
        </Animated.View>
      </View>
    );
  }

  // Mode 2: Site Selected -> Flat Apple-Style "Nghe & Hiểu trong 1 chạm" Sheet
  const localized =
    site.translations[selectedLanguage] || site.translations.vi;
  const highlightText =
    localized.architecturalHighlights &&
    localized.architecturalHighlights.length > 0
      ? `${localized.historicalEra} · ${localized.architecturalHighlights[0]}`
      : localized.historicalEra;
  const within150m = isGps && (isProximityTriggered || siteDistanceMeters < 150);

  return (
    <View
      key="site-details"
      pointerEvents="box-none"
      style={[styles.wrapper, ...positionStyle]}
      onLayout={e => onSheetHeightChange?.(Math.round(e.nativeEvent.layout.height))}
    >
      <Animated.View
        style={[styles.detailSheetCard, { maxHeight: Math.min(500, Math.max(260, maxHeight)) },
          detailDrag.animatedSheetStyle]}
      >
        {!isWideWeb && (
          <View
            {...detailDrag.panHandlers}
            style={[styles.grabberStaticWrap, detailDrag.grabberWebStyle]}
            accessibilityRole="adjustable"
            accessibilityLabel={copy.detailsBtn}
          >
            <View style={styles.grabberHandle} />
          </View>
        )}

        {/* Pinned Top Header (Never Clipped on Scroll) */}
        <View style={styles.pinnedHeader}>
          {within150m && (
            <View style={styles.proximityBanner}>
              <Radio size={13} color={COLORS.visited} strokeWidth={2.2} />
              <Text style={styles.proximityBannerText} numberOfLines={1}>
                {copy.proximityBanner(formatDistance(siteDistanceMeters))}
              </Text>
            </View>
          )}

          <View style={styles.headerRow}>
            <Image
              source={{ uri: site.coverImage }}
              style={styles.siteThumb}
              resizeMode="cover"
            />

            <View style={styles.headerInfoCol}>
              <View style={styles.headerTopMeta}>
                <Text style={styles.cityLabel} numberOfLines={1}>
                  {site.city}
                </Text>
                {isVisited && (
                  <View style={styles.visitedBadge}>
                    <Check size={10} color={COLORS.visited} />
                    <Text style={styles.visitedBadgeText}>
                      {copy.checkedInBadge}
                    </Text>
                  </View>
                )}
              </View>

              <Text style={styles.siteTitle} numberOfLines={2}>
                {localized.name}
              </Text>

              <View style={styles.metricsRow}>
                <Star
                  size={12}
                  color={COLORS.amberStar}
                  fill={COLORS.amberStar}
                />
                <Text style={styles.metricStrong}>
                  {site.rating.toFixed(1)}
                </Text>
                <Text style={styles.metricDot}>·</Text>
                <Text style={[styles.metricStrong, { flexShrink: 1 }]}><TripText place={site} interactive /></Text>
              </View>
            </View>

            <TouchableOpacity
              activeOpacity={0.75}
              onPress={onCloseSite}
              hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
              style={styles.closeBtn}
              accessibilityLabel="Close"
            >
              <X size={15} color={COLORS.inkSecondary} strokeWidth={2.2} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Scrollable Middle: Sleek ~60px Inline Audio Bar + Flat 3-Point Digest */}
        <ScrollView
          style={styles.sheetScroll}
          contentContainerStyle={styles.sheetScrollContent}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <AudioGuidePlayer
            key={site.id}
            site={site}
            selectedLanguage={selectedLanguage}
            onLanguageChange={onLanguageChange}
            compact={true}
            autoPlayOnOpen={false}
          />

          <View style={styles.digestList}>
            <View style={styles.digestRow}>
              <BookOpen
                size={14}
                color={COLORS.inkSecondary}
                strokeWidth={1.85}
                style={styles.digestIcon}
              />
              <Text style={styles.digestText} numberOfLines={2}>
                {localized.shortSummary}
              </Text>
            </View>

            {Boolean(highlightText) && (
              <View style={styles.digestRow}>
                <Landmark
                  size={14}
                  color={COLORS.inkSecondary}
                  strokeWidth={1.85}
                  style={styles.digestIcon}
                />
                <Text style={styles.digestText} numberOfLines={2}>
                  {highlightText}
                </Text>
              </View>
            )}

            <View style={styles.digestRow}>
              <Clock
                size={14}
                color={COLORS.inkSecondary}
                strokeWidth={1.85}
                style={styles.digestIcon}
              />
              <Text style={styles.digestText} numberOfLines={1}>
                {localized.openingHours} · {copy.ticketLabel}: {site.ticketPrice}
              </Text>
            </View>
          </View>
        </ScrollView>

        {/* Pinned Bottom 4-Action Bar (Always Accessible) */}
        <View style={styles.pinnedFooter}>
          <View style={styles.actionsBar}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => onStartNavigation(site)}
              style={styles.primaryActionBtn}
            >
              <Navigation
                size={13}
                color={COLORS.onAccent}
                strokeWidth={2.2}
              />
              <Text style={styles.primaryActionText} numberOfLines={1}>
                {copy.navigateBtn}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => onAskAiAboutSite(site)}
              style={styles.secondaryActionBtn}
            >
              <MessageSquareText
                size={13}
                color={COLORS.ink}
                strokeWidth={1.9}
              />
              <Text style={styles.secondaryActionText} numberOfLines={1}>
                {copy.askAiBtn}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => onOpenPhotoCheckIn(site)}
              style={styles.secondaryActionBtn}
            >
              <Camera size={13} color={COLORS.ink} strokeWidth={1.9} />
              <Text style={styles.secondaryActionText} numberOfLines={1}>
                {copy.checkInBtn}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => onOpenFullDetails(site)}
              style={styles.moreActionBtn}
              accessibilityLabel={copy.detailsBtn}
            >
              <Text style={styles.moreActionText} numberOfLines={1}>
                {copy.detailsBtn}
              </Text>
              <ChevronRight size={12.5} color={COLORS.inkSecondary} />
            </TouchableOpacity>
          </View>
        </View>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    zIndex: 22,
  },
  containerMobile: {
    left: SPACING.md,
    right: SPACING.md,
  },
  containerWide: {
    left: SPACING.lg,
    width: 404,
  },
  peekCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.97)',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingBottom: 11,
    paddingTop: 4,
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
        } as object)
      : {}),
    ...SHADOWS.floating,
  },
  grabberHitArea: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  grabberStaticWrap: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  grabberHandle: {
    width: 34,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.borderStrong,
  },
  peekTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 2,
  },
  peekSiteTapArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  peekThumb: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceMuted,
  },
  peekInfoCol: {
    flex: 1,
    gap: 2,
  },
  peekEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  livePulseDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.25,
    backgroundColor: COLORS.gpsBlue,
  },
  livePulseDotActive: {
    backgroundColor: COLORS.visitedDot,
  },
  peekEyebrow: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  peekTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: COLORS.ink,
  },
  peekActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  peekIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceTint,
  },
  nearbyListSection: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  nearbyListHeading: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkMuted,
    marginBottom: 6,
    paddingHorizontal: 2,
  },
  nearbyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 8,
  },
  nearbyHairline: {
    height: 1,
    backgroundColor: COLORS.hairline,
    marginLeft: 51,
  },
  nearbyThumb: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: COLORS.surfaceMuted,
  },
  nearbyInfo: {
    flex: 1,
    gap: 2,
  },
  nearbyName: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  nearbySub: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  nearbyDistText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  detailSheetCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.98)',
    borderRadius: RADII.xxl,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
        } as object)
      : {}),
    ...SHADOWS.floating,
  },
  pinnedHeader: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
  },
  sheetScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  sheetScrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 6,
    gap: 10,
  },
  pinnedFooter: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 14,
  },
  proximityBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: COLORS.visitedBg,
  },
  proximityBannerText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.visited,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  siteThumb: {
    width: 58,
    height: 58,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceMuted,
  },
  headerInfoCol: {
    flex: 1,
    gap: 3,
  },
  headerTopMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  cityLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  visitedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.visitedBg,
  },
  visitedBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.visited,
  },
  siteTitle: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 21,
    letterSpacing: -0.2,
    color: COLORS.ink,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
  },
  metricStrong: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
  },
  metricDot: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  metricMuted: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceMuted,
  },
  digestList: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.hairline,
    paddingVertical: 10,
    gap: 8,
  },
  digestRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  digestIcon: {
    marginTop: 2,
  },
  digestText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  actionsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 9,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  primaryActionText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  secondaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 6.5,
    paddingVertical: 9,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceTint,
  },
  secondaryActionText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  moreActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    paddingHorizontal: 5,
    paddingVertical: 9,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceTint,
  },
  moreActionText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
});
