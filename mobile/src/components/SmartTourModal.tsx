import { Text } from './Typography';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Bike,
  Car,
  ChevronLeft,
  ChevronRight,
  CloudSun,
  Footprints,
  Navigation,
  Sparkles,
  Utensils,
  WifiOff,
  X,
} from 'lucide-react-native';
import {
  HeritageCategory,
  HeritageSite,
  SupportedLanguage,
  TravelMode,
} from '../types/heritage';
import {
  TourPlanResponse,
  TourStopItem,
  fetchSmartTourPlan,
} from '../services/aiService';
import {
  WeatherSnapshot,
  toWeatherContextPayload,
} from '../services/weatherService';
import { formatDistance } from '../utils/geoUtils';
import { useSheetDragGesture } from '../hooks/useSheetDragGesture';
import { COLORS, RADII, SHADOWS } from '../theme';

export interface SmartTourModalProps {
  visible: boolean;
  userLocation: [number, number];
  selectedLanguage: SupportedLanguage;
  visitedSiteIds: string[];
  allSites: HeritageSite[];
  weather?: WeatherSnapshot | null;
  initialTravelMode?: TravelMode;
  onClose: () => void;
  onStartNavigateStop: (site: HeritageSite, travelMode?: TravelMode) => void;
  onSelectSite: (site: HeritageSite) => void;
}

const TIME_BUDGET_OPTIONS = [60, 90, 120, 180] as const;

const TRAVEL_MODES: TravelMode[] = ['walking', 'motorbike', 'car'];

const CATEGORY_ORDER: HeritageCategory[] = [
  'monument',
  'museum',
  'temple',
  'imperial',
  'ancient_town',
];

interface TourCopy {
  setupTitle: string;
  resultTitle: string;
  editBtn: string;
  closeA11y: string;
  travelLabel: string;
  durationLabel: string;
  interestsLabel: string;
  optionalTag: string;
  mealTitle: string;
  mealSubtitle: string;
  generateCta: string;
  generatingCta: string;
  offlineTitle: string;
  errorTitle: string;
  startCtaPrefix: string;
  dishesPrefix: string;
  rainShort: (pct: number) => string;
  formatBudget: (mins: number) => string;
  formatStay: (mins: number) => string;
  formatStopsSummary: (sites: number, hasMeal: boolean) => string;
  formatTotalMins: (mins: number) => string;
  formatSaved: (dist: string) => string;
  formatLeg: (modeLabel: string, dist: string, mins: number) => string;
  modes: Record<TravelMode, string>;
  categories: Record<HeritageCategory, string>;
}

