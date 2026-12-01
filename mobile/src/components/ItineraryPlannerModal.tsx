import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  Bike,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Clock,
  CloudRain,
  Compass,
  Footprints,
  Lock,
  Navigation,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Sun,
  Unlock,
  Utensils,
  X,
} from 'lucide-react-native';
import {
  EXPERIENCE_TAG_OPTIONS,
  LEAF_GEO_ZONES,
} from '../constants/tourTaxonomy';
import {
  HeritageSite,
  SupportedLanguage,
  TravelMode,
} from '../types/heritage';
import { MapHazardItem } from '../types/hazards';
import {
  ItineraryPace,
  ItineraryReplanResponse,
  ItineraryTimelineItem,
  ItineraryTransport,
  ItineraryWeather,
  MultiDayItineraryResponse,
} from '../types/itinerary';
import {
  extractWeatherHazardContext,
  fetchActiveHazards,
} from '../services/hazardsService';
import {
  requestItineraryReplan,
  requestMultiDayItinerary,
} from '../services/itineraryPlanner';
import { WeatherSnapshot } from '../services/weatherService';
import { ADMIN_SANS_FONT, COLORS, RADII, SHADOWS, SPACING } from '../theme';

export interface ItineraryPlannerModalProps {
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

const DAY_OPTIONS = [1, 2, 3, 4, 5] as const;

const ZONE_PICKER_OPTIONS: Array<{ path: string; label: string }> = [
  { path: 'hcm', label: 'Toàn TP.HCM' },
  ...LEAF_GEO_ZONES.map((z) => ({
    path: z.path,
    label: z.accessType === 'island' ? `${z.labelVi} (Đảo)` : z.labelVi,
  })),
];

const PACE_OPTIONS: Array<{ id: ItineraryPace; label: string }> = [
  { id: 'relaxed', label: 'Thong thả' },
  { id: 'balanced', label: 'Cân bằng' },
  { id: 'packed', label: 'Khám phá tối đa' },
];

const TRANSPORT_OPTIONS: Array<{
  id: ItineraryTransport;
  label: string;
}> = [
  { id: 'walking', label: 'Đi bộ' },
  { id: 'motorbike', label: 'Xe máy' },
  { id: 'car', label: 'Ô tô' },
];

const MEAL_SLOT_LABELS: Record<string, string> = {
  breakfast: 'Bữa sáng',
  lunch: 'Bữa trưa',
  cafe: 'Cà phê nghỉ chân',
  dinner: 'Bữa tối',
};

function formatVnd(amount: number): string {
  if (!amount || amount <= 0) return 'Miễn phí';
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`;
}

export const ItineraryPlannerModal: React.FC<ItineraryPlannerModalProps> = ({
  visible,
  userLocation,
  selectedLanguage,
  visitedSiteIds,
  allSites,
  weather = null,
  initialTravelMode = 'motorbike',
  onClose,
  onStartNavigateStop,
  onSelectSite,
}) => {
  const [numDays, setNumDays] = useState<number>(2);
  const [zonePath, setZonePath] = useState<string>('hcm');
  const [transportMode, setTransportMode] = useState<ItineraryTransport>(
    initialTravelMode === 'walking'
      ? 'walking'
      : initialTravelMode === 'car'
        ? 'car'
        : 'motorbike'
  );
  const [pace, setPace] = useState<ItineraryPace>('balanced');
  const [selectedTags, setSelectedTags] = useState<string[]>([
    'history',
    'architecture',
  ]);
  const [includeMeals, setIncludeMeals] = useState<boolean>(true);
  const [excludeVisited, setExcludeVisited] = useState<boolean>(false);
  const [configCollapsed, setConfigCollapsed] = useState<boolean>(false);

  const [activeHazards, setActiveHazards] = useState<MapHazardItem[]>([]);
  const [plan, setPlan] = useState<MultiDayItineraryResponse | null>(null);
  const [plannedWeatherByDay, setPlannedWeatherByDay] = useState<
    ItineraryWeather[]
  >(['clear', 'clear']);
  const [activeDayIndex, setActiveDayIndex] = useState<number>(1);
  const [isPlanning, setIsPlanning] = useState<boolean>(false);
  const [fromBackend, setFromBackend] = useState<boolean>(false);

  // Mid-trip interactive states
  const [completedSiteIds, setCompletedSiteIds] = useState<string[]>([]);
  const [lockedSiteIds, setLockedSiteIds] = useState<string[]>([]);
  const [droppedSiteIds, setDroppedSiteIds] = useState<string[]>([]);
  const [replanProposal, setReplanProposal] =
    useState<ItineraryReplanResponse | null>(null);
  const [isReplanning, setIsReplanning] = useState<boolean>(false);

  const liveWeatherCondition = useMemo<ItineraryWeather>(() => {
    const ctx = extractWeatherHazardContext(weather);
    if (ctx.weatherCondition === 'storm') return 'storm';
    if (ctx.weatherCondition === 'rain') return 'rain';
    if ((weather?.apparentTemperatureC || 30) >= 37) return 'extreme_heat';
    return ctx.weatherCondition === 'cloudy' ? 'cloudy' : 'clear';
  }, [weather]);

  useEffect(() => {
    if (!visible) return;
    void fetchActiveHazards({ weather, zonePath }).then(setActiveHazards);
  }, [visible, weather, zonePath]);

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleGeneratePlan = useCallback(async () => {
    setIsPlanning(true);
    setReplanProposal(null);
    setCompletedSiteIds([]);
    setLockedSiteIds([]);
    setDroppedSiteIds([]);
    try {
      const hazardsNow = await fetchActiveHazards({ weather, zonePath });
      setActiveHazards(hazardsNow);
      const wVector: ItineraryWeather[] = Array.from(
        { length: numDays },
        (_, idx) => (idx === 0 ? liveWeatherCondition : 'clear')
      );
      setPlannedWeatherByDay(wVector);
      const res = await requestMultiDayItinerary(
        {
          numDays,
          zonePath,
          startLat: userLocation[0],
          startLng: userLocation[1],
          transportMode,
          pace,
          preferredTags: selectedTags,
          includeMeals,
          excludeVisited,
          visitedSiteIds,
          weatherByDay: wVector,
          language: selectedLanguage,
        },
        allSites,
        hazardsNow
      );
      setPlan(res.plan);
      setFromBackend(res.fromBackend);
      setActiveDayIndex(1);
      setConfigCollapsed(true);
    } finally {
      setIsPlanning(false);
    }
  }, [
    allSites,
    excludeVisited,
    includeMeals,
    liveWeatherCondition,
    numDays,
    pace,
    selectedLanguage,
    selectedTags,
    transportMode,
    userLocation,
    visitedSiteIds,
    weather,
    zonePath,
  ]);

  const triggerReplan = useCallback(
    async (override: {
      liveToday?: ItineraryWeather;
      trafficFactor?: number;
      includeFloodHazards?: boolean;
      nextCompleted?: string[];
      nextLocked?: string[];
      nextDropped?: string[];
      autoApply?: boolean;
    }) => {
      if (!plan) return;
      setIsReplanning(true);
      try {
        const comp = override.nextCompleted ?? completedSiteIds;
        const lock = override.nextLocked ?? lockedSiteIds;
        const drop = override.nextDropped ?? droppedSiteIds;
        const dayObj =
          plan.days.find((d) => d.dayIndex === activeDayIndex) || plan.days[0];
        const daySiteItems = (dayObj?.timeline || []).filter(
          (it) => it.itemType === 'site'
        );
        const origIndoor = daySiteItems.length
          ? daySiteItems.filter((it) => it.spaceType === 'indoor').length /
            daySiteItems.length
          : 0;

        const remIds: string[] = [];
        plan.days
          .filter((d) => d.dayIndex >= activeDayIndex)
          .forEach((d) =>
            d.timeline.forEach((it) => {
              if (
                it.itemType === 'site' &&
                it.siteId &&
                !comp.includes(it.siteId)
              ) {
                remIds.push(it.siteId);
              }
            })
          );

        const nextLiveWeather: ItineraryWeather[] = Array.from(
          { length: plan.numDays },
          (_, i) =>
            i === activeDayIndex - 1
              ? override.liveToday || liveWeatherCondition
              : plannedWeatherByDay[i] || 'clear'
        );

        const hazardsForReplan = override.includeFloodHazards
          ? await fetchActiveHazards({
              weather: {
                ...(weather || {
                  lat: userLocation[0],
                  lng: userLocation[1],
                  fetchedAt: new Date().toISOString(),
                  isLive: false,
                  temperatureC: 28,
                  apparentTemperatureC: 30,
                  humidityPercent: 88,
                  rainProbabilityPercent: 90,
                  next3HoursRainMaxPercent: 90,
                  precipitationMm: 14,
                  windSpeedKmh: 24,
                  uvIndex: 2,
                  weatherCode: 65,
                  conditionKind: 'rain',
                  conditionLabelVi: 'Mưa lớn',
                  hourlyPreview: [],
                  aiTourAdvice: {
                    indoorPreferred: true,
                    comfortLevel: 'rain_alert',
                    headlineVi: 'Mưa lớn',
                    detailVi: '',
                  },
                }),
                conditionKind: 'rain',
                precipitationMm: 14,
                rainProbabilityPercent: 90,
              },
              zonePath: plan.zonePath,
            })
          : activeHazards;

        const lastCompletedStop = [...daySiteItems]
          .reverse()
          .find((it) => it.siteId && comp.includes(it.siteId));
        const curLat = lastCompletedStop ? lastCompletedStop.lat : userLocation[0];
        const curLng = lastCompletedStop ? lastCompletedStop.lng : userLocation[1];
        const curTime = lastCompletedStop
          ? lastCompletedStop.departureTime
          : '09:30';

        const { result } = await requestItineraryReplan(
          {
            itineraryId: plan.itineraryId,
            zonePath: plan.zonePath,
            numDays: plan.numDays,
            currentDayIndex: activeDayIndex,
            currentTime: curTime,
            currentLat: curLat,
            currentLng: curLng,
            transportMode: plan.transportMode,
            pace: plan.pace,
            preferredTags: selectedTags,
            includeMeals,
            completedSiteIds: comp,
            lockedSiteIds: lock,
            droppedSiteIds: drop,
            plannedWeatherByDay,
            liveWeatherByDay: nextLiveWeather,
            precipitationProb:
              override.liveToday === 'rain' || override.liveToday === 'storm'
                ? 85
                : 15,
            windKmh: override.liveToday === 'storm' ? 52 : 14,
            trafficDelayFactor: override.trafficFactor || 1.0,
            originalRemainingSiteIds: remIds,
            originalIndoorRatio: origIndoor,
            language: selectedLanguage,
          },
          allSites,
          hazardsForReplan
        );

        if (override.autoApply) {
          applyReplanPlan(result.recommendedPlan, nextLiveWeather);
        } else {
          setReplanProposal(result);
        }
      } finally {
        setIsReplanning(false);
      }
    },
    [
      activeDayIndex,
      activeHazards,
      allSites,
      completedSiteIds,
      droppedSiteIds,
      includeMeals,
      liveWeatherCondition,
      lockedSiteIds,
      plan,
      plannedWeatherByDay,
      selectedLanguage,
      selectedTags,
      userLocation,
      weather,
    ]
  );

  const applyReplanPlan = (
    nextSubPlan: MultiDayItineraryResponse,
    nextWeatherVec?: ItineraryWeather[]
  ) => {
    setPlan((prev) => {
      if (!prev) return nextSubPlan;
      const pastDays = prev.days.filter((d) => d.dayIndex < activeDayIndex);
      const currentDayPrev = prev.days.find((d) => d.dayIndex === activeDayIndex);
      const frozenItems = (currentDayPrev?.timeline || []).filter(
        (it) => it.itemType === 'site' && it.siteId && completedSiteIds.includes(it.siteId)
      );
      const mergedDays = nextSubPlan.days.map((d, idx) => {
        if (idx === 0 && frozenItems.length > 0) {
          const combined = [...frozenItems, ...d.timeline].map((it, i) => ({
            ...it,
            order: i + 1,
          }));
          return { ...d, timeline: combined };
        }
        return d;
      });
      return {
        ...nextSubPlan,
        numDays: prev.numDays,
        days: [...pastDays, ...mergedDays],
      };
    });
    if (nextWeatherVec) setPlannedWeatherByDay(nextWeatherVec);
    setReplanProposal(null);
  };

  const handleToggleCompleted = (siteId: string) => {
    setCompletedSiteIds((prev) =>
      prev.includes(siteId)
        ? prev.filter((id) => id !== siteId)
        : [...prev, siteId]
    );
  };

  const handleToggleLocked = (siteId: string) => {
    setLockedSiteIds((prev) =>
      prev.includes(siteId)
        ? prev.filter((id) => id !== siteId)
        : [...prev, siteId]
    );
  };

  const handleDropAndSwapSite = (siteId: string) => {
    const nextDropped = Array.from(new Set([...droppedSiteIds, siteId]));
    setDroppedSiteIds(nextDropped);
    void triggerReplan({ nextDropped, autoApply: true });
  };

  const handleNavigateTimelineItem = (item: ItineraryTimelineItem) => {
    if (!item.siteId) return;
    const found = allSites.find((s) => s.id === item.siteId);
    if (!found) return;
    onClose();
    onStartNavigateStop(
      found,
      transportMode === 'walking'
        ? 'walking'
        : transportMode === 'car'
          ? 'car'
          : 'motorbike'
    );
  };

  const handleInspectTimelineItem = (item: ItineraryTimelineItem) => {
    if (!item.siteId) return;
    const found = allSites.find((s) => s.id === item.siteId);
    if (!found) return;
    onClose();
    onSelectSite(found);
  };

  const currentDay = useMemo(
    () =>
      plan?.days.find((d) => d.dayIndex === activeDayIndex) ||
      plan?.days[0] ||
      null,
    [plan, activeDayIndex]
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerTitleRow}>
            <View style={styles.headerIconCircle}>
              <Compass size={17} color={COLORS.white} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>
                Lập Lịch Trình Thông Minh (1–5 Ngày)
              </Text>
              <Text style={styles.headerSub}>
                TOPTW + ILS · Thời tiết, Giờ mở cửa, Ẩm thực &amp; Né ngập realtime
              </Text>
            </View>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <X size={20} color={COLORS.ink} />
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
        >
          {/* Setup Card (Collapsible after generating) */}
          <View style={styles.card}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setConfigCollapsed((c) => !c)}
              style={styles.cardHeaderRow}
            >
              <View style={styles.cardTitleRow}>
                <Calendar size={15} color={COLORS.accent} />
                <Text style={styles.cardTitle}>
                  Thiết lập hành trình ({numDays} ngày ·{' '}
                  {ZONE_PICKER_OPTIONS.find((z) => z.path === zonePath)?.label ||
                    'TP.HCM'}
                  )
                </Text>
              </View>
              <Text style={styles.toggleText}>
                {configCollapsed ? 'Mở tùy chỉnh' : 'Thu gọn'}
              </Text>
            </TouchableOpacity>

            {!configCollapsed && (
              <View style={styles.configBody}>
                {/* 1. Number of Days */}
                <View style={styles.block}>
                  <Text style={styles.label}>Số ngày du lịch</Text>
                  <View style={styles.chipWrap}>
                    {DAY_OPTIONS.map((d) => {
                      const active = numDays === d;
                      return (
                        <TouchableOpacity
                          key={d}
                          onPress={() => setNumDays(d)}
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              active && styles.chipTextActive,
                            ]}
                          >
                            {d} ngày
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* 2. Hierarchical Geo-Zone */}
                <View style={styles.block}>
                  <Text style={styles.label}>
                    Khu vực phân cấp (chọn TP.HCM sẽ tự gộp các vùng con)
                  </Text>
                  <View style={styles.chipWrap}>
                    {ZONE_PICKER_OPTIONS.map((z) => {
                      const active = zonePath === z.path;
                      return (
                        <TouchableOpacity
                          key={z.path}
                          onPress={() => setZonePath(z.path)}
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              active && styles.chipTextActive,
                            ]}
                          >
                            {z.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* 3. Transport Mode */}
                <View style={styles.block}>
                  <Text style={styles.label}>Phương tiện di chuyển</Text>
                  <View style={styles.chipWrap}>
                    {TRANSPORT_OPTIONS.map((t) => {
                      const active = transportMode === t.id;
                      return (
                        <TouchableOpacity
                          key={t.id}
                          onPress={() => setTransportMode(t.id)}
                          style={[
                            styles.chip,
                            styles.iconChip,
                            active && styles.chipActive,
                          ]}
                        >
                          {t.id === 'walking' ? (
                            <Footprints
                              size={13}
                              color={active ? COLORS.white : COLORS.inkSecondary}
                            />
                          ) : t.id === 'car' ? (
                            <Car
                              size={13}
                              color={active ? COLORS.white : COLORS.inkSecondary}
                            />
                          ) : (
                            <Bike
                              size={13}
                              color={active ? COLORS.white : COLORS.inkSecondary}
                            />
                          )}
                          <Text
                            style={[
                              styles.chipText,
                              active && styles.chipTextActive,
                            ]}
                          >
                            {t.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* 4. Pace */}
                <View style={styles.block}>
                  <Text style={styles.label}>Nhịp độ tham quan</Text>
                  <View style={styles.chipWrap}>
                    {PACE_OPTIONS.map((p) => {
                      const active = pace === p.id;
                      return (
                        <TouchableOpacity
                          key={p.id}
                          onPress={() => setPace(p.id)}
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              active && styles.chipTextActive,
                            ]}
                          >
                            {p.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* 5. Experience Tags */}
                <View style={styles.block}>
                  <Text style={styles.label}>Chủ đề trải nghiệm ưu tiên</Text>
                  <View style={styles.chipWrap}>
                    {EXPERIENCE_TAG_OPTIONS.map((tag) => {
                      const active = selectedTags.includes(tag.id);
                      return (
                        <TouchableOpacity
                          key={tag.id}
                          onPress={() => toggleTag(tag.id)}
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              active && styles.chipTextActive,
                            ]}
                          >
                            {tag.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* 6. Switches */}
                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>
                    Tự động chèn quán ăn sáng / trưa / cà phê / tối
                  </Text>
                  <Switch
                    value={includeMeals}
                    onValueChange={setIncludeMeals}
                    trackColor={{ false: COLORS.border, true: COLORS.accent }}
                    thumbColor={COLORS.white}
                  />
                </View>

                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>
                    Ẩn các di tích đã check-in ({visitedSiteIds.length})
                  </Text>
                  <Switch
                    value={excludeVisited}
                    onValueChange={setExcludeVisited}
                    trackColor={{ false: COLORS.border, true: COLORS.accent }}
                    thumbColor={COLORS.white}
                  />
                </View>

                <TouchableOpacity
                  activeOpacity={0.86}
                  disabled={isPlanning}
                  onPress={() => void handleGeneratePlan()}
                  style={styles.primaryBtn}
                >
                  {isPlanning ? (
                    <ActivityIndicator size="small" color={COLORS.white} />
                  ) : (
                    <Sparkles size={15} color={COLORS.white} />
                  )}
                  <Text style={styles.primaryBtnText}>
                    {isPlanning
                      ? 'Đang tối ưu lộ trình TOPTW + ILS…'
                      : 'Tạo lịch trình thông minh'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* Generated Plan Section */}
          {plan && (
            <>
              {/* Summary Metrics */}
              <View style={styles.summaryStrip}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricVal}>{plan.summary.totalSites}</Text>
                  <Text style={styles.metricLbl}>Di tích</Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricVal}>{plan.summary.totalMeals}</Text>
                  <Text style={styles.metricLbl}>Bữa ăn</Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricVal}>
                    {plan.summary.totalDistanceKm}km
                  </Text>
                  <Text style={styles.metricLbl}>Quãng đường</Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricVal}>
                    {formatVnd(plan.summary.estimatedTotalVnd)}
                  </Text>
                  <Text style={styles.metricLbl}>
                    Ước tính ({plan.summary.solverRuntimeMs}ms)
                  </Text>
                </View>
              </View>

              {/* Warnings */}
              {plan.warnings.length > 0 && (
                <View style={styles.warningBox}>
                  <AlertTriangle size={14} color="#B45309" />
                  <View style={{ flex: 1, gap: 3 }}>
                    {plan.warnings.map((w, idx) => (
                      <Text key={idx} style={styles.warningText}>
                        {w}
                      </Text>
                    ))}
                  </View>
                </View>
              )}

              {/* Day Tabs */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.dayTabsRow}
              >
                {plan.days.map((d) => {
                  const active = d.dayIndex === activeDayIndex;
                  return (
                    <TouchableOpacity
                      key={d.dayIndex}
                      onPress={() => setActiveDayIndex(d.dayIndex)}
                      style={[styles.dayTab, active && styles.dayTabActive]}
                    >
                      <Text
                        style={[
                          styles.dayTabText,
                          active && styles.dayTabTextActive,
                        ]}
                      >
                        Ngày {d.dayIndex}
                      </Text>
                      <Text
                        style={[
                          styles.dayTabSub,
                          active && styles.dayTabSubActive,
                        ]}
                      >
                        {d.timeline.filter((t) => t.itemType === 'site').length}{' '}
                        điểm
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Real-Time Disruption / Mid-Trip Re-Plan Bar */}
              <View style={styles.replanBar}>
                <View style={styles.replanBarHeader}>
                  <ShieldAlert size={14} color={COLORS.accentDeep} />
                  <Text style={styles.replanBarTitle}>
                    Ứng phó biến động thực tế (Ngày {activeDayIndex})
                  </Text>
                  {isReplanning && (
                    <ActivityIndicator size="small" color={COLORS.accent} />
                  )}
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.replanChipRow}
                >
                  <TouchableOpacity
                    onPress={() =>
                      void triggerReplan({ liveToday: 'rain' })
                    }
                    style={styles.replanActionChip}
                  >
                    <CloudRain size={12} color="#0284C7" />
                    <Text style={styles.replanActionText}>
                      Bất ngờ mưa
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      void triggerReplan({ liveToday: 'clear' })
                    }
                    style={styles.replanActionChip}
                  >
                    <Sun size={12} color="#D97706" />
                    <Text style={styles.replanActionText}>
                      Trời hửng nắng
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      void triggerReplan({ liveToday: 'storm' })
                    }
                    style={styles.replanActionChip}
                  >
                    <AlertTriangle size={12} color="#7C3AED" />
                    <Text style={styles.replanActionText}>Cảnh báo bão</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      void triggerReplan({
                        liveToday: 'rain',
                        trafficFactor: 2.0,
                        includeFloodHazards: true,
                      })
                    }
                    style={styles.replanActionChip}
                  >
                    <RefreshCw size={12} color="#DC2626" />
                    <Text style={styles.replanActionText}>
                      Kẹt xe + Ngập lụt
                    </Text>
                  </TouchableOpacity>
                </ScrollView>
              </View>

              {/* Human-in-the-Loop Proposal Diff Card */}
              {replanProposal && (
                <View
                  style={[
                    styles.proposalCard,
                    replanProposal.severity === 'critical'
                      ? styles.proposalCritical
                      : replanProposal.severity === 'opportunity'
                        ? styles.proposalOpportunity
                        : styles.proposalWarning,
                  ]}
                >
                  <View style={styles.proposalHeader}>
                    <Text style={styles.proposalTitle}>
                      Đề xuất điều chỉnh lộ trình ({replanProposal.triggers.length}{' '}
                      biến động)
                    </Text>
                    <TouchableOpacity onPress={() => setReplanProposal(null)}>
                      <X size={16} color={COLORS.inkSecondary} />
                    </TouchableOpacity>
                  </View>

                  {replanProposal.triggers.map((tr, i) => (
                    <Text key={i} style={styles.proposalTriggerText}>
                      • {tr.title}: {tr.detail}
                    </Text>
                  ))}

                  <Text style={styles.proposalDiffText}>
                    Giữ: {replanProposal.diffSummary.keptSiteIds.length} · Đổi:{' '}
                    {replanProposal.diffSummary.removedSiteIds.length} · Thêm:{' '}
                    {replanProposal.diffSummary.addedSiteIds.length} · Tỷ lệ trong
                    nhà:{' '}
                    {Math.round(
                      replanProposal.diffSummary.indoorRatioBefore * 100
                    )}
                    % →{' '}
                    {Math.round(
                      replanProposal.diffSummary.indoorRatioAfter * 100
                    )}
                    %
                  </Text>

                  <View style={styles.proposalActions}>
                    <TouchableOpacity
                      onPress={() =>
                        applyReplanPlan(replanProposal.recommendedPlan)
                      }
                      style={styles.proposalApplyBtn}
                    >
                      <Check size={13} color={COLORS.white} />
                      <Text style={styles.proposalApplyText}>
                        Áp dụng lộ trình mới
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setReplanProposal(null)}
                      style={styles.proposalDismissBtn}
                    >
                      <Text style={styles.proposalDismissText}>Giữ lịch cũ</Text>
                    </TouchableOpacity>
                  </View>

                  {replanProposal.alternatives.map((alt) => (
                    <TouchableOpacity
                      key={alt.strategyId}
                      onPress={() => applyReplanPlan(alt.plan)}
                      style={styles.proposalAltBtn}
                    >
                      <Sparkles size={12} color={COLORS.accentDeep} />
                      <Text style={styles.proposalAltText}>{alt.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* Current Day Theme & Timeline */}
              {currentDay && (
                <View style={styles.daySection}>
                  <View style={styles.dayThemeRow}>
                    <Text style={styles.dayThemeTitle}>
                      {currentDay.themeTitle}
                    </Text>
                    <Text style={styles.dayThemeMeta}>
                      {currentDay.totalDistanceKm} km · Di chuyển{' '}
                      {currentDay.totalTravelMinutes}p ·{' '}
                      {fromBackend ? 'Backend AI' : 'Offline AI'}
                    </Text>
                  </View>

                  {currentDay.timeline.map((item) => {
                    const isMeal = item.itemType === 'meal';
                    const isCompleted = Boolean(
                      item.siteId && completedSiteIds.includes(item.siteId)
                    );
                    const isLocked = Boolean(
                      item.siteId && lockedSiteIds.includes(item.siteId)
                    );
                    return (
                      <View
                        key={`${currentDay.dayIndex}-${item.order}-${item.siteId || item.restaurantId}`}
                        style={[
                          styles.timelineCard,
                          isMeal && styles.timelineCardMeal,
                          isCompleted && styles.timelineCardDone,
                        ]}
                      >
                        <View style={styles.timelineTopRow}>
                          <View style={styles.timeBadge}>
                            <Clock
                              size={11}
                              color={isMeal ? '#B45309' : COLORS.accentDeep}
                            />
                            <Text
                              style={[
                                styles.timeBadgeText,
                                isMeal && { color: '#B45309' },
                              ]}
                            >
                              {item.arrivalTime} – {item.departureTime}
                            </Text>
                          </View>
                          <Text style={styles.costPill}>
                            {isMeal
                              ? MEAL_SLOT_LABELS[item.mealSlot || 'lunch'] ||
                                'Ẩm thực'
                              : item.spaceType === 'indoor'
                                ? 'Trong nhà'
                                : item.spaceType === 'semi_indoor'
                                  ? 'Bán ngoài trời'
                                  : 'Ngoài trời'}{' '}
                            · {formatVnd(item.estimatedCostVnd)}
                          </Text>
                        </View>

                        <TouchableOpacity
                          activeOpacity={isMeal ? 1 : 0.8}
                          onPress={() => handleInspectTimelineItem(item)}
                        >
                          <View style={styles.itemTitleRow}>
                            {isMeal && <Utensils size={14} color="#B45309" />}
                            <Text style={styles.itemTitle} numberOfLines={2}>
                              {item.order}. {item.title}
                            </Text>
                          </View>
                        </TouchableOpacity>

                        {item.travelFromPrevMinutes > 0 && (
                          <Text style={styles.travelHint}>
                            Di chuyển từ điểm trước: ~{item.travelFromPrevMinutes}{' '}
                            phút ({Math.round(item.travelFromPrevMeters)}m)
                          </Text>
                        )}

                        {item.reasons.length > 0 && (
                          <View style={styles.reasonsWrap}>
                            {item.reasons.map((r, ri) => (
                              <Text key={ri} style={styles.reasonLine}>
                                · {r}
                              </Text>
                            ))}
                          </View>
                        )}

                        {!isMeal && item.siteId && (
                          <View style={styles.itemActionsRow}>
                            <TouchableOpacity
                              onPress={() => handleToggleCompleted(item.siteId!)}
                              style={[
                                styles.itemActionBtn,
                                isCompleted && styles.itemActionBtnDone,
                              ]}
                            >
                              <CheckCircle2
                                size={12}
                                color={
                                  isCompleted ? COLORS.white : COLORS.visited
                                }
                              />
                              <Text
                                style={[
                                  styles.itemActionText,
                                  isCompleted && styles.itemActionTextActive,
                                ]}
                              >
                                {isCompleted ? 'Đã đi' : 'Đánh dấu đã đi'}
                              </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => handleToggleLocked(item.siteId!)}
                              style={[
                                styles.itemActionBtn,
                                isLocked && styles.itemActionBtnLock,
                              ]}
                            >
                              {isLocked ? (
                                <Lock size={12} color={COLORS.white} />
                              ) : (
                                <Unlock size={12} color={COLORS.inkSecondary} />
                              )}
                              <Text
                                style={[
                                  styles.itemActionText,
                                  isLocked && styles.itemActionTextActive,
                                ]}
                              >
                                {isLocked ? 'Đã khóa' : 'Khóa'}
                              </Text>
                            </TouchableOpacity>

                            {!isCompleted && (
                              <TouchableOpacity
                                onPress={() =>
                                  handleDropAndSwapSite(item.siteId!)
                                }
                                style={styles.itemActionBtn}
                              >
                                <RefreshCw
                                  size={12}
                                  color={COLORS.inkSecondary}
                                />
                                <Text style={styles.itemActionText}>Đổi</Text>
                              </TouchableOpacity>
                            )}

                            <TouchableOpacity
                              onPress={() => handleNavigateTimelineItem(item)}
                              style={styles.itemNavBtn}
                            >
                              <Navigation size={12} color={COLORS.white} />
                              <Text style={styles.itemNavBtnText}>Đi tới</Text>
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  headerIconCircle: {
    width: 34,
    height: 34,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 15.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  headerSub: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkSecondary,
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    padding: SPACING.lg,
    gap: 12,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 12,
    ...SHADOWS.card,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
  },
  cardTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
    flex: 1,
  },
  toggleText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  configBody: { gap: 11 },
  block: { gap: 6 },
  label: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  iconChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  chipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  chipText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  chipTextActive: {
    color: COLORS.white,
    fontWeight: '700',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 4,
  },
  switchLabel: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    color: COLORS.ink,
    flex: 1,
  },
  primaryBtn: {
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  primaryBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.white,
  },
  summaryStrip: {
    flexDirection: 'row',
    gap: 8,
  },
  metricBox: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  metricVal: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  metricLbl: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 10.5,
    color: COLORS.inkMuted,
    marginTop: 2,
    textAlign: 'center',
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 11,
    borderRadius: RADII.md,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  warningText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    lineHeight: 17,
    color: '#92400E',
  },
  dayTabsRow: { gap: 8, paddingVertical: 2 },
  dayTab: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  dayTabActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  dayTabText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  dayTabTextActive: { color: COLORS.white },
  dayTabSub: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 10.5,
    color: COLORS.inkMuted,
    marginTop: 1,
  },
  dayTabSubActive: { color: '#E6F7F1' },
  replanBar: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    padding: 11,
    gap: 8,
  },
  replanBarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  replanBarTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
    flex: 1,
  },
  replanChipRow: { gap: 7 },
  replanActionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  replanActionText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  proposalCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: 13,
    gap: 7,
  },
  proposalWarning: {
    backgroundColor: '#FFFBEB',
    borderColor: '#F59E0B',
  },
  proposalCritical: {
    backgroundColor: '#FEF2F2',
    borderColor: '#EF4444',
  },
  proposalOpportunity: {
    backgroundColor: '#ECFDF5',
    borderColor: '#10B981',
  },
  proposalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  proposalTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  proposalTriggerText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.inkSecondary,
  },
  proposalDiffText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  proposalActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  proposalApplyBtn: {
    flex: 1,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  proposalApplyText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.white,
  },
  proposalDismissBtn: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  proposalDismissText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  proposalAltBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    marginTop: 2,
  },
  proposalAltText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accentDeep,
    flex: 1,
  },
  daySection: { gap: 10 },
  dayThemeRow: { gap: 2 },
  dayThemeTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  dayThemeMeta: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkMuted,
  },
  timelineCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 13,
    gap: 6,
    ...SHADOWS.card,
  },
  timelineCardMeal: {
    backgroundColor: '#FFFDF5',
    borderColor: '#FDE68A',
  },
  timelineCardDone: {
    opacity: 0.72,
    borderColor: COLORS.visited,
  },
  timelineTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  timeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
  },
  timeBadgeText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
    fontVariant: ['tabular-nums'],
  },
  costPill: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  itemTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  itemTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
    flex: 1,
  },
  travelHint: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.gpsBlue,
  },
  reasonsWrap: { gap: 2 },
  reasonLine: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.inkSecondary,
  },
  itemActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  itemActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  itemActionBtnDone: {
    backgroundColor: COLORS.visited,
    borderColor: COLORS.visited,
  },
  itemActionBtnLock: {
    backgroundColor: COLORS.ink,
    borderColor: COLORS.ink,
  },
  itemActionText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  itemActionTextActive: { color: COLORS.white },
  itemNavBtn: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  itemNavBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.white,
  },
});

export default ItineraryPlannerModal;
