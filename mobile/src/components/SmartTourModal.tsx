import { Text } from './Typography';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Award,
  Bike,
  BookmarkCheck,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  CloudLightning,
  CloudRain,
  CloudSun,
  Compass,
  Droplets,
  Footprints,
  Navigation,
  Plus,
  RefreshCw,
  Route,
  Search,
  Sun,
  Trash2,
  Umbrella,
  Utensils,
  WifiOff,
  X,
} from 'lucide-react-native';
import {
  HeritageCategory,
  HeritageSite,
  SupportedLanguage,
  TRAVEL_MODE_OPTIONS,
  TravelMode,
} from '../types/heritage';
import {
  TourPlanResponse,
  TourStopItem,
  fetchSmartTourPlan,
} from '../services/aiService';
import {
  DailyWeatherForecast,
  WeatherSnapshot,
  dailyForecastToWeatherContext,
  fetchSevenDayForecast,
  findBestClearDay,
  toWeatherContextPayload,
} from '../services/weatherService';
import {
  SavedTourPlan,
  buildLocalTourPlan,
  buildManualTourPlan,
  evaluateSavedTourWeather,
  loadSavedTourPlans,
  persistSavedTourPlans,
  swapOutdoorStopsToIndoor,
  venueTypeLabelVi,
} from '../utils/recommendationEngine';
import { formatDistance, normalizeVietnamese } from '../utils/geoUtils';
import {
  MAX_LEG_DISTANCE_M,
  REMOTE_GPS_THRESHOLD_M,
  SAIGON_CENTER_COORDS,
  TOUR_ORIGIN_PRESETS,
  estimateTravelMinutesByMode,
  suggestPracticalModeForDistance,
} from '../utils/travelTimeUtils';
import { COLORS, RADII, SERIF_FONT, SHADOWS, SPACING } from '../theme';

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

const CATEGORY_OPTIONS: Array<{ id: HeritageCategory; label: string }> = [
  { id: 'monument', label: 'Di tích & Biểu tượng' },
  { id: 'museum', label: 'Bảo tàng' },
  { id: 'temple', label: 'Đền Chùa' },
  { id: 'imperial', label: 'Dinh thự & Lăng' },
  { id: 'ancient_town', label: 'Chợ cổ & Sinh quyển' },
];