const TOUR_COPY: Record<SupportedLanguage, TourCopy> = {
  vi: {
    setupTitle: 'Lập lịch trình',
    resultTitle: 'Lịch trình gợi ý',
    editBtn: 'Chỉnh lại',
    closeA11y: 'Đóng lập lịch trình',
    travelLabel: 'Di chuyển',
    durationLabel: 'Thời gian',
    interestsLabel: 'Sở thích',
    optionalTag: 'Tuỳ chọn',
    mealTitle: 'Gợi ý quán ngon',
    mealSubtitle: 'Thêm điểm ăn uống phù hợp khung giờ',
    generateCta: 'Tạo lịch trình',
    generatingCta: 'Đang tạo lịch trình…',
    offlineTitle: 'Đang ở chế độ ngoại tuyến',
    errorTitle: 'Chưa tạo được lịch trình',
    startCtaPrefix: 'Bắt đầu',
    dishesPrefix: 'Món gợi ý',
    rainShort: (pct) => `Mưa ${pct}%`,
    formatBudget: (mins) => (mins >= 120 ? `${mins / 60} giờ` : `${mins} phút`),
    formatStay: (mins) => `${mins} phút`,
    formatStopsSummary: (sites, hasMeal) =>
      `${sites} di sản${hasMeal ? ' · 1 điểm ăn uống' : ''}`,
    formatTotalMins: (mins) => `${mins} phút`,
    formatSaved: (dist) => `Rút ngắn ${dist}`,
    formatLeg: (modeLabel, dist, mins) => `${modeLabel} ${dist} · ${mins} phút`,
    modes: { walking: 'Đi bộ', motorbike: 'Xe máy', car: 'Ô tô' },
    categories: {
      monument: 'Di tích',
      museum: 'Bảo tàng',
      temple: 'Đền chùa',
      imperial: 'Dinh thự',
      ancient_town: 'Chợ & Phố cổ',
    },
  },
  en: {
    setupTitle: 'Plan a tour',
    resultTitle: 'Your itinerary',
    editBtn: 'Edit',
    closeA11y: 'Close tour planner',
    travelLabel: 'Transport',
    durationLabel: 'Duration',
    interestsLabel: 'Interests',
    optionalTag: 'Optional',
    mealTitle: 'Local food stop',
    mealSubtitle: 'Include a nearby dining spot along the way',
    generateCta: 'Create itinerary',
    generatingCta: 'Creating itinerary…',
    offlineTitle: 'Currently offline',
    errorTitle: 'Could not create itinerary',
    startCtaPrefix: 'Start',
    dishesPrefix: 'Try',
    rainShort: (pct) => `${pct}% rain`,
    formatBudget: (mins) => (mins >= 120 ? `${mins / 60} hrs` : `${mins} min`),
    formatStay: (mins) => `${mins} min`,
    formatStopsSummary: (sites, hasMeal) =>
      `${sites} stops${hasMeal ? ' · 1 food stop' : ''}`,
    formatTotalMins: (mins) => `${mins} min`,
    formatSaved: (dist) => `Saved ${dist}`,
    formatLeg: (modeLabel, dist, mins) => `${modeLabel} ${dist} · ${mins} min`,
    modes: { walking: 'Walk', motorbike: 'Scooter', car: 'Car' },
    categories: {
      monument: 'Landmarks',
      museum: 'Museums',
      temple: 'Temples',
      imperial: 'Palaces',
      ancient_town: 'Old Markets',
    },
  },
  fr: {
    setupTitle: 'Créer un itinéraire',
    resultTitle: 'Votre itinéraire',
    editBtn: 'Modifier',
    closeA11y: 'Fermer le planificateur',
    travelLabel: 'Déplacement',
    durationLabel: 'Durée',
    interestsLabel: 'Centres d’intérêt',
    optionalTag: 'Facultatif',
    mealTitle: 'Pause gourmande',
    mealSubtitle: 'Ajouter un bon restaurant sur le trajet',
    generateCta: 'Créer l’itinéraire',
    generatingCta: 'Création en cours…',
    offlineTitle: 'Mode hors ligne',
    errorTitle: 'Impossible de créer l’itinéraire',
    startCtaPrefix: 'Démarrer',
    dishesPrefix: 'À goûter',
    rainShort: (pct) => `Pluie ${pct}%`,
    formatBudget: (mins) => (mins >= 120 ? `${mins / 60} h` : `${mins} min`),
    formatStay: (mins) => `${mins} min`,
    formatStopsSummary: (sites, hasMeal) =>
      `${sites} sites${hasMeal ? ' · 1 pause repas' : ''}`,
    formatTotalMins: (mins) => `${mins} min`,
    formatSaved: (dist) => `${dist} économisés`,
    formatLeg: (modeLabel, dist, mins) => `${modeLabel} ${dist} · ${mins} min`,
    modes: { walking: 'À pied', motorbike: 'Scooter', car: 'Voiture' },
    categories: {
      monument: 'Monuments',
      museum: 'Musées',
      temple: 'Temples',
      imperial: 'Palais',
      ancient_town: 'Marchés',
    },
  },
  zh: {
    setupTitle: '规划行程',
    resultTitle: '推荐行程',
    editBtn: '调整',
    closeA11y: '关闭行程规划',
    travelLabel: '出行方式',
    durationLabel: '可用时间',
    interestsLabel: '偏好类型',
    optionalTag: '可选',
    mealTitle: '推荐美食站点',
    mealSubtitle: '按时段在沿途加入地道餐馆',
    generateCta: '生成行程',
    generatingCta: '正在生成行程…',
    offlineTitle: '当前处于离线状态',
    errorTitle: '暂无法生成行程',
    startCtaPrefix: '出发',
    dishesPrefix: '推荐菜品',
    rainShort: (pct) => `降雨 ${pct}%`,
    formatBudget: (mins) =>
      mins >= 120 ? `${mins / 60} 小时` : `${mins} 分钟`,
    formatStay: (mins) => `${mins} 分钟`,
    formatStopsSummary: (sites, hasMeal) =>
      `${sites} 处景点${hasMeal ? ' · 1 处美食' : ''}`,
    formatTotalMins: (mins) => `${mins} 分钟`,
    formatSaved: (dist) => `少走 ${dist}`,
    formatLeg: (modeLabel, dist, mins) => `${modeLabel} ${dist} · ${mins} 分钟`,
    modes: { walking: '步行', motorbike: '摩托', car: '驾车' },
    categories: {
      monument: '地标古迹',
      museum: '博物馆',
      temple: '寺庙',
      imperial: '宫殿',
      ancient_town: '老街市集',
    },
  },
  ja: {
    setupTitle: 'ルート作成',
    resultTitle: 'おすすめルート',
    editBtn: '変更',
    closeA11y: 'ルート作成を閉じる',
    travelLabel: '移動手段',
    durationLabel: '所要時間',
    interestsLabel: '興味のある分野',
    optionalTag: '任意',
    mealTitle: 'グルメ立ち寄り',
    mealSubtitle: '時間帯に合う周辺の名店を追加',
    generateCta: 'ルートを作成',
    generatingCta: 'ルートを作成中…',
    offlineTitle: 'オフラインです',
    errorTitle: 'ルートを作成できませんでした',
    startCtaPrefix: '案内開始',
    dishesPrefix: 'おすすめ',
    rainShort: (pct) => `降水 ${pct}%`,
    formatBudget: (mins) =>
      mins >= 120 ? `${mins / 60}時間` : `${mins}分`,
    formatStay: (mins) => `${mins}分`,
    formatStopsSummary: (sites, hasMeal) =>
      `${sites}か所${hasMeal ? ' · グルメ1軒' : ''}`,
    formatTotalMins: (mins) => `${mins}分`,
    formatSaved: (dist) => `${dist}短縮`,
    formatLeg: (modeLabel, dist, mins) => `${modeLabel} ${dist} · ${mins}分`,
    modes: { walking: '徒歩', motorbike: 'バイク', car: '車' },
    categories: {
      monument: '史跡',
      museum: '博物館',
      temple: '寺院',
      imperial: '宮殿',
      ancient_town: '市場・旧市街',
    },
  },
};

export const SmartTourModal: React.FC<SmartTourModalProps> = ({
  visible,
  userLocation,
  selectedLanguage,
  visitedSiteIds,
  allSites,
  weather = null,
  initialTravelMode = 'walking',
  onClose,
  onStartNavigateStop,
  onSelectSite,
}) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isDesktop = Platform.OS === 'web' && width >= 680;
  const copy = TOUR_COPY[selectedLanguage] || TOUR_COPY.vi;

  const [travelMode, setTravelMode] = useState<TravelMode>(initialTravelMode);
  const [availableMinutes, setAvailableMinutes] = useState<number>(120);
  const [selectedCategories, setSelectedCategories] = useState<
    HeritageCategory[]
  >([]);
  const [includeMealStop, setIncludeMealStop] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [plan, setPlan] = useState<TourPlanResponse | null>(null);
  const [step, setStep] = useState<'setup' | 'result'>('setup');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isOfflineError, setIsOfflineError] = useState<boolean>(false);

  useEffect(() => {
    if (visible) {
      setTravelMode(initialTravelMode);
      setStep(plan ? 'result' : 'setup');
    }
  }, [visible, initialTravelMode]);

  const toggleCategory = (cat: HeritageCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleGenerateTour = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    setIsOfflineError(false);

    const res = await fetchSmartTourPlan({
      lat: userLocation[0],
      lng: userLocation[1],
      available_minutes: availableMinutes,
      start_hour: new Date().getHours(),
      preferred_categories: selectedCategories,
      visited_site_ids: visitedSiteIds,
      include_meal_stop: includeMealStop,
      language: selectedLanguage,
      max_stops: availableMinutes >= 150 ? 6 : 4,
      travel_mode: travelMode,
      weather_context: toWeatherContextPayload(weather),
    });

    setIsLoading(false);

    if (res.ok) {
      setPlan(res.data);
      setStep('result');
    } else {
      setErrorMsg(res.error);
      setIsOfflineError(res.isOffline);
    }
  };

  const firstHeritageStop: TourStopItem | undefined = plan?.stops.find(
    (s) => s.stop_type === 'heritage'
  );
  const firstHeritageSite = firstHeritageStop
    ? allSites.find((s) => s.id === firstHeritageStop.site_id)
    : undefined;

  const handleStartFirstStop = () => {
    if (!firstHeritageSite) return;
    onClose();
    onStartNavigateStop(firstHeritageSite, plan?.travel_mode || travelMode);
  };

  const activePlanMode: TravelMode = plan?.travel_mode || travelMode;
  const activeModeLabel = copy.modes[activePlanMode] || copy.modes.walking;

  const handleOpenStopDetail = (stop: TourStopItem) => {
    const matched = allSites.find((s) => s.id === stop.site_id);
    if (!matched) return;
    onClose();
    onSelectSite(matched);
  };

  const weatherSummaryLine = weather
    ? selectedLanguage === 'vi'
      ? `${Math.round(weather.temperatureC)}°C · ${weather.conditionLabelVi} · ${copy.rainShort(weather.rainProbabilityPercent)}`
      : `${Math.round(weather.temperatureC)}°C · ${copy.rainShort(weather.rainProbabilityPercent)}`
    : null;

  const weatherAdviceShort =
    weather && selectedLanguage === 'vi' && weather.aiTourAdvice?.headlineVi
      ? weather.aiTourAdvice.headlineVi
      : null;

  const showingResult = step === 'result' && Boolean(plan);

  const sheetDrag = useSheetDragGesture({
    enabled: !isDesktop && visible,
    allowDragDown: true,
    allowDragUp: false,
    dismissOnSwipeDown: true,
    onSwipeDown: onClose,
    resetKey: `${visible}-${step}`,
  });

  return (
    <Modal
      visible={visible}
      transparent
      animationType={isDesktop ? 'fade' : 'slide'}
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.backdrop,
          isDesktop ? styles.backdropDesktop : styles.backdropMobile,
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel={copy.closeA11y}
        />

        <Animated.View
          style={[
            styles.sheet,
            isDesktop
              ? styles.sheetDesktop
              : [
                  styles.sheetMobile,
                  { paddingBottom: Math.max(insets.bottom, 12) },
                  sheetDrag.animatedSheetStyle,
                ],
          ]}
        >
          {!isDesktop && (
            <View
              {...sheetDrag.panHandlers}
              style={[styles.grabberWrap, sheetDrag.grabberWebStyle]}
              accessibilityRole="adjustable"
              accessibilityLabel={copy.closeA11y}
            >
              <View style={styles.grabber} />
            </View>
          )}

          {/* Clean Flat Header */}
          <View style={styles.header}>
            {showingResult ? (
              <TouchableOpacity
                onPress={() => setStep('setup')}
                style={styles.backBtn}
                activeOpacity={0.7}
              >
                <ChevronLeft size={18} color={COLORS.accentDeep} strokeWidth={2.2} />
                <Text style={styles.backBtnText}>{copy.editBtn}</Text>
              </TouchableOpacity>
            ) : null}

            <Text
              style={[
                styles.headerTitle,
                showingResult && styles.headerTitleCentered,
              ]}
              numberOfLines={1}
            >
              {showingResult ? copy.resultTitle : copy.setupTitle}
            </Text>

            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityLabel={copy.closeA11y}
              activeOpacity={0.75}
            >
              <X size={16} color={COLORS.inkSecondary} strokeWidth={2.2} />
            </TouchableOpacity>
          </View>

          {/* Body: Step 1 (Setup) OR Step 2 (Result) */}
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {!showingResult ? (
              <>
                {/* Sleek 1-Line Weather Strip */}
                {weatherSummaryLine && (
                  <View style={styles.weatherStrip}>
                    <CloudSun
                      size={16}
                      color={COLORS.accentDeep}
                      strokeWidth={2}
                      style={{ marginTop: 1 }}
                    />
                    <View style={styles.weatherTextCol}>
                      <Text style={styles.weatherLine} numberOfLines={1}>
                        {weatherSummaryLine}
                      </Text>
                      {weatherAdviceShort && (
                        <Text style={styles.weatherHint} numberOfLines={1}>
                          {weatherAdviceShort}
                        </Text>
                      )}
                    </View>
                  </View>
                )}

                {/* Travel Mode — iOS Segmented Control */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>{copy.travelLabel}</Text>
                  <View style={styles.segmentedTrack}>
                    {TRAVEL_MODES.map((modeId) => {
                      const active = travelMode === modeId;
                      const iconColor = active ? COLORS.ink : COLORS.inkMuted;
                      return (
                        <TouchableOpacity
                          key={modeId}
                          onPress={() => setTravelMode(modeId)}
                          style={[
                            styles.segmentedItem,
                            active && styles.segmentedItemActive,
                          ]}
                          activeOpacity={0.8}
                        >
                          {modeId === 'walking' ? (
                            <Footprints size={14} color={iconColor} strokeWidth={2} />
                          ) : modeId === 'motorbike' ? (
                            <Bike size={14} color={iconColor} strokeWidth={2} />
                          ) : (
                            <Car size={14} color={iconColor} strokeWidth={2} />
                          )}
                          <Text
                            style={[
                              styles.segmentedText,
                              active && styles.segmentedTextActive,
                            ]}
                            numberOfLines={1}
                          >
                            {copy.modes[modeId]}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Duration — Clean 4-Pill Row */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>{copy.durationLabel}</Text>
                  <View style={styles.durationRow}>
                    {TIME_BUDGET_OPTIONS.map((mins) => {
                      const active = availableMinutes === mins;
                      return (
                        <TouchableOpacity
                          key={mins}
                          onPress={() => setAvailableMinutes(mins)}
                          style={[
                            styles.durationPill,
                            active && styles.durationPillActive,
                          ]}
                          activeOpacity={0.8}
                        >
                          <Text
                            style={[
                              styles.durationText,
                              active && styles.durationTextActive,
                            ]}
                            numberOfLines={1}
                          >
                            {copy.formatBudget(mins)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Interests — Optional Soft Pills */}
                <View style={styles.fieldGroup}>
                  <View style={styles.fieldLabelRow}>
                    <Text style={styles.fieldLabel}>{copy.interestsLabel}</Text>
                    <Text style={styles.optionalTag}>{copy.optionalTag}</Text>
                  </View>
                  <View style={styles.categoryWrap}>
                    {CATEGORY_ORDER.map((catId) => {
                      const active = selectedCategories.includes(catId);
                      return (
                        <TouchableOpacity
                          key={catId}
                          onPress={() => toggleCategory(catId)}
                          style={[
                            styles.catPill,
                            active && styles.catPillActive,
                          ]}
                          activeOpacity={0.78}
                        >
                          <Text
                            style={[
                              styles.catPillText,
                              active && styles.catPillTextActive,
                            ]}
                          >
                            {copy.categories[catId]}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Clean Food Stop Row */}
                <View style={styles.mealRow}>
                  <View style={styles.mealTextCol}>
                    <Text style={styles.mealTitle}>{copy.mealTitle}</Text>
                    <Text style={styles.mealSubtitle} numberOfLines={1}>
                      {copy.mealSubtitle}
                    </Text>
                  </View>
                  <Switch
                    value={includeMealStop}
                    onValueChange={setIncludeMealStop}
                    trackColor={{
                      false: COLORS.borderStrong,
                      true: COLORS.accent,
                    }}
                    thumbColor={COLORS.white}
                  />
                </View>

                {/* Offline / Error Banner */}
                {errorMsg && (
                  <View style={styles.errorBanner}>
                    <WifiOff size={15} color={COLORS.amber} />
                    <View style={styles.errorTextCol}>
                      <Text style={styles.errorTitle}>
                        {isOfflineError ? copy.offlineTitle : copy.errorTitle}
                      </Text>
                      <Text style={styles.errorBody}>{errorMsg}</Text>
                    </View>
                  </View>
                )}
              </>
            ) : (
              plan && (
                <>
                  {/* Flat Summary Strip */}
                  <View style={styles.resultSummary}>
                    <View style={styles.resultTopRow}>
                      <Text style={styles.resultHeadline}>
                        {copy.formatStopsSummary(
                          plan.total_sites,
                          plan.meal_stop_included
                        )}
                      </Text>
                      {plan.distance_saved_meters > 0 && (
                        <View style={styles.savedPill}>
                          <Text style={styles.savedPillText}>
                            {copy.formatSaved(
                              formatDistance(plan.distance_saved_meters)
                            )}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.resultMetrics}>
                      {copy.formatTotalMins(plan.total_duration_minutes)} ·{' '}
                      {activeModeLabel}{' '}
                      {formatDistance(plan.total_walking_meters)} (
                      {copy.formatTotalMins(plan.total_walking_minutes)})
                    </Text>
                  </View>

                  {/* Clean Apple-Style Connected Timeline */}
                  <View style={styles.timeline}>
                    {plan.stops.map((stop, idx) => {
                      const isMeal = stop.stop_type === 'meal';
                      const isLast = idx === plan.stops.length - 1;
                      const primaryReason = stop.reasons?.[0] || null;
                      return (
                        <TouchableOpacity
                          key={`${stop.order}-${stop.site_id}`}
                          activeOpacity={isMeal ? 1 : 0.72}
                          onPress={() => !isMeal && handleOpenStopDetail(stop)}
                          style={styles.stopRow}
                        >
                          <View style={styles.timelineRail}>
                            <View
                              style={[
                                styles.nodeCircle,
                                isMeal && styles.nodeCircleMeal,
                              ]}
                            >
                              {isMeal ? (
                                <Utensils size={12} color={COLORS.white} />
                              ) : (
                                <Text style={styles.nodeNumber}>
                                  {stop.order}
                                </Text>
                              )}
                            </View>
                            {!isLast && <View style={styles.railLine} />}
                          </View>

                          <View
                            style={[
                              styles.stopContent,
                              !isLast && styles.stopContentBorder,
                            ]}
                          >
                            <View style={styles.stopMetaRow}>
                              <Text style={styles.stopTime}>
                                {stop.arrival_time} – {stop.departure_time}
                              </Text>
                              <Text style={styles.stopDuration}>
                                · {copy.formatStay(stop.stay_minutes)}
                              </Text>
                            </View>

                            <View style={styles.stopTitleRow}>
                              <Text style={styles.stopName} numberOfLines={2}>
                                {stop.name}
                              </Text>
                              {!isMeal && (
                                <ChevronRight
                                  size={16}
                                  color={COLORS.inkMuted}
                                />
                              )}
                            </View>

                            <Text style={styles.stopLeg}>
                              {copy.formatLeg(
                                activeModeLabel,
                                formatDistance(stop.walk_from_prev_meters),
                                stop.walk_from_prev_minutes
                              )}
                            </Text>

                            {isMeal && stop.specialty_dishes.length > 0 && (
                              <Text style={styles.stopDishes} numberOfLines={1}>
                                {copy.dishesPrefix}:{' '}
                                {stop.specialty_dishes.join(' · ')}
                              </Text>
                            )}

                            {primaryReason && (
                              <Text style={styles.stopReason} numberOfLines={2}>
                                {primaryReason}
                              </Text>
                            )}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )
            )}
          </ScrollView>

          {/* Pinned Bottom Primary CTA */}
          <View style={styles.footer}>
            {!showingResult ? (
              <TouchableOpacity
                onPress={handleGenerateTour}
                disabled={isLoading}
                style={[
                  styles.primaryBtn,
                  isLoading && styles.primaryBtnDisabled,
                ]}
                activeOpacity={0.85}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color={COLORS.onAccent} />
                ) : (
                  <Sparkles size={16} color={COLORS.onAccent} strokeWidth={2} />
                )}
                <Text style={styles.primaryBtnText}>
                  {isLoading ? copy.generatingCta : copy.generateCta}
                </Text>
              </TouchableOpacity>
            ) : firstHeritageSite ? (
              <TouchableOpacity
                onPress={handleStartFirstStop}
                style={styles.primaryBtn}
                activeOpacity={0.85}
              >
                <Navigation size={15} color={COLORS.onAccent} strokeWidth={2.2} />
                <Text style={styles.primaryBtnText} numberOfLines={1}>
                  {copy.startCtaPrefix} · {firstHeritageStop?.name}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 20, 0.36)',
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
        } as object)
      : {}),
  },
  backdropDesktop: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  backdropMobile: {
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
    ...SHADOWS.floating,
  },
  sheetDesktop: {
    width: '100%',
    maxWidth: 448,
    maxHeight: '86%',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sheetMobile: {
    width: '100%',
    maxHeight: '88%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  grabberWrap: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.borderStrong,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    gap: 10,
  },
  headerTitle: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: COLORS.ink,
  },
  headerTitleCentered: {
    textAlign: 'center',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
    paddingRight: 4,
  },
  backBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 16,
    gap: 18,
  },
  weatherStrip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  weatherTextCol: {
    flex: 1,
    gap: 2,
  },
  weatherLine: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  weatherHint: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  fieldGroup: {
    gap: 9,
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  optionalTag: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  segmentedTrack: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 13,
    padding: 3,
    gap: 3,
  },
  segmentedItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 10,
  },
  segmentedItemActive: {
    backgroundColor: COLORS.surface,
    ...SHADOWS.card,
  },
  segmentedText: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.inkMuted,
  },
  segmentedTextActive: {
    fontWeight: '700',
    color: COLORS.ink,
  },
  durationRow: {
    flexDirection: 'row',
    gap: 7,
  },
  durationPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9.5,
    borderRadius: 12,
    backgroundColor: COLORS.bg,
  },
  durationPillActive: {
    backgroundColor: COLORS.accent,
  },
  durationText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  durationTextActive: {
    color: COLORS.onAccent,
    fontWeight: '700',
  },
  categoryWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  catPill: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
  },
  catPillActive: {
    backgroundColor: COLORS.accentSoft,
  },
  catPillText: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  catPillTextActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  mealRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  mealTextCol: {
    flex: 1,
    gap: 2,
  },
  mealTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
  },
  mealSubtitle: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: COLORS.amberBg,
    borderRadius: 14,
    padding: 12,
  },
  errorTextCol: {
    flex: 1,
    gap: 2,
  },
  errorTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  errorBody: {
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.inkSecondary,
  },
  resultSummary: {
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 4,
  },
  resultTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  resultHeadline: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  savedPill: {
    backgroundColor: COLORS.visitedBg,
    borderRadius: RADII.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  savedPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.visited,
  },
  resultMetrics: {
    fontSize: 12.5,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  timeline: {
    paddingTop: 2,
  },
  stopRow: {
    flexDirection: 'row',
    gap: 12,
  },
  timelineRail: {
    width: 26,
    alignItems: 'center',
  },
  nodeCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  nodeCircleMeal: {
    backgroundColor: COLORS.amber,
  },
  nodeNumber: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '700',
  },
  railLine: {
    flex: 1,
    width: 2,
    backgroundColor: COLORS.hairline,
    marginVertical: 4,
  },
  stopContent: {
    flex: 1,
    paddingBottom: 16,
    gap: 3,
  },
  stopContentBorder: {
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  stopMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  stopTime: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
    fontVariant: ['tabular-nums'],
  },
  stopDuration: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  stopTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  stopName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: COLORS.ink,
  },
  stopLeg: {
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  stopDishes: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accentDeep,
    marginTop: 2,
  },
  stopReason: {
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.inkMuted,
    marginTop: 2,
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
    paddingHorizontal: 16,
    backgroundColor: COLORS.accent,
  },
  primaryBtnDisabled: {
    opacity: 0.65,
  },
  primaryBtnText: {
    color: COLORS.onAccent,
    fontSize: 14.5,
    fontWeight: '700',
    flexShrink: 1,
  },
});