function stripAiJargon(text?: string | null): string {
  if (!text) return '';
  return text
    .replace(/\bAI\s+ưu\s+tiên\b/gi, 'Ưu tiên')
    .replace(/\bAI\s+gợi\s+ý\b/gi, 'Gợi ý')
    .replace(/\bAI\s+đã\b/gi, 'Đã')
    .replace(/\bAI\s+tự\s+động\b/gi, 'Tự động')
    .replace(/\bSmart\s+AI\b/gi, 'DiGo')
    .replace(/\b2-Opt\b/gi, '')
    .replace(/\bExplainable\b/gi, '')
    .replace(/\bAI\b/g, 'DiGo')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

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
  const [travelMode, setTravelMode] = useState<TravelMode>(initialTravelMode);
  const [selectedOriginId, setSelectedOriginId] = useState<string>('gps');
  const [plannerMode, setPlannerMode] = useState<'ai' | 'manual'>('ai');
  const [manualSearch, setManualSearch] = useState<string>('');
  const [manualSiteIds, setManualSiteIds] = useState<string[]>([]);
  const [manualStartHour, setManualStartHour] = useState<number>(9);
  const [availableMinutes, setAvailableMinutes] = useState<number>(120);
  const [selectedCategories, setSelectedCategories] = useState<
    HeritageCategory[]
  >([]);
  const [includeMealStop, setIncludeMealStop] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [plan, setPlan] = useState<TourPlanResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isOfflineError, setIsOfflineError] = useState<boolean>(false);

  // 7-day Open-Meteo Forecast & Scenario 2 Saved Plans
  const [dailyForecasts, setDailyForecasts] = useState<DailyWeatherForecast[]>([]);
  const [selectedDateIso, setSelectedDateIso] = useState<string>('');
  const [savedPlans, setSavedPlans] = useState<SavedTourPlan[]>([]);
  const [planSavedFeedback, setPlanSavedFeedback] = useState<string | null>(null);
  const [swapLog, setSwapLog] = useState<Array<{ fromName: string; toName: string }>>([]);

  // Clear unsaved draft itinerary & transient alerts whenever the modal closes
  useEffect(() => {
    if (!visible) {
      setPlan(null);
      setErrorMsg(null);
      setIsOfflineError(false);
      setPlanSavedFeedback(null);
      setSwapLog([]);
    }
  }, [visible]);

  // Detect if user's live GPS is far from Saigon (>15 km) and auto-switch to pre-planning from District 1
  const gpsNearestSiteDistM = useMemo(() => {
    if (allSites.length === 0) return 0;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    let best = Number.POSITIVE_INFINITY;
    for (const s of allSites) {
      const dLat = toRad(s.lat - userLocation[0]);
      const dLng = toRad(s.lng - userLocation[1]);
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(userLocation[0])) *
          Math.cos(toRad(s.lat)) *
          Math.sin(dLng / 2) *
          Math.sin(dLng / 2);
      const d = 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      if (d < best) best = d;
    }
    return Number.isFinite(best) ? best : 0;
  }, [allSites, userLocation]);

  const isRemoteUser = gpsNearestSiteDistM > REMOTE_GPS_THRESHOLD_M;

  useEffect(() => {
    if (!visible) return;
    if (isRemoteUser && selectedOriginId === 'gps') {
      setSelectedOriginId('q1_center');
    }
  }, [visible, isRemoteUser, selectedOriginId]);

  const activeOriginPreset = useMemo(
    () => TOUR_ORIGIN_PRESETS.find((p) => p.id === selectedOriginId) || null,
    [selectedOriginId]
  );

  const effectiveOrigin: [number, number] = activeOriginPreset
    ? activeOriginPreset.coords
    : userLocation;

  const effectiveOriginLabel = activeOriginPreset
    ? activeOriginPreset.label
    : 'Vị trí hiện tại';

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void (async () => {
      const [days, stored] = await Promise.all([
        fetchSevenDayForecast(effectiveOrigin[0], effectiveOrigin[1]),
        loadSavedTourPlans(),
      ]);
      if (!active) return;
      setDailyForecasts(days);
      setSelectedDateIso((prev) => prev || days[0]?.dateIso || '');
      setSavedPlans(stored);
    })();
    return () => {
      active = false;
    };
  }, [visible, effectiveOrigin]);

  const nearestSiteDistM = useMemo(() => {
    if (allSites.length === 0) return 0;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    let best = Number.POSITIVE_INFINITY;
    for (const s of allSites) {
      const dLat = toRad(s.lat - effectiveOrigin[0]);
      const dLng = toRad(s.lng - effectiveOrigin[1]);
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(effectiveOrigin[0])) *
          Math.cos(toRad(s.lat)) *
          Math.sin(dLng / 2) *
          Math.sin(dLng / 2);
      const d = 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      if (d < best) best = d;
    }
    return Number.isFinite(best) ? best : 0;
  }, [allSites, effectiveOrigin]);

  const isOriginTooFarForMode = nearestSiteDistM > MAX_LEG_DISTANCE_M[travelMode];
  const suggestedPracticalMode = suggestPracticalModeForDistance(
    nearestSiteDistM,
    travelMode
  );

  const selectedDayForecast = useMemo(
    () => dailyForecasts.find((d) => d.dateIso === selectedDateIso) || dailyForecasts[0] || null,
    [dailyForecasts, selectedDateIso]
  );

  const activeSavedPlans = useMemo(
    () => savedPlans.filter((p) => p.status !== 'cancelled'),
    [savedPlans]
  );

  const toggleCategory = (cat: HeritageCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleGenerateTour = async (
    overrideDateIso?: string,
    overrideTravelMode?: TravelMode,
    overrideOriginCoords?: [number, number]
  ) => {
    setIsLoading(true);
    setErrorMsg(null);
    setIsOfflineError(false);
    setPlanSavedFeedback(null);
    setSwapLog([]);

    const activeMode = overrideTravelMode || travelMode;
    const activeOrigin = overrideOriginCoords || effectiveOrigin;
    const targetDate = overrideDateIso || selectedDayForecast?.dateIso || undefined;
    const dayForPlan = overrideDateIso
      ? dailyForecasts.find((d) => d.dateIso === overrideDateIso) || selectedDayForecast
      : selectedDayForecast;

    const effectiveWeatherCtx = dayForPlan
      ? dailyForecastToWeatherContext(dayForPlan)
      : toWeatherContextPayload(weather);

    const res = await fetchSmartTourPlan({
      lat: activeOrigin[0],
      lng: activeOrigin[1],
      available_minutes: availableMinutes,
      start_hour: new Date().getHours(),
      preferred_categories: selectedCategories,
      visited_site_ids: visitedSiteIds,
      include_meal_stop: includeMealStop,
      language: selectedLanguage,
      max_stops: availableMinutes >= 150 ? 6 : 4,
      travel_mode: activeMode,
      target_date: targetDate,
      weather_context: effectiveWeatherCtx,
    });

    setIsLoading(false);

    if (res.ok && res.data.stops.length > 0) {
      setPlan(res.data);
    } else {
      // Seamless local fallback so AI tour planning ALWAYS succeeds even offline or if backend is unreachable
      const fallbackPlan = buildLocalTourPlan({
        allSites,
        userLocation: activeOrigin,
        availableMinutes,
        startHour: new Date().getHours(),
        travelMode: activeMode,
        language: selectedLanguage,
        preferredCategories: selectedCategories,
        visitedSiteIds,
        maxStops: availableMinutes >= 150 ? 6 : 4,
        targetDate,
        weatherContext: effectiveWeatherCtx,
      });
      if (fallbackPlan.stops.length > 0) {
        setPlan(fallbackPlan);
        setErrorMsg(null);
        setIsOfflineError(false);
      } else {
        setErrorMsg(res.ok ? 'Không tìm thấy điểm phù hợp.' : res.error);
        setIsOfflineError(!res.ok && res.isOffline);
      }
    }
  };

  const manualSelectedSites = useMemo(
    () =>
      manualSiteIds
        .map((id) => allSites.find((s) => s.id === id))
        .filter((s): s is HeritageSite => Boolean(s)),
    [manualSiteIds, allSites]
  );

  const manualCatalogResults = useMemo(() => {
    const q = normalizeVietnamese(manualSearch);
    const list = allSites.filter((site) => {
      if (!q) return true;
      const tr = site.translations[selectedLanguage] || site.translations.vi;
      return normalizeVietnamese(`${tr.name} ${site.city} ${site.district || ''}`).includes(q);
    });
    return list.slice(0, 14);
  }, [allSites, manualSearch, selectedLanguage]);

  const toggleManualSite = (siteId: string) => {
    setManualSiteIds((prev) =>
      prev.includes(siteId) ? prev.filter((id) => id !== siteId) : [...prev, siteId]
    );
  };

  const moveManualSite = (index: number, delta: -1 | 1) => {
    setManualSiteIds((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[target];
      copy[target] = temp;
      return copy;
    });
  };

  const handleGenerateManualTour = (
    overrideTravelMode?: TravelMode,
    overrideOriginCoords?: [number, number]
  ) => {
    if (manualSelectedSites.length === 0) {
      setErrorMsg('Vui lòng chọn ít nhất 1 địa điểm để tạo lịch trình thủ công.');
      return;
    }
    setErrorMsg(null);
    setPlanSavedFeedback(null);
    setSwapLog([]);
    const activeMode = overrideTravelMode || travelMode;
    const activeOrigin = overrideOriginCoords || effectiveOrigin;
    const effectiveWeatherCtx = selectedDayForecast
      ? dailyForecastToWeatherContext(selectedDayForecast)
      : toWeatherContextPayload(weather);
    const manualPlan = buildManualTourPlan({
      selectedSites: manualSelectedSites,
      userLocation: activeOrigin,
      startHour: manualStartHour,
      travelMode: activeMode,
      language: selectedLanguage,
      targetDate: selectedDayForecast?.dateIso,
      weatherContext: effectiveWeatherCtx,
      startFromFirstSite: selectedOriginId === 'gps' && isRemoteUser,
    });
    setPlan(manualPlan);
  };

  const handleSelectTravelMode = (nextMode: TravelMode) => {
    setTravelMode(nextMode);
    if (nextMode !== travelMode && plan && !isLoading) {
      if (plannerMode === 'manual') {
        if (manualSelectedSites.length > 0) {
          handleGenerateManualTour(nextMode);
        }
      } else {
        void handleGenerateTour(undefined, nextMode);
      }
    }
  };

  const handleSelectOrigin = (nextOriginId: string) => {
    setSelectedOriginId(nextOriginId);
    if (nextOriginId !== selectedOriginId && plan && !isLoading) {
      const preset = TOUR_ORIGIN_PRESETS.find((p) => p.id === nextOriginId);
      const nextOriginCoords: [number, number] = preset ? preset.coords : userLocation;
      if (plannerMode === 'manual') {
        if (manualSelectedSites.length > 0) {
          handleGenerateManualTour(undefined, nextOriginCoords);
        }
      } else {
        void handleGenerateTour(undefined, undefined, nextOriginCoords);
      }
    }
  };

  const handleSaveCurrentPlan = async () => {
    if (!plan) return;
    const targetDate =
      plan.target_date || selectedDayForecast?.dateIso || new Date().toISOString().slice(0, 10);
    const entry: SavedTourPlan = {
      id: `tour-${Date.now()}`,
      targetDate,
      createdAt: new Date().toISOString(),
      plannedWeatherSeverity:
        plan.weather_severity || selectedDayForecast?.severity || 'normal',
      status: 'active',
      originCoords: effectiveOrigin,
      originLabel: effectiveOriginLabel,
      plan: { ...plan, target_date: targetDate },
    };
    const next = [entry, ...savedPlans].slice(0, 10);
    setSavedPlans(next);
    await persistSavedTourPlans(next);
    setPlanSavedFeedback(`Đã lưu lịch trình cho ngày ${targetDate}`);
  };

  const handleSwapSavedPlanToIndoor = async (saved: SavedTourPlan) => {
    const dayForecast =
      dailyForecasts.find((d) => d.dateIso === saved.targetDate) || selectedDayForecast;
    const weatherCtx = dayForecast
      ? dailyForecastToWeatherContext(dayForecast)
      : toWeatherContextPayload(weather);

    const result = swapOutdoorStopsToIndoor({
      savedPlan: saved,
      allSites,
      userLocation,
      language: selectedLanguage,
      weatherContext: weatherCtx,
    });

    const updatedEntry: SavedTourPlan = {
      ...saved,
      plannedWeatherSeverity: dayForecast?.severity || 'rain_caution',
      plan: result.updatedPlan,
    };
    const next = savedPlans.map((p) => (p.id === saved.id ? updatedEntry : p));
    setSavedPlans(next);
    await persistSavedTourPlans(next);
    setPlan(result.updatedPlan);
    setSwapLog(result.replacements);
    setPlanSavedFeedback(
      result.replacements.length > 0
        ? `Đã đổi ${result.replacements.length} điểm ngoài trời sang điểm trong nhà.`
        : 'Tất cả điểm dừng đã phù hợp không gian trong nhà.'
    );
  };

  const handleRescheduleSavedPlan = async (
    saved: SavedTourPlan,
    newDateIso: string
  ) => {
    const next = savedPlans.map((p) =>
      p.id === saved.id
        ? {
            ...p,
            targetDate: newDateIso,
            status: 'rescheduled' as const,
            plannedWeatherSeverity: 'normal' as const,
            plan: { ...p.plan, target_date: newDateIso },
          }
        : p
    );
    setSavedPlans(next);
    await persistSavedTourPlans(next);
    setSelectedDateIso(newDateIso);
    setPlanSavedFeedback(`Đã dời lịch trình sang ngày nắng đẹp ${newDateIso}.`);
  };

  const handleCancelSavedPlan = async (savedId: string) => {
    const next = savedPlans.filter((p) => p.id !== savedId);
    setSavedPlans(next);
    await persistSavedTourPlans(next);
    setPlanSavedFeedback('Đã hủy lịch trình do điều kiện thời tiết.');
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
  const activeModeMeta =
    TRAVEL_MODE_OPTIONS.find((m) => m.id === activePlanMode) ||
    TRAVEL_MODE_OPTIONS[0];

  const handleOpenStopDetail = (stop: TourStopItem) => {
    const matched = allSites.find((s) => s.id === stop.site_id);
    if (!matched) return;
    onClose();
    onSelectSite(matched);
  };

  const modalInnerContent = (
    <>
        {/* Header with prominent Back + Close */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={onClose}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Quay lại trang trước"
            activeOpacity={0.75}
          >
            <ArrowLeft size={17} color={COLORS.accentDeep} />
            <Text style={styles.backBtnText}>Quay lại</Text>
          </TouchableOpacity>
          <View style={styles.headerTitleCol}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Lập lịch trình tham quan
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            style={[styles.closeBtn, Platform.OS === 'web' && styles.webCloseBtn]}
            accessibilityRole="button"
            accessibilityLabel="Đóng lập lịch trình"
            activeOpacity={0.75}
          >
            <X size={20} color={COLORS.ink} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={Platform.OS === 'web' ? styles.webScroll : styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={Platform.OS === 'web'}
          keyboardShouldPersistTaps="handled"
        >
          {/* Mode Switcher: AI Auto vs Manual Pick */}
          <View style={styles.modeTabRow}>
            <TouchableOpacity
              onPress={() => {
                setPlannerMode('ai');
                setErrorMsg(null);
              }}
              style={[
                styles.modeTabBtn,
                plannerMode === 'ai' && styles.modeTabBtnActive,
              ]}
              activeOpacity={0.82}
            >
              <Route
                size={14}
                color={plannerMode === 'ai' ? COLORS.onAccent : COLORS.accentDeep}
              />
              <Text
                style={[
                  styles.modeTabText,
                  plannerMode === 'ai' && styles.modeTabTextActive,
                ]}
              >
                Gợi ý lộ trình
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setPlannerMode('manual');
                setErrorMsg(null);
              }}
              style={[
                styles.modeTabBtn,
                plannerMode === 'manual' && styles.modeTabBtnActive,
              ]}
              activeOpacity={0.82}
            >
              <Plus
                size={14}
                color={plannerMode === 'manual' ? COLORS.onAccent : COLORS.accentDeep}
              />
              <Text
                style={[
                  styles.modeTabText,
                  plannerMode === 'manual' && styles.modeTabTextActive,
                ]}
              >
                Tự chọn thủ công ({manualSiteIds.length})
              </Text>
            </TouchableOpacity>
          </View>

          {/* Live Weather Context Banner for AI Planning */}
          {weather && (
            <View style={styles.weatherContextBanner}>
              <View style={styles.weatherContextTop}>
                <CloudSun size={15} color={COLORS.accentDeep} />
                <Text style={styles.weatherContextTitle}>
                  Thời tiết hiện tại: {Math.round(weather.temperatureC)}°C · {weather.conditionLabelVi}
                </Text>
              </View>
              <View style={styles.weatherContextMetrics}>
                <View style={styles.weatherContextChip}>
                  <Droplets size={11} color={COLORS.gpsBlue} />
                  <Text style={styles.weatherContextChipText}>
                    Độ ẩm {weather.humidityPercent}%
                  </Text>
                </View>
                <View style={styles.weatherContextChip}>
                  <Umbrella size={11} color={COLORS.accentDeep} />
                  <Text style={styles.weatherContextChipText}>
                    Mưa {weather.rainProbabilityPercent}% (3h tới: {weather.next3HoursRainMaxPercent}%)
                  </Text>
                </View>
              </View>
              <Text style={styles.weatherContextHint}>
                {stripAiJargon(weather.aiTourAdvice.headlineVi)} — {stripAiJargon(weather.aiTourAdvice.detailVi)}
              </Text>
            </View>
          )}

          {/* Configuration Card */}
          <View style={styles.configCard}>
            <Text style={styles.sectionLabel}>1. Phương tiện di chuyển</Text>
            <View style={styles.budgetRow}>
              {TRAVEL_MODE_OPTIONS.map((opt) => {
                const active = travelMode === opt.id;
                const iconColor = active ? COLORS.white : COLORS.inkSecondary;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    onPress={() => handleSelectTravelMode(opt.id)}
                    style={[styles.budgetChip, active && styles.budgetChipActive]}
                    activeOpacity={0.8}
                  >
                    {opt.id === 'walking' ? (
                      <Footprints size={13} color={iconColor} />
                    ) : opt.id === 'motorbike' ? (
                      <Bike size={13} color={iconColor} />
                    ) : (
                      <Car size={13} color={iconColor} />
                    )}
                    <Text
                      style={[
                        styles.budgetChipText,
                        active && styles.budgetChipTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.sectionLabel}>Xuất phát từ</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.datePickerRow}
            >
              {!isRemoteUser && (
                <TouchableOpacity
                  onPress={() => handleSelectOrigin('gps')}
                  style={[
                    styles.catChip,
                    selectedOriginId === 'gps' && styles.catChipActive,
                  ]}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.catChipText,
                      selectedOriginId === 'gps' && styles.catChipTextActive,
                    ]}
                  >
                    Vị trí hiện tại
                  </Text>
                </TouchableOpacity>
              )}
              {TOUR_ORIGIN_PRESETS.map((preset) => {
                const active = selectedOriginId === preset.id;
                return (
                  <TouchableOpacity
                    key={preset.id}
                    onPress={() => handleSelectOrigin(preset.id)}
                    style={[styles.catChip, active && styles.catChipActive]}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.catChipText,
                        active && styles.catChipTextActive,
                      ]}
                    >
                      {preset.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {isOriginTooFarForMode && (
              <View style={styles.dayWeatherAlert}>
                <AlertTriangle size={15} color={COLORS.accentDeep} />
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={styles.dayWeatherAlertTitle}>
                    Điểm di tích gần nhất cách {effectiveOriginLabel} {formatDistance(nearestSiteDistM)} — vượt bán kính hợp lý cho {TRAVEL_MODE_OPTIONS.find((m) => m.id === travelMode)?.label}.
                  </Text>
                  <View style={styles.savedActionsRow}>
                    {suggestedPracticalMode && nearestSiteDistM <= MAX_LEG_DISTANCE_M[suggestedPracticalMode] && (
                      <TouchableOpacity
                        onPress={() => handleSelectTravelMode(suggestedPracticalMode)}
                        style={styles.savedBtnPrimary}
                      >
                        <Text style={styles.savedBtnPrimaryText}>
                          Đổi sang {TRAVEL_MODE_OPTIONS.find((m) => m.id === suggestedPracticalMode)?.label} (~{estimateTravelMinutesByMode(nearestSiteDistM, suggestedPracticalMode)}p)
                        </Text>
                      </TouchableOpacity>
                    )}
                    {selectedOriginId !== 'q1_center' && (
                      <TouchableOpacity
                        onPress={() => handleSelectOrigin('q1_center')}
                        style={styles.savedBtnOutline}
                      >
                        <Text style={styles.savedBtnOutlineText}>
                          Xuất phát từ Trung tâm Quận 1
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </View>
            )}

            <Text style={styles.sectionLabel}>Ngày đi</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.datePickerRow}
            >
              {dailyForecasts.map((day) => {
                const active = day.dateIso === selectedDayForecast?.dateIso;
                const isStorm = day.severity === 'severe_storm';
                const isRain = day.severity === 'rain_caution';
                return (
                  <TouchableOpacity
                    key={day.dateIso}
                    onPress={() => setSelectedDateIso(day.dateIso)}
                    style={[
                      styles.dateChip,
                      active && styles.dateChipActive,
                      isStorm && !active && styles.dateChipStorm,
                      isRain && !active && styles.dateChipRain,
                    ]}
                    activeOpacity={0.8}
                  >
                    <View style={styles.dateChipTop}>
                      {isStorm ? (
                        <CloudLightning
                          size={13}
                          color={active ? COLORS.white : COLORS.danger}
                        />
                      ) : isRain ? (
                        <CloudRain
                          size={13}
                          color={active ? COLORS.white : COLORS.gpsBlue}
                        />
                      ) : (
                        <Sun
                          size={13}
                          color={active ? COLORS.white : COLORS.amberStar}
                        />
                      )}
                      <Text
                        style={[
                          styles.dateChipLabel,
                          active && styles.dateChipLabelActive,
                        ]}
                      >
                        {day.labelVi}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.dateChipMeta,
                        active && styles.dateChipMetaActive,
                      ]}
                    >
                      {day.tempMaxC}°C · Mưa {day.rainProbabilityMaxPercent}%
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {selectedDayForecast && selectedDayForecast.severity !== 'normal' && (
              <View
                style={[
                  styles.dayWeatherAlert,
                  selectedDayForecast.severity === 'severe_storm' &&
                    styles.dayWeatherAlertStorm,
                ]}
              >
                <AlertTriangle
                  size={15}
                  color={
                    selectedDayForecast.severity === 'severe_storm'
                      ? COLORS.danger
                      : COLORS.accentDeep
                  }
                />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text
                    style={[
                      styles.dayWeatherAlertTitle,
                      selectedDayForecast.severity === 'severe_storm' && {
                        color: COLORS.danger,
                      },
                    ]}
                  >
                    {selectedDayForecast.severity === 'severe_storm'
                      ? `Cảnh báo mưa dông / thời tiết khắc nghiệt (${selectedDayForecast.labelVi})`
                      : `Dự báo có mưa (${selectedDayForecast.rainProbabilityMaxPercent}%) — Sẽ ưu tiên điểm trong nhà`}
                  </Text>
                  {selectedDayForecast.severity === 'severe_storm' &&
                    (() => {
                      const clearDay = findBestClearDay(
                        dailyForecasts,
                        selectedDayForecast.dateIso
                      );
                      if (!clearDay || clearDay.dateIso === selectedDayForecast.dateIso) {
                        return null;
                      }
                      return (
                        <TouchableOpacity
                          onPress={() => setSelectedDateIso(clearDay.dateIso)}
                          style={styles.suggestClearBtn}
                        >
                          <Calendar size={12} color={COLORS.accentDeep} />
                          <Text style={styles.suggestClearBtnText}>
                            Đổi sang ngày nắng đẹp gần nhất: {clearDay.labelVi}
                          </Text>
                        </TouchableOpacity>
                      );
                    })()}
                </View>
              </View>
            )}

            {plannerMode === 'manual' ? (
              <View style={styles.manualWrap}>
                <Text style={styles.sectionLabel}>Giờ bắt đầu</Text>
                <View style={styles.budgetRow}>
                  {[8, 9, 14, 16].map((h) => {
                    const active = manualStartHour === h;
                    return (
                      <TouchableOpacity
                        key={h}
                        onPress={() => setManualStartHour(h)}
                        style={[styles.budgetChip, active && styles.budgetChipActive]}
                      >
                        <Clock
                          size={13}
                          color={active ? COLORS.white : COLORS.inkSecondary}
                        />
                        <Text
                          style={[
                            styles.budgetChipText,
                            active && styles.budgetChipTextActive,
                          ]}
                        >
                          {h < 10 ? `0${h}:00` : `${h}:00`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.sectionLabel}>
                  Chọn địa điểm muốn đi ({manualSiteIds.length} đã chọn)
                </Text>
                <View style={styles.manualSearchWrap}>
                  <Search size={15} color={COLORS.inkMuted} />
                  <TextInput
                    value={manualSearch}
                    onChangeText={setManualSearch}
                    placeholder="Tìm di tích, bảo tàng, chùa..."
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.manualSearchInput}
                  />
                  {manualSearch.length > 0 && (
                    <TouchableOpacity onPress={() => setManualSearch('')}>
                      <X size={14} color={COLORS.inkMuted} />
                    </TouchableOpacity>
                  )}
                </View>

                {manualSelectedSites.length > 0 && (
                  <View style={styles.manualSelectedList}>
                    {manualSelectedSites.map((s, idx) => {
                      const tr = s.translations[selectedLanguage] || s.translations.vi;
                      return (
                        <View key={`sel-${s.id}`} style={styles.manualSelectedRow}>
                          <Text style={styles.manualOrderNum}>{idx + 1}</Text>
                          <Text style={styles.manualSelectedName} numberOfLines={1}>
                            {tr.name}
                          </Text>
                          <View style={styles.manualRowBtns}>
                            <TouchableOpacity
                              onPress={() => moveManualSite(idx, -1)}
                              disabled={idx === 0}
                              style={styles.manualSmallBtn}
                            >
                              <ArrowUp size={12} color={COLORS.accentDeep} />
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => moveManualSite(idx, 1)}
                              disabled={idx === manualSelectedSites.length - 1}
                              style={styles.manualSmallBtn}
                            >
                              <ArrowDown size={12} color={COLORS.accentDeep} />
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => toggleManualSite(s.id)}
                              style={styles.manualSmallBtn}
                            >
                              <X size={12} color={COLORS.danger} />
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                <ScrollView
                  style={styles.manualCatalogList}
                  contentContainerStyle={styles.manualCatalogListContent}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator
                >
                  {manualCatalogResults.map((site) => {
                    const tr = site.translations[selectedLanguage] || site.translations.vi;
                    const chosen = manualSiteIds.includes(site.id);
                    return (
                      <TouchableOpacity
                        key={`cat-${site.id}`}
                        onPress={() => toggleManualSite(site.id)}
                        style={[
                          styles.manualCatalogRow,
                          chosen && styles.manualCatalogRowActive,
                        ]}
                        activeOpacity={0.8}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.manualCatalogName} numberOfLines={1}>
                            {tr.name}
                          </Text>
                          <Text style={styles.manualCatalogMeta} numberOfLines={1}>
                            {site.city}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.manualPickBadge,
                            chosen && styles.manualPickBadgeActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.manualPickBadgeText,
                              chosen && styles.manualPickBadgeTextActive,
                            ]}
                          >
                            {chosen ? 'Đã chọn' : '+ Thêm'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <TouchableOpacity
                  onPress={() => handleGenerateManualTour()}
                  style={styles.generateBtn}
                  activeOpacity={0.85}
                >
                  <Calendar size={16} color={COLORS.onAccent} />
                  <Text style={styles.generateBtnText}>
                    Tạo lịch trình thủ công ({manualSiteIds.length} điểm)
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
            <Text style={styles.sectionLabel}>2. Quỹ thời gian rảnh của bạn</Text>
            <View style={styles.budgetRow}>
              {TIME_BUDGET_OPTIONS.map((mins) => {
                const active = availableMinutes === mins;
                return (
                  <TouchableOpacity
                    key={mins}
                    onPress={() => setAvailableMinutes(mins)}
                    style={[styles.budgetChip, active && styles.budgetChipActive]}
                    activeOpacity={0.8}
                  >
                    <Clock
                      size={13}
                      color={active ? COLORS.white : COLORS.inkSecondary}
                    />
                    <Text
                      style={[
                        styles.budgetChipText,
                        active && styles.budgetChipTextActive,
                      ]}
                    >
                      {mins} phút
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.sectionLabel}>
              3. Sở thích di sản (để trống = chọn cân bằng)
            </Text>
            <View style={styles.categoryWrap}>
              {CATEGORY_OPTIONS.map((cat) => {
                const active = selectedCategories.includes(cat.id);
                return (
                  <TouchableOpacity
                    key={cat.id}
                    onPress={() => toggleCategory(cat.id)}
                    style={[styles.catChip, active && styles.catChipActive]}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.catChipText,
                        active && styles.catChipTextActive,
                      ]}
                    >
                      {cat.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.mealToggleRow}>
              <View style={styles.mealToggleTextCol}>
                <View style={styles.mealLabelRow}>
                  <Utensils size={14} color={COLORS.accentDeep} />
                  <Text style={styles.mealLabel}>Tự động chèn điểm ẩm thực</Text>
                </View>
                <Text style={styles.mealHint}>
                  Chọn quán ngon gần lộ trình phù hợp khung giờ ăn hiện tại
                </Text>
              </View>
              <Switch
                value={includeMealStop}
                onValueChange={setIncludeMealStop}
                trackColor={{ false: COLORS.borderStrong, true: COLORS.accent }}
                thumbColor={COLORS.white}
              />
            </View>

            <TouchableOpacity
              onPress={() => void handleGenerateTour()}
              disabled={isLoading}
              style={[
                styles.generateBtn,
                isLoading && styles.generateBtnDisabled,
              ]}
              activeOpacity={0.85}
            >
              {isLoading ? (
                <ActivityIndicator size="small" color={COLORS.onAccent} />
              ) : (
                <Route size={16} color={COLORS.onAccent} />
              )}
              <Text style={styles.generateBtnText}>
                {isLoading
                  ? 'Đang tạo lịch trình...'
                  : `Tạo lịch trình (${TRAVEL_MODE_OPTIONS.find((m) => m.id === travelMode)?.label || 'Đi bộ'})`}
              </Text>
            </TouchableOpacity>
              </>
            )}
          </View>

          {/* Error / Offline Banner */}
          {errorMsg && (
            <View style={styles.errorCard}>
              <View style={styles.errorHeader}>
                <WifiOff size={15} color={COLORS.amber} />
                <Text style={styles.errorTitle}>
                  {isOfflineError
                    ? 'Đang ở chế độ Offline'
                    : 'Không tạo được lịch trình'}
                </Text>
              </View>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          )}

          {/* SCENARIO 2: SAVED PLANS WEATHER WATCH (AUTO-ADAPT ON RAIN / CANCEL ON STORM) */}
          {activeSavedPlans.length > 0 && (
            <View style={styles.savedSection}>
              <View style={styles.savedHeaderRow}>
                <Calendar size={14} color={COLORS.accentDeep} />
                <Text style={styles.savedSectionTitle}>
                  Lịch trình đã lưu · Theo dõi thời tiết ({activeSavedPlans.length})
                </Text>
              </View>
              {activeSavedPlans.slice(0, 2).map((saved) => {
                const dayForecast =
                  dailyForecasts.find((d) => d.dateIso === saved.targetDate) || null;
                const evalRes = evaluateSavedTourWeather(
                  saved,
                  dayForecast,
                  dailyForecasts,
                  allSites
                );
                return (
                  <View
                    key={saved.id}
                    style={[
                      styles.savedCard,
                      evalRes.actionRecommended === 'cancel_or_reschedule' &&
                        styles.savedCardStorm,
                      evalRes.actionRecommended === 'swap_indoor' &&
                        styles.savedCardRain,
                    ]}
                  >
                    <View style={styles.savedCardTop}>
                      <Text style={styles.savedCardDate}>
                        Ngày {saved.targetDate} · {saved.plan.total_sites} di tích
                      </Text>
                      <TouchableOpacity
                        onPress={() => void handleCancelSavedPlan(saved.id)}
                        style={styles.savedDeleteBtn}
                        accessibilityLabel="Hủy lịch trình đã lưu"
                      >
                        <Trash2 size={13} color={COLORS.danger} />
                        <Text style={styles.savedDeleteText}>Hủy</Text>
                      </TouchableOpacity>
                    </View>

                    <Text
                      style={[
                        styles.savedEvalHeadline,
                        evalRes.actionRecommended === 'cancel_or_reschedule' && {
                          color: COLORS.danger,
                        },
                      ]}
                    >
                      {evalRes.headlineVi}
                    </Text>
                    <Text style={styles.savedEvalDetail}>{evalRes.detailVi}</Text>

                    <View style={styles.savedActionsRow}>
                      <TouchableOpacity
                        onPress={() => setPlan(saved.plan)}
                        style={styles.savedBtnOutline}
                      >
                        <Text style={styles.savedBtnOutlineText}>Xem lộ trình</Text>
                      </TouchableOpacity>

                      {(evalRes.actionRecommended === 'swap_indoor' ||
                        evalRes.actionRecommended === 'cancel_or_reschedule') && (
                        <TouchableOpacity
                          onPress={() => void handleSwapSavedPlanToIndoor(saved)}
                          style={styles.savedBtnPrimary}
                        >
                          <RefreshCw size={12} color={COLORS.onAccent} />
                          <Text style={styles.savedBtnPrimaryText}>
                            Đổi sang trong nhà
                          </Text>
                        </TouchableOpacity>
                      )}

                      {evalRes.actionRecommended === 'cancel_or_reschedule' &&
                        evalRes.suggestedClearDay && (
                          <TouchableOpacity
                            onPress={() =>
                              void handleRescheduleSavedPlan(
                                saved,
                                evalRes.suggestedClearDay!.dateIso
                              )
                            }
                            style={styles.savedBtnOutline}
                          >
                            <Calendar size={12} color={COLORS.accentDeep} />
                            <Text style={styles.savedBtnOutlineText}>
                              Dời sang {evalRes.suggestedClearDay.labelVi}
                            </Text>
                          </TouchableOpacity>
                        )}
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          {planSavedFeedback && (
            <View style={styles.feedbackBanner}>
              <CheckCircle2 size={14} color={COLORS.visited} />
              <Text style={styles.feedbackBannerText}>{planSavedFeedback}</Text>
            </View>
          )}

          {swapLog.length > 0 && (
            <View style={styles.swapDiffCard}>
              <Text style={styles.swapDiffTitle}>So sánh Trước → Sau (Chuyển sang trong nhà)</Text>
              {swapLog.map((item, idx) => (
                <Text key={idx} style={styles.swapDiffLine}>
                  • {item.fromName} → {item.toName}
                </Text>
              ))}
            </View>
          )}

          {/* Optimized Plan Result */}
          {plan && (
            <View style={styles.resultSection}>
              <View style={styles.summaryCard}>
                <View style={styles.summaryTopRow}>
                  <Text style={styles.summaryTitle}>
                    Lộ trình đề xuất ({plan.total_sites} di tích
                    {plan.meal_stop_included ? ' + 1 bữa ăn' : ''})
                  </Text>
                  <TouchableOpacity
                    onPress={() => void handleSaveCurrentPlan()}
                    style={styles.savePlanBtn}
                    activeOpacity={0.82}
                  >
                    <BookmarkCheck size={13} color={COLORS.accentDeep} />
                    <Text style={styles.savePlanBtnText}>Lưu lịch trình</Text>
                  </TouchableOpacity>
                </View>
                {plan.weather_advisory && (
                  <View style={styles.weatherAdvisoryStrip}>
                    <Umbrella size={13} color={COLORS.accentDeep} />
                    <Text style={styles.weatherAdvisoryText}>
                      {stripAiJargon(plan.weather_advisory)}
                    </Text>
                  </View>
                )}
                <Text style={styles.summarySubtitle}>{stripAiJargon(plan.summary)}</Text>

                <View style={styles.kpiRow}>
                  <View style={styles.kpiPill}>
                    <Text style={styles.kpiLabel}>Tổng thời lượng</Text>
                    <Text style={styles.kpiValue}>
                      {plan.total_duration_minutes} phút
                    </Text>
                  </View>
                  <View style={styles.kpiPill}>
                    <Text style={styles.kpiLabel}>{activeModeMeta.label}</Text>
                    <Text style={styles.kpiValue}>
                      {formatDistance(plan.total_walking_meters)} ·{' '}
                      {plan.total_walking_minutes}p
                    </Text>
                  </View>
                </View>

                <View style={styles.optBanner}>
                  <Award size={13} color={COLORS.visited} />
                  <Text style={styles.optBannerText}>
                    {plan.distance_saved_meters > 0
                      ? `Tuyến đường rút ngắn được ${formatDistance(
                          plan.distance_saved_meters
                        )} quãng đường di chuyển.`
                      : `Thứ tự di chuyển đã được sắp xếp hợp lý nhất.`}
                  </Text>
                </View>
              </View>

              {/* Stop Timeline */}
              <View style={styles.timelineList}>
                {plan.stops.map((stop) => {
                  const isMeal = stop.stop_type === 'meal';
                  return (
                    <TouchableOpacity
                      key={`${stop.order}-${stop.site_id}`}
                      activeOpacity={isMeal ? 1 : 0.8}
                      onPress={() => !isMeal && handleOpenStopDetail(stop)}
                      style={[styles.stopCard, isMeal && styles.stopCardMeal]}
                    >
                      <View style={styles.stopTopRow}>
                        <View
                          style={[
                            styles.orderCircle,
                            isMeal && styles.orderCircleMeal,
                          ]}
                        >
                          {isMeal ? (
                            <Utensils size={13} color={COLORS.white} />
                          ) : (
                            <Text style={styles.orderText}>{stop.order}</Text>
                          )}
                        </View>

                        <View style={styles.stopMain}>
                          <View style={styles.stopTimeRow}>
                            <Text style={styles.stopTime}>
                              {stop.arrival_time} – {stop.departure_time}
                            </Text>
                            <Text style={styles.stopStay}>
                              ({stop.stay_minutes} phút)
                            </Text>
                            {!isMeal && stop.venue_type && (
                              <View style={styles.scoreBadge}>
                                <Text style={styles.scoreBadgeText}>
                                  {venueTypeLabelVi(stop.venue_type)}
                                </Text>
                              </View>
                            )}
                            {!isMeal && stop.score > 0 && (
                              <View style={styles.scoreBadge}>
                                <Text style={styles.scoreBadgeText}>
                                  Phù hợp {Math.round(stop.score * 100)}%
                                </Text>
                              </View>
                            )}
                          </View>

                          <Text style={styles.stopName}>{stop.name}</Text>

                          <View style={styles.walkLegRow}>
                            {activePlanMode === 'walking' ? (
                              <Footprints size={12} color={COLORS.accentDeep} />
                            ) : activePlanMode === 'motorbike' ? (
                              <Bike size={12} color={COLORS.accentDeep} />
                            ) : (
                              <Car size={12} color={COLORS.accentDeep} />
                            )}
                            <Text style={styles.walkLegText}>
                              {activeModeMeta.label} chặng này:{' '}
                              {formatDistance(stop.walk_from_prev_meters)} (~
                              {stop.walk_from_prev_minutes} phút)
                            </Text>
                          </View>

                          {isMeal && stop.specialty_dishes.length > 0 && (
                            <Text style={styles.dishesText}>
                              Món gợi ý: {stop.specialty_dishes.join(' · ')}
                            </Text>
                          )}

                          {stop.reasons.length > 0 && (
                            <View style={styles.reasonsWrap}>
                              {stop.reasons.map((reason, rIdx) => (
                                <View key={rIdx} style={styles.reasonChip}>
                                  <Text style={styles.reasonText}>
                                    {stripAiJargon(reason)}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          )}
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}
        </ScrollView>

        {/* Footer CTA to Start Navigating the First Stop */}
        {firstHeritageSite && (
          <View style={styles.footer}>
            <TouchableOpacity
              onPress={handleStartFirstStop}
              style={styles.startTourBtn}
              activeOpacity={0.85}
            >
              <Navigation size={16} color={COLORS.onAccent} />
              <Text style={styles.startTourBtnText} numberOfLines={1}>
                Bắt đầu dẫn đường điểm 1: {firstHeritageStop?.name}
              </Text>
            </TouchableOpacity>
          </View>
        )}
    </>
  );

  if (Platform.OS === 'web') {
    if (!visible) return null;
    return (
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={onClose}
      >
        <View style={styles.webBackdrop}>
          <TouchableOpacity
            style={styles.webBackdropDismiss}
            activeOpacity={1}
            onPress={onClose}
            accessibilityLabel="Đóng hộp thoại lập lịch trình"
          />
          <View style={styles.webDialogCard}>{modalInnerContent}</View>
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        {modalInnerContent}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  webBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(20, 46, 38, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  webBackdropDismiss: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  webDialogCard: {
    width: '100%',
    maxWidth: 780,
    maxHeight: '92%',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 20,
    overflow: 'hidden',
    zIndex: 2,
    ...SHADOWS.floating,
  },
  webScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  webCloseBtn: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.md,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    marginRight: 10,
  },
  backBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  modeTabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  modeTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  modeTabBtnActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  modeTabText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  modeTabTextActive: {
    color: COLORS.onAccent,
  },
  manualWrap: {
    gap: 10,
  },
  manualSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 40,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.md,
  },
  manualSearchInput: {
    flex: 1,
    fontSize: 13.5,
    color: COLORS.ink,
    height: 38,
  },
  manualSelectedList: {
    gap: 6,
    padding: 10,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.md,
  },
  manualSelectedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  manualOrderNum: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.accentDeep,
    width: 18,
  },
  manualSelectedName: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  manualRowBtns: {
    flexDirection: 'row',
    gap: 4,
  },
  manualSmallBtn: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  manualCatalogList: {
    maxHeight: 260,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: 6,
  },
  manualCatalogListContent: {
    gap: 6,
  },
  manualCatalogRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.md,
  },
  manualCatalogRowActive: {
    borderColor: COLORS.accent,
    backgroundColor: COLORS.accentSoft,
  },
  manualCatalogName: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  manualCatalogMeta: {
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  manualPickBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  manualPickBadgeActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  manualPickBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  manualPickBadgeTextActive: {
    color: COLORS.onAccent,
  },
  datePickerRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
    marginBottom: 10,
  },
  dateChip: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 3,
    minWidth: 118,
  },
  dateChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  dateChipRain: {
    borderColor: COLORS.accentBorder,
    backgroundColor: COLORS.accentSoft,
  },
  dateChipStorm: {
    borderColor: COLORS.danger,
    backgroundColor: COLORS.dangerBg,
  },
  dateChipTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dateChipLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
  },
  dateChipLabelActive: {
    color: COLORS.onAccent,
  },
  dateChipMeta: {
    fontSize: 10.5,
    color: COLORS.inkMuted,
    fontWeight: '600',
  },
  dateChipMetaActive: {
    color: COLORS.onAccent,
  },
  dayWeatherAlert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.md,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    marginBottom: 12,
  },
  dayWeatherAlertStorm: {
    backgroundColor: COLORS.dangerBg,
    borderColor: COLORS.danger,
  },
  dayWeatherAlertTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  suggestClearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.sm,
    marginTop: 2,
  },
  suggestClearBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  savedSection: {
    gap: 10,
    marginBottom: 14,
  },
  savedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  savedSectionTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  savedCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.lg,
    padding: 14,
    gap: 6,
  },
  savedCardRain: {
    borderColor: COLORS.accent,
    backgroundColor: COLORS.accentSoft,
  },
  savedCardStorm: {
    borderColor: COLORS.danger,
    backgroundColor: COLORS.dangerBg,
  },
  savedCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  savedCardDate: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.inkMuted,
  },
  savedDeleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: COLORS.danger,
    backgroundColor: COLORS.surface,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.sm,
  },
  savedDeleteText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.danger,
  },
  savedEvalHeadline: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  savedEvalDetail: {
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.inkSecondary,
  },
  savedActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  savedBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    backgroundColor: COLORS.accent,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.sm,
  },
  savedBtnPrimaryText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  savedBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.sm,
  },
  savedBtnOutlineText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.md,
    marginBottom: 12,
  },
  feedbackBannerText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
    flex: 1,
  },
  swapDiffCard: {
    padding: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.md,
    marginBottom: 12,
    gap: 4,
  },
  swapDiffTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  swapDiffLine: {
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  summaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  savePlanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.sm,
  },
  savePlanBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  weatherAdvisoryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.sm,
    marginTop: 6,
  },
  weatherAdvisoryText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accentDeep,
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  headerTitleCol: {
    flex: 1,
    paddingRight: SPACING.sm,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: COLORS.accentDeep,
  },
  headerTitle: {
    marginTop: 2,
    fontFamily: SERIF_FONT,
    fontSize: 19,
    fontWeight: '700',
    color: COLORS.ink,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: SPACING.lg,
    gap: SPACING.md,
    paddingBottom: SPACING.xxl,
  },
  configCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    gap: SPACING.md,
    ...SHADOWS.card,
  },
  weatherContextBanner: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    padding: 12,
    gap: 7,
    ...SHADOWS.card,
  },
  weatherContextTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  weatherContextTitle: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  weatherContextMetrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  weatherContextChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.bg,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  weatherContextChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  weatherContextHint: {
    fontSize: 11.5,
    lineHeight: 16.5,
    color: COLORS.inkSecondary,
  },
  sectionLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  budgetRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  budgetChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 9,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  budgetChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  budgetChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  budgetChipTextActive: {
    color: COLORS.white,
  },
  categoryWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs + 2,
  },
  catChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  catChipActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accentBorder,
  },
  catChipText: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  catChipTextActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  mealToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingTop: SPACING.xs,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  mealToggleTextCol: {
    flex: 1,
    gap: 2,
  },
  mealLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  mealLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  mealHint: {
    fontSize: 11.5,
    color: COLORS.inkMuted,
  },
  generateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accent,
    paddingVertical: 12,
    borderRadius: RADII.md,
  },
  generateBtnDisabled: {
    opacity: 0.65,
  },
  generateBtnText: {
    color: COLORS.onAccent,
    fontSize: 13.5,
    fontWeight: '700',
  },
  errorCard: {
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
    borderRadius: RADII.lg,
    padding: SPACING.md,
    gap: 4,
  },
  errorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  errorTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  errorText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  resultSection: {
    gap: SPACING.md,
  },
  summaryCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    gap: SPACING.sm,
    ...SHADOWS.card,
  },
  summaryTitle: {
    fontFamily: SERIF_FONT,
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.ink,
  },
  summarySubtitle: {
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  kpiPill: {
    flex: 1,
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADII.md,
    padding: SPACING.sm + 2,
    gap: 2,
  },
  kpiLabel: {
    fontSize: 10.5,
    color: COLORS.inkMuted,
    fontWeight: '600',
  },
  kpiValue: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  optBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.visitedBg,
    borderWidth: 1,
    borderColor: COLORS.visitedBorder,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.sm,
  },
  optBannerText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.visited,
  },
  timelineList: {
    gap: SPACING.sm + 2,
  },
  stopCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    ...SHADOWS.card,
  },
  stopCardMeal: {
    backgroundColor: COLORS.amberBg,
    borderColor: COLORS.amberBorder,
  },
  stopTopRow: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  orderCircle: {
    width: 28,
    height: 28,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  orderCircleMeal: {
    backgroundColor: COLORS.amber,
  },
  orderText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '800',
  },
  stopMain: {
    flex: 1,
    gap: 4,
  },
  stopTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  stopTime: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
    fontVariant: ['tabular-nums'],
  },
  stopStay: {
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  scoreBadge: {
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.xs,
  },
  scoreBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.ink,
  },
  stopName: {
    fontFamily: SERIF_FONT,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  walkLegRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  walkLegText: {
    fontSize: 11.5,
    color: COLORS.inkSecondary,
  },
  dishesText: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  reasonsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 4,
  },
  reasonChip: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  reasonText: {
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  footer: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.surface,
    ...SHADOWS.bar,
  },
  startTourBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accent,
    paddingVertical: 13,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.md,
  },
  startTourBtnText: {
    color: COLORS.onAccent,
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
});
