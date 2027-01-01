import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Award,
  Bike,
  Bookmark,
  BookmarkCheck,
  Calendar,
  Camera,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudRain,
  Compass,
  Footprints,
  ListChecks,
  Lock,
  Minus,
  Navigation,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  Utensils,
  X,
} from 'lucide-react-native';
import {
  EXPERIENCE_TAG_OPTIONS,
  LEAF_GEO_ZONES,
  inferSiteTourMeta,
  zonePathMatches,
} from '../constants/tourTaxonomy';
import {
  calculateDistanceMeters,
  normalizeVietnamese,
} from '../utils/geoUtils';
import {
  HeritageSite,
  SupportedLanguage,
  TravelMode,
} from '../types/heritage';
import { MapHazardItem } from '../types/hazards';
import {
  CuratedItineraryPreset,
  ItineraryPace,
  ItineraryReplanResponse,
  ItineraryTimelineItem,
  ItineraryTransport,
  ItineraryWeather,
  MultiDayItineraryResponse,
  SavedItineraryRecord,
  SavedItineraryStatus,
} from '../types/itinerary';
import {
  extractWeatherHazardContext,
  fetchActiveHazards,
} from '../services/hazardsService';
import {
  requestItineraryReplan,
  requestMultiDayItinerary,
} from '../services/itineraryPlanner';
import {
  buildDynamicItinerarySuggestions,
  deleteSavedItineraryRecord,
  generatePlanFromPreset,
  listSavedItineraries,
  pickNextDynamicSuggestion,
  resolvePlanCoverImage,
  saveItineraryRecord,
  updateSavedItineraryRecord,
} from '../services/savedItineraryService';
import { WeatherSnapshot } from '../services/weatherService';
import { useDemoReview } from '../hooks/useDemoReview';
import { DemoReviewCard } from './DemoReviewCard';
import {
  subscribeDemoState,
  pushPhoneItinerarySnapshot,
} from '../services/demoSimService';
import {
  MonthCalendarModal,
  WheelTimePickerModal,
  addDaysIso,
  formatMinutesToHhmm,
  formatTripDateLabel,
  formatVndInputDisplay,
  getAllowedTagsForZone,
  getZoneTagHint,
  parseHhmmToMinutes,
  toLocalDateIso,
} from './ItinerarySchedulePickers';
import {
  evaluateTodayTimeWarning,
  reorderDayTimeline,
  resolveSmartDefaultSchedule,
  validateTimelineOpeningWindows,
} from '../utils/itineraryScheduleUtils';
import { ADMIN_SANS_FONT, COLORS, RADII, SHADOWS, SPACING } from '../theme';

export interface ItineraryTabViewProps {
  userLocation: [number, number];
  selectedLanguage: SupportedLanguage;
  visitedSiteIds: string[];
  allSites: HeritageSite[];
  weather?: WeatherSnapshot | null;
  initialTravelMode?: TravelMode;
  initialSubTab?: 'create' | 'saved' | 'suggestions';
  onStartNavigateStop: (site: HeritageSite, travelMode?: TravelMode) => void;
  onCheckInStop?: (site: HeritageSite) => void;
  onSelectSite: (site: HeritageSite) => void;
  onSavedCountChange?: (count: number) => void;
}

type SubTab = 'saved' | 'suggestions' | 'create';
type BuilderMode = 'smart' | 'manual';
type SavedFilter = 'all' | 'in_progress' | 'completed';

const DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 7] as const;

const TIME_WINDOW_PRESETS: Array<{
  id: string;
  label: string;
  start: string;
  end: string;
}> = [
  { id: 'full', label: 'Cả ngày (08:00–19:30)', start: '08:00', end: '19:30' },
  { id: 'morning', label: 'Buổi sáng (08:00–12:30)', start: '08:00', end: '12:30' },
  { id: 'afternoon', label: 'Buổi chiều (13:30–18:30)', start: '13:30', end: '18:30' },
  { id: 'evening', label: 'Cả ngày + Tối (08:30–21:00)', start: '08:30', end: '21:00' },
];

const BUDGET_PRESETS: Array<{ id: string; label: string; value: number | null }> = [
  { id: 'any', label: 'Không giới hạn', value: null },
  { id: '200k', label: '≤ 200k', value: 200000 },
  { id: '500k', label: '≤ 500k', value: 500000 },
  { id: '1m', label: '≤ 1 triệu', value: 1000000 },
  { id: '2m', label: '≤ 2 triệu', value: 2000000 },
];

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

const TRANSPORT_OPTIONS: Array<{ id: ItineraryTransport; label: string }> = [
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

export const ItineraryTabView: React.FC<ItineraryTabViewProps> = ({
  userLocation,
  selectedLanguage,
  visitedSiteIds,
  allSites,
  weather = null,
  initialTravelMode = 'motorbike',
  initialSubTab = 'create',
  onStartNavigateStop,
  onCheckInStop,
  onSelectSite,
  onSavedCountChange,
}) => {
  const [subTab, setSubTab] = useState<SubTab>(initialSubTab);
  const [builderMode, setBuilderMode] = useState<BuilderMode>('smart');
  const [savedFilter, setSavedFilter] = useState<SavedFilter>('all');
  const [savedList, setSavedList] = useState<SavedItineraryRecord[]>([]);
  const [loadingSaved, setLoadingSaved] = useState<boolean>(true);
  const [busySuggestionId, setBusySuggestionId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Dynamic AI Suggestions seed & next-trip recommendation after Save/Complete
  const [suggestionSeed, setSuggestionSeed] = useState<number>(0);
  const [nextTripSuggestion, setNextTripSuggestion] =
    useState<CuratedItineraryPreset | null>(null);

  // Builder form state
  const [customTitle, setCustomTitle] = useState<string>('');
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
  const initialSchedule = useMemo(() => resolveSmartDefaultSchedule(), []);
  const [startDateIso, setStartDateIso] = useState<string>(
    () => initialSchedule.startDateIso
  );
  const [calendarModalOpen, setCalendarModalOpen] = useState<boolean>(false);
  const [dayStartTime, setDayStartTime] = useState<string>(
    () => initialSchedule.dayStartTime
  );
  const [dayEndTime, setDayEndTime] = useState<string>(
    () => initialSchedule.dayEndTime
  );
  const [smartScheduleNote, setSmartScheduleNote] = useState<string | null>(
    () => initialSchedule.note
  );
  const [timePickerTarget, setTimePickerTarget] = useState<
    'start' | 'end' | null
  >(null);
  const [budgetVnd, setBudgetVnd] = useState<number | null>(null);
  const [budgetInputText, setBudgetInputText] = useState<string>('');
  const [pickedSiteIds, setPickedSiteIds] = useState<string[]>([]);
  const [sitePickerQuery, setSitePickerQuery] = useState<string>('');
  const [showAdvancedOptions, setShowAdvancedOptions] = useState<boolean>(false);
  const [isPlanning, setIsPlanning] = useState<boolean>(false);

  // Active detail workspace
  const [activeRecordId, setActiveRecordId] = useState<string | null>(null);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [activeTitle, setActiveTitle] = useState<string>('');
  const [activeStatus, setActiveStatus] =
    useState<SavedItineraryStatus>('in_progress');
  const [activePlan, setActivePlan] =
    useState<MultiDayItineraryResponse | null>(null);
  const [plannedWeatherByDay, setPlannedWeatherByDay] = useState<
    ItineraryWeather[]
  >([]);
  const [activeDayIndex, setActiveDayIndex] = useState<number>(1);
  const demoTripId = activePlan ? activeRecordId || activePlan.itineraryId : undefined;
  const demo = useDemoReview(demoTripId);
  const [finishing, setFinishing] = useState<ItineraryTimelineItem | null>(null);
  const [swapPickerTarget, setSwapPickerTarget] = useState<
    | { mode: 'replace'; item: ItineraryTimelineItem }
    | { mode: 'insert' }
    | null
  >(null);
  const [swapPickerQuery, setSwapPickerQuery] = useState<string>('');
  const displayPlan = demo.review?.plan ?? activePlan;
  useEffect(() => {
    if (demo.review?.applied) setActiveDayIndex(demo.review.day);
    setFinishing(null);
    setSwapPickerTarget(null);
  }, [demo.review?.token, demoTripId]);
  const [completedSiteIds, setCompletedSiteIds] = useState<string[]>([]);
  const [lockedSiteIds, setLockedSiteIds] = useState<string[]>([]);
  const [droppedSiteIds, setDroppedSiteIds] = useState<string[]>([]);
  const [activeHazards, setActiveHazards] = useState<MapHazardItem[]>([]);
  const [replanProposal, setReplanProposal] =
    useState<ItineraryReplanResponse | null>(null);
  const [isReplanning, setIsReplanning] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const siteById = useMemo(() => {
    const m = new Map<string, HeritageSite>();
    allSites.forEach((s) => m.set(s.id, s));
    return m;
  }, [allSites]);

  const verifiedVisitedSet = useMemo(
    () => new Set(visitedSiteIds),
    [visitedSiteIds]
  );

  const todayTimeWarning = useMemo(
    () => evaluateTodayTimeWarning(startDateIso, dayStartTime, dayEndTime),
    [startDateIso, dayStartTime, dayEndTime]
  );

  const liveWeatherCondition = useMemo<ItineraryWeather>(() => {
    const ctx = extractWeatherHazardContext(weather);
    if (ctx.weatherCondition === 'storm') return 'storm';
    if (ctx.weatherCondition === 'rain') return 'rain';
    if ((weather?.apparentTemperatureC || 30) >= 37) return 'extreme_heat';
    return ctx.weatherCondition === 'cloudy' ? 'cloudy' : 'clear';
  }, [weather]);

  // Used suggestion IDs (already saved or completed -> auto-excluded so feed always brings fresh trips!)
  const usedSuggestionIds = useMemo(
    () =>
      savedList
        .map((r) => r.presetId)
        .filter((id): id is string => Boolean(id)),
    [savedList]
  );

  // Dynamic personalized AI itinerary suggestions with verified real photos from `allSites`
  const dynamicSuggestions = useMemo(
    () =>
      buildDynamicItinerarySuggestions(allSites, {
        excludeIds: usedSuggestionIds,
        liveWeather: liveWeatherCondition,
        count: 6,
        seed: suggestionSeed,
      }),
    [allSites, usedSuggestionIds, liveWeatherCondition, suggestionSeed]
  );

  const reloadSavedList = useCallback(async () => {
    setLoadingSaved(true);
    try {
      const items = await listSavedItineraries();
      setSavedList(items);
      onSavedCountChange?.(items.length);
    } finally {
      setLoadingSaved(false);
    }
  }, [onSavedCountChange]);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    void reloadSavedList();
  }, [reloadSavedList]);

  useEffect(() => {
    void fetchActiveHazards({ weather, zonePath }).then(setActiveHazards);
  }, [weather, zonePath]);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3200);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const triggerNextTripSuggestion = useCallback(
    (extraExcludedIds: string[] = []) => {
      const nextSeed = suggestionSeed + 1;
      setSuggestionSeed(nextSeed);
      const fresh = pickNextDynamicSuggestion(allSites, {
        excludeIds: [...usedSuggestionIds, ...extraExcludedIds],
        liveWeather: liveWeatherCondition,
        seed: nextSeed + Math.floor(Date.now() / 1000) % 17,
      });
      setNextTripSuggestion(fresh);
    },
    [allSites, liveWeatherCondition, suggestionSeed, usedSuggestionIds]
  );

  const openSavedRecord = (rec: SavedItineraryRecord) => {
    const rawPlan = rec.plan as Partial<MultiDayItineraryResponse> | undefined;
    const safeDays = Array.isArray(rawPlan?.days)
      ? rawPlan.days.map((d, idx) => ({
          ...d,
          dayIndex: typeof d?.dayIndex === 'number' ? d.dayIndex : idx + 1,
          themeTitle: d?.themeTitle || `Ngày ${idx + 1}`,
          primaryZonePath: d?.primaryZonePath || rec.zonePath || 'hcm',
          weatherCondition: d?.weatherCondition || 'clear',
          totalDistanceKm: Number(d?.totalDistanceKm || 0),
          totalTravelMinutes: Number(d?.totalTravelMinutes || 0),
          totalVisitMinutes: Number(d?.totalVisitMinutes || 0),
          timeline: Array.isArray(d?.timeline)
            ? d.timeline.map((it) => ({
                ...it,
                reasons: Array.isArray(it?.reasons) ? it.reasons : [],
              }))
            : [],
        }))
      : [];
    const totalSitesFallback = safeDays.reduce(
      (acc, d) =>
        acc + d.timeline.filter((it) => it.itemType === 'site').length,
      0
    );
    const totalMealsFallback = safeDays.reduce(
      (acc, d) =>
        acc + d.timeline.filter((it) => it.itemType === 'meal').length,
      0
    );
    const safePlan: MultiDayItineraryResponse = {
      itineraryId: rawPlan?.itineraryId || rec.id,
      zonePath: rawPlan?.zonePath || rec.zonePath || 'hcm',
      numDays: rawPlan?.numDays || rec.numDays || Math.max(1, safeDays.length),
      transportMode: rawPlan?.transportMode || rec.transportMode || 'motorbike',
      pace: rawPlan?.pace || rec.pace || 'balanced',
      summary: {
        totalSites: rawPlan?.summary?.totalSites ?? totalSitesFallback,
        totalMeals: rawPlan?.summary?.totalMeals ?? totalMealsFallback,
        totalDistanceKm: rawPlan?.summary?.totalDistanceKm ?? 0,
        estimatedTicketVnd: rawPlan?.summary?.estimatedTicketVnd ?? 0,
        estimatedFoodVnd: rawPlan?.summary?.estimatedFoodVnd ?? 0,
        estimatedTotalVnd: rawPlan?.summary?.estimatedTotalVnd ?? 0,
        solverRuntimeMs: rawPlan?.summary?.solverRuntimeMs ?? 0,
        algorithm: rawPlan?.summary?.algorithm || 'saved-itinerary',
      },
      warnings: Array.isArray(rawPlan?.warnings) ? rawPlan.warnings : [],
      days: safeDays,
    };

    const safeWeatherByDay = Array.isArray(rec.plannedWeatherByDay)
      ? rec.plannedWeatherByDay
      : [];

    setActiveRecordId(rec.id);
    setActivePresetId(rec.presetId ?? null);
    setActiveTitle(rec.title || `Lịch trình ${safePlan.numDays} ngày`);
    setActiveStatus(rec.status || 'in_progress');
    setActivePlan(safePlan);
    setPlannedWeatherByDay(
      safeWeatherByDay.length > 0
        ? safeWeatherByDay
        : safeDays.map((d) => d.weatherCondition)
    );
    setCompletedSiteIds(
      Array.isArray(rec.completedSiteIds) ? rec.completedSiteIds : []
    );
    setLockedSiteIds(Array.isArray(rec.lockedSiteIds) ? rec.lockedSiteIds : []);
    setDroppedSiteIds(
      Array.isArray(rec.droppedSiteIds) ? rec.droppedSiteIds : []
    );
    setActiveDayIndex(safeDays[0]?.dayIndex ?? 1);
    setReplanProposal(null);
    setNextTripSuggestion(null);
  };

  const handleLaunchSuggestion = async (
    suggestion: CuratedItineraryPreset,
    saveImmediately: boolean
  ) => {
    setBusySuggestionId(suggestion.id);
    try {
      const hazardsNow = await fetchActiveHazards({
        weather,
        zonePath: suggestion.zonePath,
      });
      setActiveHazards(hazardsNow);
      const { plan } = await generatePlanFromPreset(
        suggestion,
        allSites,
        hazardsNow,
        selectedLanguage
      );
      if (saveImmediately) {
        const cover =
          suggestion.coverImage || resolvePlanCoverImage(plan, allSites);
        const { record, syncedCloud } = await saveItineraryRecord({
          title: suggestion.title,
          plan,
          presetId: suggestion.id,
          coverImage: cover,
          plannedWeatherByDay: suggestion.weatherByDay,
          isActive: true,
          status: 'in_progress',
        });
        const nextList = await listSavedItineraries();
        setSavedList(nextList);
        onSavedCountChange?.(nextList.length);
        openSavedRecord(record);
        // Automatically generate a fresh replacement suggestion!
        triggerNextTripSuggestion([suggestion.id]);
        setToastMsg(
          syncedCloud
            ? `Đã lưu "${suggestion.title}" & tự đề xuất thêm hành trình mới!`
            : `Đã lưu "${suggestion.title}" · Đã tự đề xuất thêm hành trình mới!`
        );
      } else {
        setActiveRecordId(null);
        setActivePresetId(suggestion.id);
        setActiveTitle(suggestion.title);
        setActiveStatus('planned');
        setActivePlan(plan);
        setPlannedWeatherByDay(suggestion.weatherByDay);
        setCompletedSiteIds([]);
        setLockedSiteIds([]);
        setDroppedSiteIds([]);
        setActiveDayIndex(1);
        setReplanProposal(null);
        setNextTripSuggestion(null);
      }
    } finally {
      setBusySuggestionId(null);
    }
  };

  const filteredPickerSites = useMemo(() => {
    const q = normalizeVietnamese(sitePickerQuery.trim());
    return allSites
      .filter((s) => {
        const meta =
          s.tourMeta ||
          inferSiteTourMeta({
            siteId: s.id,
            nameVi: s.translations.vi.name,
            category: s.category,
            city: s.city,
            district: s.district,
            lat: s.lat,
            lng: s.lng,
            openingHours: s.translations.vi.openingHours,
            ticketPrice: s.ticketPrice,
          });
        if (zonePath !== 'hcm' && !zonePathMatches(meta.zonePath, zonePath)) {
          return false;
        }
        if (!q) return true;
        const hay = normalizeVietnamese(
          `${s.translations.vi.name} ${s.translations.en?.name || ''} ${s.city} ${s.address || ''}`
        );
        return hay.includes(q);
      })
      .slice(0, 24);
  }, [allSites, sitePickerQuery, zonePath]);

  const togglePickedSite = (siteId: string) => {
    setPickedSiteIds((prev) =>
      prev.includes(siteId)
        ? prev.filter((id) => id !== siteId)
        : [...prev, siteId]
    );
  };

  const movePickedSite = (siteId: string, delta: -1 | 1) => {
    setPickedSiteIds((prev) => {
      const idx = prev.indexOf(siteId);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const buildManualCustomPlan = (
    orderedSites: HeritageSite[],
    windowSpec: { start: string; end: string },
    wVec: ItineraryWeather[]
  ): MultiDayItineraryResponse => {
    const parseMin = (hhmm: string, fb: number) => {
      const [h, m] = hhmm.split(':').map(Number);
      return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : fb;
    };
    const fmtMin = (mins: number) => {
      const c = Math.max(0, Math.min(1439, Math.round(mins)));
      return `${String(Math.floor(c / 60)).padStart(2, '0')}:${String(c % 60).padStart(2, '0')}`;
    };
    const startMin = parseMin(windowSpec.start, 480);
    const speedKmh =
      transportMode === 'walking' ? 4.5 : transportMode === 'car' ? 30 : 28;
    const perDay = Math.max(1, Math.ceil(orderedSites.length / numDays));
    const days: MultiDayItineraryResponse['days'] = [];
    let totalSites = 0;
    let totalMeals = 0;
    let totalDistKm = 0;
    let ticketVnd = 0;
    let foodVnd = 0;

    for (let d = 0; d < numDays; d++) {
      const chunk = orderedSites.slice(d * perDay, (d + 1) * perDay);
      let cursor = startMin;
      let prevLat = userLocation[0];
      let prevLng = userLocation[1];
      let dayDistM = 0;
      let dayTravelMin = 0;
      let dayVisitMin = 0;
      let lunchInserted = false;
      const timeline: ItineraryTimelineItem[] = [];

      for (const s of chunk) {
        const meta =
          s.tourMeta ||
          inferSiteTourMeta({
            siteId: s.id,
            nameVi: s.translations.vi.name,
            category: s.category,
            city: s.city,
            district: s.district,
            lat: s.lat,
            lng: s.lng,
            openingHours: s.translations.vi.openingHours,
            ticketPrice: s.ticketPrice,
          });
        const distM = Math.round(
          calculateDistanceMeters(prevLat, prevLng, s.lat, s.lng) * 1.3
        );
        const travelMin =
          distM < 40
            ? 0
            : Math.max(2, Math.round((distM / 1000 / speedKmh) * 60 + 2));
        cursor += travelMin;
        const visitMin = meta.recommendedVisitMinutes || 50;
        timeline.push({
          order: timeline.length + 1,
          itemType: 'site',
          siteId: s.id,
          restaurantId: null,
          mealSlot: null,
          title: s.translations[selectedLanguage]?.name || s.translations.vi.name,
          subtitle: s.city,
          zonePath: meta.zonePath,
          spaceType: meta.spaceType,
          lat: s.lat,
          lng: s.lng,
          arrivalTime: fmtMin(cursor),
          departureTime: fmtMin(cursor + visitMin),
          durationMinutes: visitMin,
          travelFromPrevMinutes: travelMin,
          travelFromPrevMeters: distM,
          detourMeters: 0,
          estimatedCostVnd: meta.ticketVnd || 0,
          score: 1.0,
          imageUrl: s.coverImage || '',
          reasons: ['Địa điểm bạn tự chọn theo ý muốn'],
        });
        cursor += visitMin;
        dayDistM += distM;
        dayTravelMin += travelMin;
        dayVisitMin += visitMin;
        ticketVnd += meta.ticketVnd || 0;
        totalSites += 1;
        prevLat = s.lat;
        prevLng = s.lng;

        if (
          includeMeals &&
          !lunchInserted &&
          cursor >= 660 &&
          cursor <= 840 &&
          s.nearbyRestaurants.length > 0
        ) {
          const rest = s.nearbyRestaurants[0];
          timeline.push({
            order: timeline.length + 1,
            itemType: 'meal',
            siteId: null,
            restaurantId: rest.id,
            mealSlot: 'lunch',
            title: rest.name,
            subtitle: rest.cuisine || 'Ẩm thực địa phương',
            zonePath: meta.zonePath,
            spaceType: 'indoor',
            lat: rest.lat || s.lat,
            lng: rest.lng || s.lng,
            arrivalTime: fmtMin(cursor + 5),
            departureTime: fmtMin(cursor + 55),
            durationMinutes: 50,
            travelFromPrevMinutes: 5,
            travelFromPrevMeters: 250,
            detourMeters: 250,
            estimatedCostVnd: 90000,
            score: 0.9,
            imageUrl: rest.imageUrl || s.coverImage || '',
            reasons: ['Gợi ý quán ngon ngay cạnh điểm tham quan'],
          });
          cursor += 55;
          totalMeals += 1;
          foodVnd += 90000;
          lunchInserted = true;
        }
      }

      const dayKm = Number((dayDistM / 1000).toFixed(2));
      totalDistKm += dayKm;
      days.push({
        dayIndex: d + 1,
        themeTitle: `Ngày ${d + 1} · Lịch trình tự chọn`,
        primaryZonePath: zonePath,
        weatherCondition: wVec[d] || 'clear',
        totalDistanceKm: dayKm,
        totalTravelMinutes: dayTravelMin,
        totalVisitMinutes: dayVisitMin,
        timeline,
      });
    }

    return {
      itineraryId: `manual-${Date.now().toString(36)}`,
      zonePath,
      numDays,
      transportMode,
      pace,
      summary: {
        totalSites,
        totalMeals,
        totalDistanceKm: Number(totalDistKm.toFixed(2)),
        estimatedTicketVnd: ticketVnd,
        estimatedFoodVnd: foodVnd,
        estimatedTotalVnd: ticketVnd + foodVnd,
        solverRuntimeMs: 1.5,
        algorithm: 'manual-custom-builder-v1',
      },
      warnings: [],
      days,
    };
  };

  const allowedTagsForZone = useMemo(
    () => getAllowedTagsForZone(zonePath),
    [zonePath]
  );

  const visibleExperienceTags = useMemo(
    () =>
      EXPERIENCE_TAG_OPTIONS.filter((tag) =>
        allowedTagsForZone.includes(tag.id)
      ),
    [allowedTagsForZone]
  );

  const zoneTagHint = useMemo(() => getZoneTagHint(zonePath), [zonePath]);

  const handleSelectZonePath = (nextZone: string) => {
    setZonePath(nextZone);
    const allowed = new Set<string>(getAllowedTagsForZone(nextZone));
    setSelectedTags((prev) => prev.filter((t) => allowed.has(t)));
    if (nextZone !== 'hcm') {
      setPickedSiteIds((prev) => {
        const kept = prev.filter((id) => {
          const s = siteById.get(id);
          if (!s) return false;
          const meta =
            s.tourMeta ||
            inferSiteTourMeta({
              siteId: s.id,
              nameVi: s.translations.vi.name,
              category: s.category,
              city: s.city,
              district: s.district,
              lat: s.lat,
              lng: s.lng,
              openingHours: s.translations.vi.openingHours,
              ticketPrice: s.ticketPrice,
            });
          return zonePathMatches(meta.zonePath, nextZone);
        });
        if (kept.length < prev.length) {
          setToastMsg(
            `Đã bỏ ${prev.length - kept.length} điểm ngoài khu vực vừa chọn.`
          );
        }
        return kept;
      });
    }
  };

  const handleConfirmWheelTime = (hhmm: string) => {
    if (timePickerTarget === 'start') {
      setDayStartTime(hhmm);
      const sMin = parseHhmmToMinutes(hhmm);
      const eMin = parseHhmmToMinutes(dayEndTime);
      if (eMin < sMin + 90) {
        setDayEndTime(formatMinutesToHhmm(Math.min(23 * 60 + 45, sMin + 180)));
      }
    } else if (timePickerTarget === 'end') {
      const sMin = parseHhmmToMinutes(dayStartTime);
      const eMin = parseHhmmToMinutes(hhmm);
      if (eMin < sMin + 60) {
        setToastMsg('Giờ kết thúc phải sau giờ bắt đầu ít nhất 60 phút.');
        setDayEndTime(formatMinutesToHhmm(Math.min(23 * 60 + 45, sMin + 120)));
      } else {
        setDayEndTime(hhmm);
      }
    }
  };

  const handleBudgetPresetPress = (val: number | null) => {
    setBudgetVnd(val);
    setBudgetInputText(val ? val.toLocaleString('vi-VN') : '');
  };

  const handleBudgetInputChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 9);
    if (!digits) {
      setBudgetInputText('');
      setBudgetVnd(null);
      return;
    }
    const num = Number(digits);
    setBudgetInputText(formatVndInputDisplay(digits));
    setBudgetVnd(Number.isFinite(num) && num > 0 ? num : null);
  };

  const resolveWeatherVectorForTrip = (
    isoStart: string,
    daysCount: number
  ): ItineraryWeather[] => {
    const todayIso = toLocalDateIso(new Date());
    return Array.from({ length: daysCount }, (_, i) => {
      const dayIso = addDaysIso(isoStart, i);
      if (dayIso === todayIso) return liveWeatherCondition;
      return 'clear';
    });
  };

  const handleGenerateCustom = async () => {
    const liveCheck = evaluateTodayTimeWarning(
      startDateIso,
      dayStartTime,
      dayEndTime
    );
    const windowSpec = {
      start: liveCheck.effectiveStartTime,
      end: liveCheck.effectiveEndTime,
    };
    if (liveCheck.isStartInPast && !liveCheck.isTooLateForToday) {
      setDayStartTime(liveCheck.effectiveStartTime);
    }
    const wVec = resolveWeatherVectorForTrip(startDateIso, numDays);
    const zoneLabel =
      ZONE_PICKER_OPTIONS.find((z) => z.path === zonePath)?.label || 'TP.HCM';
    const dateSuffix =
      numDays === 1
        ? formatTripDateLabel(startDateIso)
        : `${formatTripDateLabel(startDateIso)} – ${formatTripDateLabel(addDaysIso(startDateIso, numDays - 1))}`;

    if (builderMode === 'manual') {
      const chosen = pickedSiteIds
        .map((id) => siteById.get(id))
        .filter((s): s is HeritageSite => Boolean(s));
      if (chosen.length === 0) {
        setToastMsg('Vui lòng chọn ít nhất 1 địa điểm để tạo lịch trình thủ công.');
        return;
      }
      const plan = buildManualCustomPlan(chosen, windowSpec, wVec);
      if (liveCheck.message) {
        plan.warnings = [liveCheck.message, ...(plan.warnings || [])];
      }
      setActiveRecordId(null);
      setActivePresetId(null);
      setActiveTitle(
        customTitle.trim() ||
          `Lịch trình tự chọn · ${dateSuffix} (${chosen.length} điểm)`
      );
      setActiveStatus('planned');
      setActivePlan(plan);
      setPlannedWeatherByDay(wVec);
      setCompletedSiteIds(
        chosen.map((s) => s.id).filter((id) => verifiedVisitedSet.has(id))
      );
      setLockedSiteIds(pickedSiteIds);
      setDroppedSiteIds([]);
      setActiveDayIndex(1);
      setReplanProposal(null);
      setNextTripSuggestion(null);
      return;
    }

    setIsPlanning(true);
    try {
      const hazardsNow = await fetchActiveHazards({ weather, zonePath });
      setActiveHazards(hazardsNow);
      const validTags = selectedTags.filter((t) =>
        allowedTagsForZone.includes(t as never)
      );
      const { plan } = await requestMultiDayItinerary(
        {
          numDays,
          zonePath,
          startLat: userLocation[0],
          startLng: userLocation[1],
          transportMode,
          pace,
          preferredTags: validTags,
          dayStartTime: windowSpec.start,
          dayEndTime: windowSpec.end,
          budgetVnd,
          includeMeals,
          excludeVisited,
          visitedSiteIds,
          mustIncludeSiteIds: pickedSiteIds,
          weatherByDay: wVec,
          allowIslandTransfer: zonePath === 'hcm.con_dao',
          language: selectedLanguage,
        },
        allSites,
        hazardsNow
      );
      const finalPlan: MultiDayItineraryResponse = liveCheck.message
        ? {
            ...plan,
            warnings: [liveCheck.message, ...(plan.warnings || [])],
          }
        : plan;
      const verifiedInPlan = (finalPlan.days || [])
        .flatMap((d) => d.timeline || [])
        .filter((it) => it.itemType === 'site' && it.siteId && verifiedVisitedSet.has(it.siteId))
        .map((it) => it.siteId!);
      setActiveRecordId(null);
      setActivePresetId(null);
      setActiveTitle(
        customTitle.trim() || `Lịch trình ${zoneLabel} · ${dateSuffix}`
      );
      setActiveStatus('planned');
      setActivePlan(finalPlan);
      setPlannedWeatherByDay(wVec);
      setCompletedSiteIds(Array.from(new Set(verifiedInPlan)));
      setLockedSiteIds(pickedSiteIds);
      setDroppedSiteIds([]);
      setActiveDayIndex(1);
      setReplanProposal(null);
      setNextTripSuggestion(null);
    } finally {
      setIsPlanning(false);
    }
  };

  const handleSaveActivePlan = async () => {
    if (!activePlan) return;
    setIsSaving(true);
    try {
      const isNewSave = !activeRecordId;
      const cover = resolvePlanCoverImage(activePlan, allSites);
      const { record, syncedCloud } = await saveItineraryRecord({
        id: activeRecordId || undefined,
        title:
          activeTitle.trim() || `Lịch trình ${activePlan.numDays} ngày TP.HCM`,
        plan: activePlan,
        presetId: activePresetId,
        coverImage: cover,
        completedSiteIds,
        lockedSiteIds,
        droppedSiteIds,
        plannedWeatherByDay,
        isActive: activeStatus !== 'completed',
        status: activeStatus === 'completed' ? 'completed' : 'in_progress',
      });
      setActiveRecordId(record.id);
      setActiveStatus(record.status);
      const nextList = await listSavedItineraries();
      setSavedList(nextList);
      onSavedCountChange?.(nextList.length);
      if (isNewSave) {
        triggerNextTripSuggestion(activePresetId ? [activePresetId] : []);
      }
      setToastMsg(
        syncedCloud
          ? 'Đã lưu lịch trình & tự đề xuất thêm hành trình mới cho bạn!'
          : 'Đã lưu lịch trình · Đã đề xuất thêm hành trình mới!'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleMarkJourneyCompleted = async () => {
    if (!activePlan) return;
    const allStopIds = Array.from(
      new Set(
        (activePlan.days || [])
          .flatMap((d) => d.timeline || [])
          .filter((it) => it.itemType === 'site' && it.siteId)
          .map((it) => it.siteId!)
      )
    );
    const missingPhotoIds = allStopIds.filter((id) => !verifiedVisitedSet.has(id));
    if (missingPhotoIds.length > 0) {
      setToastMsg(
        `Còn ${missingPhotoIds.length}/${allStopIds.length} điểm chưa chụp ảnh minh chứng check-in. Vui lòng chụp ảnh từng điểm trước khi hoàn thành chuyến đi!`
      );
      return;
    }
    const mergedCompleted = Array.from(
      new Set([...completedSiteIds, ...allStopIds])
    );
    setCompletedSiteIds(mergedCompleted);
    setActiveStatus('completed');

    if (activeRecordId) {
      await updateSavedItineraryRecord(activeRecordId, {
        status: 'completed',
        isActive: false,
        completedSiteIds: mergedCompleted,
        completedAt: new Date().toISOString(),
      });
    } else {
      const cover = resolvePlanCoverImage(activePlan, allSites);
      const { record } = await saveItineraryRecord({
        title:
          activeTitle.trim() || `Lịch trình ${activePlan.numDays} ngày TP.HCM`,
        plan: activePlan,
        presetId: activePresetId,
        coverImage: cover,
        completedSiteIds: mergedCompleted,
        lockedSiteIds,
        droppedSiteIds,
        plannedWeatherByDay,
        isActive: false,
        status: 'completed',
        completedAt: new Date().toISOString(),
      });
      setActiveRecordId(record.id);
    }

    const nextList = await listSavedItineraries();
    setSavedList(nextList);
    onSavedCountChange?.(nextList.length);
    triggerNextTripSuggestion(activePresetId ? [activePresetId] : []);
    setToastMsg(
      'Chúc mừng bạn đã hoàn thành hành trình! Đã gợi ý chuyến đi mới bên dưới.'
    );
  };

  const persistProgressIfSaved = useCallback(
    async (patch: {
      plan?: MultiDayItineraryResponse;
      completedSiteIds?: string[];
      lockedSiteIds?: string[];
      droppedSiteIds?: string[];
      plannedWeatherByDay?: ItineraryWeather[];
      status?: SavedItineraryStatus;
      isActive?: boolean;
    }) => {
      if (!activeRecordId) return;
      const updated = await updateSavedItineraryRecord(activeRecordId, patch);
      if (updated) setActiveStatus(updated.status);
      const nextList = await listSavedItineraries();
      setSavedList(nextList);
      onSavedCountChange?.(nextList.length);
    },
    [activeRecordId, onSavedCountChange]
  );

  const handleSetActiveSaved = async (id: string) => {
    await updateSavedItineraryRecord(id, {
      isActive: true,
      status: 'in_progress',
    });
    const nextList = await listSavedItineraries();
    setSavedList(nextList);
    onSavedCountChange?.(nextList.length);
    setToastMsg('Đã đặt làm lịch trình đang đi!');
  };

  const handleDeleteSaved = async (id: string) => {
    await deleteSavedItineraryRecord(id);
    if (activeRecordId === id) {
      setActiveRecordId(null);
      setActivePlan(null);
    }
    const nextList = await listSavedItineraries();
    setSavedList(nextList);
    onSavedCountChange?.(nextList.length);
    setToastMsg('Đã xóa lịch trình.');
  };

  const applyReplanPlan = (
    nextSubPlan: MultiDayItineraryResponse,
    nextWeatherVec?: ItineraryWeather[]
  ) => {
    if (!activePlan) return;
    const pastDays = activePlan.days.filter((d) => d.dayIndex < activeDayIndex);
    const curPrev = activePlan.days.find((d) => d.dayIndex === activeDayIndex);
    const frozenItems = (curPrev?.timeline || []).filter(
      (it) =>
        it.itemType === 'site' &&
        it.siteId &&
        completedSiteIds.includes(it.siteId)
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
    const finalPlan: MultiDayItineraryResponse = {
      ...nextSubPlan,
      numDays: activePlan.numDays,
      days: [...pastDays, ...mergedDays],
    };
    setActivePlan(finalPlan);
    const nextW = nextWeatherVec || plannedWeatherByDay;
    if (nextWeatherVec) setPlannedWeatherByDay(nextWeatherVec);
    setReplanProposal(null);
    void persistProgressIfSaved({
      plan: finalPlan,
      plannedWeatherByDay: nextW,
    });
    setToastMsg('Đã áp dụng lộ trình mới!');
  };

  const triggerReplan = async (override: {
    liveToday?: ItineraryWeather;
    trafficFactor?: number;
    includeFloodHazards?: boolean;
    nextDropped?: string[];
    nextLocked?: string[];
    forceAddSiteIds?: string[];
    autoApply?: boolean;
    timeOffsetMinutes?: number;
    simulatedTimeHhmm?: string;
    simulateCompletedCount?: number;
    precipitationProb?: number;
    windKmh?: number;
    feelsLikeC?: number;
    previousSeverity?: 'normal' | 'warning' | 'critical';
    notifyToast?: string;
  }) => {
    if (!activePlan) return;
    setIsReplanning(true);
    try {
      const drop = override.nextDropped ?? droppedSiteIds;
      const locked = override.nextLocked ?? lockedSiteIds;
      const dayObj =
        activePlan.days.find((d) => d.dayIndex === activeDayIndex) ||
        activePlan.days[0];
      const daySiteItems = (dayObj?.timeline || []).filter(
        (it) => it.itemType === 'site'
      );
      const origIndoor = daySiteItems.length
        ? daySiteItems.filter((it) => it.spaceType === 'indoor').length /
          daySiteItems.length
        : 0;
      const remIds: string[] = [];
      activePlan.days
        .filter((d) => d.dayIndex >= activeDayIndex)
        .forEach((d) =>
          d.timeline.forEach((it) => {
            if (
              it.itemType === 'site' &&
              it.siteId &&
              !completedSiteIds.includes(it.siteId)
            ) {
              remIds.push(it.siteId);
            }
          })
        );
      const nextLiveWeather: ItineraryWeather[] = Array.from(
        { length: activePlan.numDays },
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
            zonePath: activePlan.zonePath,
          })
        : activeHazards;

      const effectiveCompletedIds =
        typeof override.simulateCompletedCount === 'number'
          ? daySiteItems
              .slice(0, override.simulateCompletedCount)
              .map((it) => it.siteId)
              .filter((id): id is string => Boolean(id))
          : completedSiteIds;
      const effectiveCompletedSet = new Set(effectiveCompletedIds);
      const lastDone =
        typeof override.simulateCompletedCount === 'number' &&
        override.simulateCompletedCount > 0
          ? daySiteItems[
              Math.min(
                daySiteItems.length - 1,
                override.simulateCompletedCount - 1
              )
            ]
          : [...daySiteItems]
              .reverse()
              .find((it) => it.siteId && verifiedVisitedSet.has(it.siteId));
      const nowDate = new Date();
      const plannedAnchorHhmm =
        lastDone?.departureTime || daySiteItems[0]?.arrivalTime || dayStartTime;
      const realNowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
      const simulatedCurrentMin = override.simulatedTimeHhmm
        ? parseHhmmToMinutes(override.simulatedTimeHhmm)
        : typeof override.timeOffsetMinutes === 'number'
          ? Math.max(
              0,
              Math.min(
                23 * 60 + 55,
                parseHhmmToMinutes(plannedAnchorHhmm) + override.timeOffsetMinutes
              )
            )
          : realNowMin;
      const realNowHhmm = formatMinutesToHhmm(simulatedCurrentMin);
      const { result } = await requestItineraryReplan(
        {
          itineraryId: activePlan.itineraryId,
          zonePath: activePlan.zonePath,
          numDays: activePlan.numDays,
          currentDayIndex: activeDayIndex,
          currentTime: realNowHhmm,
          plannedCurrentTime: plannedAnchorHhmm,
          currentLat: lastDone ? lastDone.lat : userLocation[0],
          currentLng: lastDone ? lastDone.lng : userLocation[1],
          transportMode: activePlan.transportMode,
          pace: activePlan.pace,
          preferredTags: selectedTags,
          includeMeals,
          completedSiteIds: effectiveCompletedIds,
          lockedSiteIds: locked,
          droppedSiteIds: drop,
          forceAddSiteIds: override.forceAddSiteIds || [],
          plannedWeatherByDay,
          liveWeatherByDay: nextLiveWeather,
          precipitationProb:
            typeof override.precipitationProb === 'number'
              ? override.precipitationProb
              : override.liveToday === 'rain' || override.liveToday === 'storm'
                ? 85
                : 15,
          windKmh:
            typeof override.windKmh === 'number'
              ? override.windKmh
              : override.liveToday === 'storm'
                ? 52
                : 14,
          feelsLikeC:
            typeof override.feelsLikeC === 'number'
              ? override.feelsLikeC
              : undefined,
          trafficDelayFactor: override.trafficFactor || 1.0,
          previousSeverity:
            override.previousSeverity === 'normal'
              ? 'info'
              : override.previousSeverity,
          originalRemainingSiteIds: remIds.filter(
            (id) => !effectiveCompletedSet.has(id)
          ),
          originalIndoorRatio: origIndoor,
          language: selectedLanguage,
        },
        allSites,
        hazardsForReplan
      );

      if (override.autoApply) {
        applyReplanPlan(result.recommendedPlan, nextLiveWeather);
        if (override.notifyToast) {
          setToastMsg(override.notifyToast);
        }
      } else {
        setReplanProposal(result);
        if (override.notifyToast && result.shouldNotifyUser) {
          setToastMsg(override.notifyToast);
        }
      }
    } finally {
      setIsReplanning(false);
    }
  };

  // Silently sync whichever itinerary is currently open on the phone (new or saved)
  // to `/api/v1/demo/active-itinerary` so `/demo-control` mirrors the exact same trip.
  useEffect(() => {
    if (!activePlan) return;
    const dayObj =
      activePlan.days.find((d) => d.dayIndex === activeDayIndex) ||
      activePlan.days[0];
    const daySiteItems = (dayObj?.timeline || []).filter(
      (it) => it.itemType === 'site'
    );
    const lastDone = [...daySiteItems]
      .reverse()
      .find((it) => it.siteId && verifiedVisitedSet.has(it.siteId));
    const plannedAnchor =
      lastDone?.departureTime || daySiteItems[0]?.arrivalTime || dayStartTime;
    const remainingIds: string[] = [];
    const stopsPreview: Array<{
      day: number;
      site_id: string;
      title: string;
      arrival: string;
      departure: string;
      completed: boolean;
    }> = [];
    activePlan.days.forEach((d) => {
      (d.timeline || []).forEach((it) => {
        if (it.itemType === 'site' && it.siteId) {
          const isDone = completedSiteIds.includes(it.siteId);
          if (!isDone) remainingIds.push(it.siteId);
          stopsPreview.push({
            day: d.dayIndex,
            site_id: it.siteId,
            title: it.title || it.siteId,
            arrival: it.arrivalTime || '',
            departure: it.departureTime || '',
            completed: isDone,
          });
        }
      });
    });
    const publish = () => pushPhoneItinerarySnapshot({
      itinerary_id: activeRecordId || activePlan.itineraryId,
      days: activePlan.days,
      title:
        activePlan.days[0]?.themeTitle ||
        `Lịch trình ${activePlan.numDays} ngày`,
      zone_path: activePlan.zonePath,
      num_days: activePlan.numDays,
      current_day_index: activeDayIndex,
      transport_mode: activePlan.transportMode,
      pace: activePlan.pace,
      day_start_time: dayStartTime,
      day_end_time: dayEndTime,
      budget_vnd: budgetVnd,
      include_meals: includeMeals,
      completed_site_ids: completedSiteIds,
      locked_site_ids: lockedSiteIds,
      dropped_site_ids: droppedSiteIds,
      planned_weather_by_day: plannedWeatherByDay,
      remaining_site_ids: remainingIds,
      planned_anchor_time: plannedAnchor,
      current_lat: lastDone ? lastDone.lat : userLocation[0],
      current_lng: lastDone ? lastDone.lng : userLocation[1],
      stops_preview: stopsPreview,
    });
    void publish();
    // A dev-server reload clears its in-memory snapshot while the phone stays mounted.
    let initial = true;
    const unsubscribe = subscribeDemoState(state => {
      if (!initial && !state.active && state.version === 0) void publish();
    });
    initial = false;
    return unsubscribe;
  }, [
    activeRecordId,
    activePlan,
    activeDayIndex,
    completedSiteIds,
    lockedSiteIds,
    droppedSiteIds,
    plannedWeatherByDay,
    dayStartTime,
    dayEndTime,
    budgetVnd,
    includeMeals,
    userLocation,
    verifiedVisitedSet,
  ]);

  // Silent background listener for the laptop Demo Control Panel (`/demo-control`):
  // Keeps the phone UI 100% clean while automatically reacting when a scenario is clicked on laptop.
  const lastDemoVersionRef = useRef<number>(-1);
  const triggerReplanRef = useRef(triggerReplan);
  triggerReplanRef.current = triggerReplan;
  useEffect(() => {
    if (!activePlan) return;
    return subscribeDemoState((st) => {
      // Targeted simulations share the exact proposal shown on the laptop.
      if (st.target_itinerary_id) {
        setReplanProposal(null);
        return;
      }
      if (lastDemoVersionRef.current === -1) {
        lastDemoVersionRef.current = st.version;
        if (!st.active) return;
      } else if (st.version === lastDemoVersionRef.current) {
        return;
      }
      lastDemoVersionRef.current = st.version;
      if (!st.active) {
        setReplanProposal(null);
        return;
      }
      void triggerReplanRef.current({
        liveToday: st.weather_condition || undefined,
        trafficFactor: st.traffic_delay_factor || 1.0,
        includeFloodHazards: st.inject_q1_flood,
        timeOffsetMinutes: st.time_offset_minutes,
        simulatedTimeHhmm: st.simulated_time_hhmm || undefined,
        simulateCompletedCount:
          st.simulate_completed_count !== null
            ? st.simulate_completed_count
            : undefined,
        precipitationProb:
          st.precipitation_prob !== null ? st.precipitation_prob : undefined,
        windKmh: st.wind_kmh !== null ? st.wind_kmh : undefined,
        feelsLikeC: st.feels_like_c !== null ? st.feels_like_c : undefined,
        previousSeverity: st.previous_severity || undefined,
        notifyToast: `Có biến động mới (${st.label}) — xem đề xuất điều chỉnh hành trình!`,
      });
    });
  }, [activePlan?.itineraryId]);

  const handleCheckInStop = (item: ItineraryTimelineItem) => {
    if (!item.siteId) return;
    const site = siteById.get(item.siteId);
    if (!site) return;
    if (verifiedVisitedSet.has(site.id)) {
      setToastMsg('Điểm này đã có ảnh minh chứng check-in rồi!');
      return;
    }
    if (onCheckInStop) {
      onCheckInStop(site);
    } else {
      onSelectSite(site);
    }
  };

  const handleMoveTimelineItem = (fromIndex: number, direction: -1 | 1) => {
    if (!activePlan || !currentDay) return;
    const toIndex = fromIndex + direction;
    if (toIndex < 0 || toIndex >= currentDay.timeline.length) return;
    const itemA = currentDay.timeline[fromIndex];
    const itemB = currentDay.timeline[toIndex];
    if (
      (itemA?.siteId && verifiedVisitedSet.has(itemA.siteId)) ||
      (itemB?.siteId && verifiedVisitedSet.has(itemB.siteId))
    ) {
      setToastMsg('Không thể đảo vị trí điểm đã check-in ảnh minh chứng.');
      return;
    }
    const reorderedDay = reorderDayTimeline(
      currentDay,
      fromIndex,
      toIndex,
      activePlan.transportMode,
      { lockedCompletedSiteIds: verifiedVisitedSet }
    );
    const hoursMap: Record<string, string> = {};
    allSites.forEach((s) => {
      if (s.translations?.vi?.openingHours) {
        hoursMap[s.id] = s.translations.vi.openingHours;
      }
    });
    const conflicts = validateTimelineOpeningWindows(reorderedDay, hoursMap);
    if (conflicts.length > 0) {
      setToastMsg(`Không thể đảo thứ tự: ${conflicts[0].warning}`);
      return;
    }
    const nextDays = (activePlan.days || []).map((d) =>
      d.dayIndex === currentDay.dayIndex ? reorderedDay : d
    );
    const nextTotalKm = Number(
      nextDays.reduce((acc, d) => acc + (d.totalDistanceKm || 0), 0).toFixed(2)
    );
    const updatedPlan: MultiDayItineraryResponse = {
      ...activePlan,
      days: nextDays,
      summary: {
        ...activePlan.summary,
        totalDistanceKm: nextTotalKm,
      },
    };
    setActivePlan(updatedPlan);
    void persistProgressIfSaved({ plan: updatedPlan });
    setToastMsg('Đã đổi thứ tự điểm đến & tự cập nhật lại khung giờ di chuyển.');
  };

  const handleToggleLocked = (siteId: string) => {
    const next = lockedSiteIds.includes(siteId)
      ? lockedSiteIds.filter((id) => id !== siteId)
      : [...lockedSiteIds, siteId];
    setLockedSiteIds(next);
    void persistProgressIfSaved({ lockedSiteIds: next });
  };

  const handleDropAndSwap = (siteId: string, siteTitle?: string) => {
    if (demo.review) {
      void demo.swapStop(siteId, null, siteTitle, undefined);
      setSwapPickerTarget(null);
      setSwapPickerQuery('');
      return;
    }
    const nextDropped = Array.from(new Set([...droppedSiteIds, siteId]));
    const nextLocked = lockedSiteIds.filter((id) => id !== siteId);
    setDroppedSiteIds(nextDropped);
    setLockedSiteIds(nextLocked);
    void persistProgressIfSaved({
      droppedSiteIds: nextDropped,
      lockedSiteIds: nextLocked,
    });
    setSwapPickerTarget(null);
    setSwapPickerQuery('');
    void triggerReplan({
      nextDropped,
      nextLocked,
      autoApply: true,
      notifyToast: `Đã bỏ "${siteTitle || 'điểm cũ'}" và để AI chọn điểm thay thế tối ưu.`,
    });
  };

  const handleReplaceWithSite = (
    oldItem: ItineraryTimelineItem | null,
    newSite: HeritageSite
  ) => {
    const oldSiteId = oldItem?.siteId || null;
    const newName = newSite.translations?.vi?.name || newSite.id;
    if (demo.review) {
      void demo.swapStop(
        oldSiteId,
        newSite.id,
        oldItem?.title || undefined,
        newName
      );
      setSwapPickerTarget(null);
      setSwapPickerQuery('');
      return;
    }
    const nextDropped = oldSiteId
      ? Array.from(
          new Set(
            droppedSiteIds
              .filter((id) => id !== newSite.id)
              .concat(oldSiteId)
          )
        )
      : droppedSiteIds.filter((id) => id !== newSite.id);
    const nextLocked = Array.from(
      new Set(
        lockedSiteIds
          .filter((id) => id !== oldSiteId)
          .concat(newSite.id)
      )
    );
    setDroppedSiteIds(nextDropped);
    setLockedSiteIds(nextLocked);
    void persistProgressIfSaved({
      droppedSiteIds: nextDropped,
      lockedSiteIds: nextLocked,
    });
    setSwapPickerTarget(null);
    setSwapPickerQuery('');
    void triggerReplan({
      nextDropped,
      nextLocked,
      forceAddSiteIds: [newSite.id],
      autoApply: true,
      notifyToast: oldSiteId
        ? `Đã đổi sang "${newName}" & tự cập nhật lại giờ các điểm còn lại.`
        : `Đã chèn thêm "${newName}" & tự cập nhật lại khung giờ.`,
    });
  };

  const swapCandidateSites = useMemo(() => {
    if (!swapPickerTarget || !displayPlan) return [];
    const inPlanIds = new Set<string>(completedSiteIds);
    (displayPlan.days || []).forEach((d) => {
      (d.timeline || []).forEach((it) => {
        if (it.itemType === 'site' && it.siteId) inPlanIds.add(it.siteId);
      });
    });
    if (demo.review) {
      demo.review.completed.forEach((id) => inPlanIds.add(id));
    }
    const q = normalizeVietnamese(swapPickerQuery.trim());
    const refLat =
      swapPickerTarget.mode === 'replace'
        ? swapPickerTarget.item.lat
        : userLocation[0];
    const refLng =
      swapPickerTarget.mode === 'replace'
        ? swapPickerTarget.item.lng
        : userLocation[1];
    const activeZone = displayPlan.zonePath || 'hcm';

    return allSites
      .filter((s) => !inPlanIds.has(s.id))
      .map((s) => {
        const meta =
          s.tourMeta ||
          inferSiteTourMeta({
            siteId: s.id,
            nameVi: s.translations.vi.name,
            category: s.category,
            city: s.city,
            district: s.district,
            lat: s.lat,
            lng: s.lng,
            openingHours: s.translations.vi.openingHours,
            ticketPrice: s.ticketPrice,
          });
        const distM = Math.round(
          calculateDistanceMeters(refLat, refLng, s.lat, s.lng)
        );
        const sameZone = zonePathMatches(meta.zonePath, activeZone);
        return { site: s, meta, distM, sameZone };
      })
      .filter(({ site, meta }) => {
        if (!q) return true;
        const hay = normalizeVietnamese(
          `${site.translations.vi.name} ${site.translations.en?.name || ''} ${site.district || ''} ${meta.zoneLabelVi || ''}`
        );
        return hay.includes(q);
      })
      .sort((a, b) => {
        if (a.sameZone !== b.sameZone) return a.sameZone ? -1 : 1;
        if (a.distM !== b.distM && Math.abs(a.distM - b.distM) > 1500) {
          return a.distM - b.distM;
        }
        return (b.site.rating || 0) - (a.site.rating || 0);
      })
      .slice(0, 35);
  }, [
    swapPickerTarget,
    displayPlan,
    completedSiteIds,
    demo.review,
    swapPickerQuery,
    allSites,
    userLocation,
  ]);

  const handleNavigateStop = (item: ItineraryTimelineItem) => {
    if (!item.siteId) return;
    const site = siteById.get(item.siteId);
    if (!site) return;
    const tm: TravelMode =
      activePlan?.transportMode === 'walking'
        ? 'walking'
        : activePlan?.transportMode === 'car'
          ? 'car'
          : 'motorbike';
    onStartNavigateStop(site, tm);
  };

  const resolveItemThumb = (item: ItineraryTimelineItem): string => {
    if (item.imageUrl) return item.imageUrl;
    if (item.siteId) return siteById.get(item.siteId)?.coverImage || '';
    return '';
  };

  const currentDay = useMemo(() => {
    const days = Array.isArray(displayPlan?.days) ? displayPlan.days : [];
    return days.find((d) => d.dayIndex === activeDayIndex) || days[0] || null;
  }, [displayPlan, activeDayIndex]);

  const filteredSavedList = useMemo(() => {
    if (savedFilter === 'completed') {
      return savedList.filter((r) => r.status === 'completed');
    }
    if (savedFilter === 'in_progress') {
      return savedList.filter((r) => r.status !== 'completed');
    }
    return savedList;
  }, [savedList, savedFilter]);

  const completedCount = useMemo(
    () => savedList.filter((r) => r.status === 'completed').length,
    [savedList]
  );

  // =========================================================================
  // VIEW B: ACTIVE PLAN DETAIL (Saved / AI Suggestion / Newly Generated)
  // =========================================================================
  if (activePlan && displayPlan) {
    const isCompletedTrip = activeStatus === 'completed';
    const simulating = !!demo.review;
    const planDays = Array.isArray(displayPlan.days) ? displayPlan.days : [];
    const planWarnings = Array.isArray(displayPlan.warnings)
      ? displayPlan.warnings
      : [];
    const planSiteIds = Array.from(
      new Set(
        planDays
          .flatMap((d) => d.timeline || [])
          .filter((it) => it.itemType === 'site' && it.siteId)
          .map((it) => it.siteId!)
      )
    );
    const verifiedStopsCount = isCompletedTrip
      ? planSiteIds.length
      : planSiteIds.filter((id) => verifiedVisitedSet.has(id)).length;
    const missingPhotoCount = Math.max(0, planSiteIds.length - verifiedStopsCount);
    const totalStopsAll = planSiteIds.length || displayPlan.summary?.totalSites || 0;
    return (
      <View style={styles.root}>
        <View style={styles.detailTopBar}>
          <TouchableOpacity
            onPress={() => {
              setActivePlan(null);
              setReplanProposal(null);
            }}
            style={styles.backBtn}
          >
            <ArrowLeft size={16} color={COLORS.ink} />
            <Text style={styles.backBtnText}>Lịch trình</Text>
          </TouchableOpacity>

          <View style={styles.detailTopRight}>
            {simulating ? <Text style={styles.replanBarTitle}>Đang mô phỏng</Text> : isCompletedTrip ? (
              <View style={styles.completedTopBadge}>
                <Award size={14} color={COLORS.visited} />
                <Text style={styles.completedTopBadgeText}>Hoàn thành</Text>
              </View>
            ) : (
              <TouchableOpacity
                activeOpacity={0.85}
                disabled={isSaving}
                onPress={() => void handleSaveActivePlan()}
                style={[
                  styles.saveHeaderBtn,
                  activeRecordId ? styles.saveHeaderBtnSaved : null,
                ]}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={COLORS.white} />
                ) : activeRecordId ? (
                  <BookmarkCheck size={14} color={COLORS.white} />
                ) : (
                  <Bookmark size={14} color={COLORS.white} />
                )}
                <Text style={styles.saveHeaderBtnText}>
                  {activeRecordId ? 'Lưu cập nhật' : 'Lưu lịch trình'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {toastMsg && (
          <View style={styles.toastBanner}>
            <Check size={13} color={COLORS.visited} />
            <Text style={styles.toastText}>{toastMsg}</Text>
          </View>
        )}

        <ScrollView
          contentContainerStyle={styles.scrollBody}
          showsVerticalScrollIndicator={false}
        >
          {/* Auto-Suggested Next Trip Banner (shown right after Saving or Completing!) */}
          {nextTripSuggestion && (
            <View style={styles.nextSuggestCard}>
              <View style={styles.nextSuggestHeader}>
                <Sparkles size={14} color={COLORS.accentDeep} />
                <Text style={styles.nextSuggestHeaderText}>
                  {isCompletedTrip
                    ? 'Chúc mừng hoàn thành! Đề xuất hành trình tiếp theo cho bạn'
                    : 'Đề xuất thêm hành trình mới dành cho bạn'}
                </Text>
                <TouchableOpacity onPress={() => setNextTripSuggestion(null)}>
                  <X size={15} color={COLORS.inkMuted} />
                </TouchableOpacity>
              </View>
              <View style={styles.nextSuggestBody}>
                {Boolean(nextTripSuggestion.coverImage) && (
                  <Image
                    source={{ uri: nextTripSuggestion.coverImage }}
                    style={styles.nextSuggestThumb}
                    resizeMode="cover"
                  />
                )}
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={styles.nextSuggestTitle} numberOfLines={2}>
                    {nextTripSuggestion.title}
                  </Text>
                  <Text style={styles.nextSuggestSub} numberOfLines={2}>
                    {nextTripSuggestion.numDays} ngày ·{' '}
                    {nextTripSuggestion.zoneLabel}
                  </Text>
                  <View style={styles.nextSuggestBtns}>
                    <TouchableOpacity
                      onPress={() =>
                        void handleLaunchSuggestion(nextTripSuggestion, false)
                      }
                      style={styles.nextSuggestBtnOutline}
                    >
                      <Text style={styles.nextSuggestBtnOutlineText}>
                        Xem thử
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() =>
                        void handleLaunchSuggestion(nextTripSuggestion, true)
                      }
                      style={styles.nextSuggestBtnPrimary}
                    >
                      <Text style={styles.nextSuggestBtnPrimaryText}>
                        Lưu chuyến này
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </View>
          )}

          <View style={styles.titleEditCard}>
            <View style={styles.titleEditHeader}>
              <Text style={styles.tinyLabel}>Tên lịch trình</Text>
              <View
                style={[
                  styles.statusChip,
                  isCompletedTrip
                    ? styles.statusChipCompleted
                    : activeRecordId
                      ? styles.statusChipActive
                      : styles.statusChipDraft,
                ]}
              >
                <Text
                  style={[
                    styles.statusChipText,
                    isCompletedTrip
                      ? styles.statusChipTextCompleted
                      : activeRecordId
                        ? styles.statusChipTextActive
                        : styles.statusChipTextDraft,
                  ]}
                >
                  {isCompletedTrip
                    ? 'Đã hoàn thành ✓'
                    : activeRecordId
                      ? `Check-in ảnh (${verifiedStopsCount}/${totalStopsAll})`
                      : 'Chưa lưu'}
                </Text>
              </View>
            </View>
            <TextInput
              value={activeTitle}
              onChangeText={setActiveTitle}
              placeholder="Đặt tên cho chuyến đi…"
              placeholderTextColor={COLORS.inkMuted}
              style={styles.titleInput}
            />
          </View>

          <View style={styles.summaryStrip}>
            <View style={styles.metricBox}>
              <Text style={styles.metricVal}>
                {displayPlan.summary?.totalSites ?? 0}
              </Text>
              <Text style={styles.metricLbl}>Di tích</Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.metricVal}>
                {displayPlan.summary?.totalMeals ?? 0}
              </Text>
              <Text style={styles.metricLbl}>Bữa ăn</Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.metricVal}>
                {displayPlan.summary?.totalDistanceKm ?? 0}km
              </Text>
              <Text style={styles.metricLbl}>Quãng đường</Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.metricVal}>
                {formatVnd(displayPlan.summary?.estimatedTotalVnd ?? 0)}
              </Text>
              <Text style={styles.metricLbl}>Ước tính</Text>
            </View>
          </View>

          {planWarnings.length > 0 && (
            <View style={styles.warningBox}>
              <AlertTriangle size={14} color="#B45309" />
              <View style={{ flex: 1, gap: 3 }}>
                {planWarnings.map((w, i) => (
                  <Text key={i} style={styles.warningText}>
                    {w}
                  </Text>
                ))}
              </View>
            </View>
          )}

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dayTabsRow}
          >
            {planDays.map((d) => {
              const active = d.dayIndex === activeDayIndex;
              const dateTag = formatTripDateLabel(
                addDaysIso(startDateIso, d.dayIndex - 1)
              );
              const dayTimeline = Array.isArray(d.timeline) ? d.timeline : [];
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
                    Ngày {d.dayIndex} · {dateTag}
                  </Text>
                  <Text
                    style={[
                      styles.dayTabSub,
                      active && styles.dayTabSubActive,
                    ]}
                  >
                    {dayTimeline.filter((t) => t.itemType === 'site').length}{' '}
                    điểm
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {demo.error ? (
            <TouchableOpacity style={styles.replanBar} onPress={demo.retry}>
              <Text style={styles.replanBarTitle}>{demo.error} Đồng bộ lại</Text>
            </TouchableOpacity>
          ) : demo.loading ? (
            <ActivityIndicator color={COLORS.accentDeep} />
          ) : demo.review ? (
            <DemoReviewCard key={demo.review.version} review={demo.review}
              apply={strategy => void demo.submit(strategy)} />
          ) : null}
          {finishing && (
            <WheelTimePickerModal visible title={'Giờ rời điểm · Dự kiến ' + finishing.departureTime}
              valueHhmm={finishing.departureTime}
              arrivalTime={finishing.arrivalTime}
              onClose={() => setFinishing(null)}
              onConfirm={time => {
                if (finishing.siteId) void demo.submit(null, finishing.siteId, time);
                setFinishing(null);
              }} />
          )}

          <Modal
            visible={Boolean(swapPickerTarget)}
            transparent
            animationType="slide"
            onRequestClose={() => setSwapPickerTarget(null)}
          >
            <View style={styles.swapModalBackdrop}>
              <View style={styles.swapModalSheet}>
                <View style={styles.swapModalHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.swapModalTitle}>
                      {swapPickerTarget?.mode === 'replace'
                        ? `Đổi điểm: ${swapPickerTarget.item.title}`
                        : 'Chèn thêm điểm đến giữa hành trình'}
                    </Text>
                    <Text style={styles.swapModalSub}>
                      Thuật toán giữ nguyên các điểm đã đi và tự tính lại khung giờ mở cửa &amp; đường đi.
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setSwapPickerTarget(null)}
                    style={styles.swapModalCloseBtn}
                  >
                    <X size={18} color={COLORS.inkSecondary} />
                  </TouchableOpacity>
                </View>

                {swapPickerTarget?.mode === 'replace' &&
                  swapPickerTarget.item.siteId && (
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() =>
                        handleDropAndSwap(
                          swapPickerTarget.item.siteId!,
                          swapPickerTarget.item.title
                        )
                      }
                      style={styles.swapAutoAiBtn}
                    >
                      <Sparkles size={15} color={COLORS.white} />
                      <Text style={styles.swapAutoAiBtnText}>
                        Để AI tự chọn điểm thay thế tối ưu nhất
                      </Text>
                    </TouchableOpacity>
                  )}

                <View style={styles.swapSearchRow}>
                  <Search size={14} color={COLORS.inkMuted} />
                  <TextInput
                    value={swapPickerQuery}
                    onChangeText={setSwapPickerQuery}
                    placeholder="Tìm tên di tích hoặc quận muốn đổi sang..."
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.swapSearchInput}
                  />
                  {swapPickerQuery.length > 0 && (
                    <TouchableOpacity onPress={() => setSwapPickerQuery('')}>
                      <X size={14} color={COLORS.inkMuted} />
                    </TouchableOpacity>
                  )}
                </View>

                <ScrollView
                  style={styles.swapCandidateList}
                  showsVerticalScrollIndicator={false}
                >
                  {swapCandidateSites.length === 0 ? (
                    <Text style={styles.swapEmptyText}>
                      Không tìm thấy điểm phù hợp ngoài các điểm đã có trong lịch.
                    </Text>
                  ) : (
                    swapCandidateSites.map(({ site, meta, distM, sameZone }) => {
                      const spaceLabel =
                        meta.spaceType === 'indoor'
                          ? 'Trong nhà'
                          : meta.spaceType === 'semi_indoor'
                            ? 'Bán trong nhà'
                            : 'Ngoài trời';
                      return (
                        <TouchableOpacity
                          key={site.id}
                          activeOpacity={0.82}
                          onPress={() =>
                            handleReplaceWithSite(
                              swapPickerTarget?.mode === 'replace'
                                ? swapPickerTarget.item
                                : null,
                              site
                            )
                          }
                          style={styles.swapCandidateRow}
                        >
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text
                              style={styles.swapCandidateTitle}
                              numberOfLines={1}
                            >
                              {site.translations?.vi?.name || site.id}
                            </Text>
                            <Text
                              style={styles.swapCandidateMeta}
                              numberOfLines={1}
                            >
                              {spaceLabel} · {site.rating.toFixed(1)}★ ·{' '}
                              {distM >= 1000
                                ? `${(distM / 1000).toFixed(1)} km`
                                : `${distM} m`}
                              {sameZone ? '' : ` · ${meta.zoneLabelVi}`}
                            </Text>
                          </View>
                          <View style={styles.swapPickBadge}>
                            <Text style={styles.swapPickBadgeText}>Chọn</Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            </View>
          </Modal>
          {!simulating && !isCompletedTrip && (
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
                  onPress={() => void triggerReplan({ liveToday: 'rain' })}
                  style={styles.replanActionChip}
                >
                  <CloudRain size={12} color="#0284C7" />
                  <Text style={styles.replanActionText}>Bất ngờ mưa</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => void triggerReplan({ liveToday: 'clear' })}
                  style={styles.replanActionChip}
                >
                  <Sun size={12} color="#D97706" />
                  <Text style={styles.replanActionText}>Trời hửng nắng</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => void triggerReplan({ liveToday: 'storm' })}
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
                  <Text style={styles.replanActionText}>Kẹt xe + Ngập lụt</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          )}

          {!simulating && replanProposal && (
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
                  Đề xuất điều chỉnh ({replanProposal.triggers.length} biến
                  động)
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
                {replanProposal.diffSummary.addedSiteIds.length} · Trong nhà:{' '}
                {Math.round(replanProposal.diffSummary.indoorRatioBefore * 100)}
                % →{' '}
                {Math.round(replanProposal.diffSummary.indoorRatioAfter * 100)}%
              </Text>
              <View style={styles.proposalActions}>
                <TouchableOpacity
                  onPress={() =>
                    applyReplanPlan(replanProposal.recommendedPlan)
                  }
                  style={styles.proposalApplyBtn}
                >
                  <Check size={13} color={COLORS.white} />
                  <Text style={styles.proposalApplyText}>Áp dụng lịch mới</Text>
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

          {currentDay && (
            <View style={{ gap: 10 }}>
              <View style={styles.dayThemeHeaderRow}>
                <Text style={styles.dayThemeTitle}>{currentDay.themeTitle}</Text>
                {!simulating && !isCompletedTrip && (currentDay.timeline?.length || 0) > 1 && (
                  <Text style={styles.reorderHintText}>↑↓ Đảo thứ tự</Text>
                )}
              </View>
              {(currentDay.timeline || []).map((item, itemIdx, dayArr) => {
                const isMeal = item.itemType === 'meal';
                const isDone = Boolean(
                  item.siteId &&
                    (simulating ? demo.review?.completed.includes(item.siteId) : isCompletedTrip || verifiedVisitedSet.has(item.siteId))
                );
                const isLocked = Boolean(
                  item.siteId && lockedSiteIds.includes(item.siteId)
                );
                const thumb = resolveItemThumb(item);
                const canMoveUp = !isCompletedTrip && itemIdx > 0;
                const canMoveDown =
                  !isCompletedTrip && itemIdx < dayArr.length - 1;
                return (
                  <View
                    key={`${currentDay.dayIndex}-${item.order}-${item.siteId || item.restaurantId}`}
                    style={[
                      styles.timelineCard,
                      isMeal && styles.timelineCardMeal,
                      isDone && styles.timelineCardDone,
                    ]}
                  >
                    <View style={styles.timelineMainRow}>
                      {Boolean(thumb) && (
                        <Image
                          source={{ uri: thumb }}
                          style={styles.timelineThumb}
                          resizeMode="cover"
                        />
                      )}
                      <View style={{ flex: 1, gap: 4 }}>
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
                          <View style={styles.timelineTopRight}>
                            <Text style={styles.costPill} numberOfLines={1}>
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
                            {!simulating && !isCompletedTrip && dayArr.length > 1 && (
                              <View style={styles.reorderControls}>
                                <TouchableOpacity
                                  activeOpacity={0.75}
                                  disabled={!canMoveUp}
                                  onPress={() =>
                                    handleMoveTimelineItem(itemIdx, -1)
                                  }
                                  style={[
                                    styles.reorderBtn,
                                    !canMoveUp && styles.reorderBtnDisabled,
                                  ]}
                                  accessibilityLabel="Đưa điểm này lên trước"
                                >
                                  <ArrowUp
                                    size={12}
                                    color={
                                      canMoveUp ? COLORS.ink : COLORS.inkMuted
                                    }
                                  />
                                </TouchableOpacity>
                                <TouchableOpacity
                                  activeOpacity={0.75}
                                  disabled={!canMoveDown}
                                  onPress={() =>
                                    handleMoveTimelineItem(itemIdx, 1)
                                  }
                                  style={[
                                    styles.reorderBtn,
                                    !canMoveDown && styles.reorderBtnDisabled,
                                  ]}
                                  accessibilityLabel="Đưa điểm này xuống sau"
                                >
                                  <ArrowDown
                                    size={12}
                                    color={
                                      canMoveDown ? COLORS.ink : COLORS.inkMuted
                                    }
                                  />
                                </TouchableOpacity>
                              </View>
                            )}
                          </View>
                        </View>

                        <TouchableOpacity
                          activeOpacity={isMeal ? 1 : 0.8}
                          onPress={() => {
                            if (!item.siteId) return;
                            const found = siteById.get(item.siteId);
                            if (found) onSelectSite(found);
                          }}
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
                            Di chuyển từ điểm trước: ~
                            {item.travelFromPrevMinutes} phút (
                            {Math.round(item.travelFromPrevMeters)}m)
                          </Text>
                        )}
                      </View>
                    </View>

                    {(item.reasons || []).map((r, ri) => (
                      <Text key={ri} style={styles.reasonLine}>
                        · {r}
                      </Text>
                    ))}

                    {(simulating || (__DEV__ && !isCompletedTrip && !isDone)) && !isMeal && item.siteId && (
                      <View style={styles.itemActionsRow}>
                        {isDone ? <Text style={styles.replanBarTitle}>Đã đi · Rời lúc {item.departureTime}</Text> : (
                          <>
                            <TouchableOpacity style={styles.itemActionBtn} disabled={demo.loading || !!demo.error}
                              onPress={() => setFinishing(item)}>
                              <Clock size={14} color={COLORS.accentDeep} />
                              <Text style={styles.itemActionText}>Mô phỏng · Chọn giờ hoàn thành</Text>
                            </TouchableOpacity>
                            {simulating && (
                              <TouchableOpacity
                                style={styles.itemActionBtn}
                                disabled={demo.loading || !!demo.error}
                                onPress={() => {
                                  setSwapPickerQuery('');
                                  setSwapPickerTarget({ mode: 'replace', item });
                                }}
                              >
                                <RefreshCw size={12} color={COLORS.accentDeep} />
                                <Text style={styles.itemActionText}>Đổi điểm</Text>
                              </TouchableOpacity>
                            )}
                          </>
                        )}
                      </View>
                    )}
                    {!simulating && !isMeal && item.siteId && (
                      <View style={styles.itemActionsRow}>
                        <TouchableOpacity
                          onPress={() => handleCheckInStop(item)}
                          style={[
                            styles.itemActionBtn,
                            isDone && styles.itemActionBtnDone,
                          ]}
                        >
                          {isDone ? (
                            <CheckCircle2 size={12} color={COLORS.white} />
                          ) : (
                            <Camera size={12} color={COLORS.visited} />
                          )}
                          <Text
                            style={[
                              styles.itemActionText,
                              isDone && styles.itemActionTextActive,
                            ]}
                          >
                            {isDone ? 'Đã check-in ảnh ✓' : 'Chụp ảnh check-in'}
                          </Text>
                        </TouchableOpacity>
                        {!isCompletedTrip && (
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
                        )}
                        {!isDone && !isCompletedTrip && (
                          <TouchableOpacity
                            onPress={() => {
                              setSwapPickerQuery('');
                              setSwapPickerTarget({ mode: 'replace', item });
                            }}
                            style={styles.itemActionBtn}
                          >
                            <RefreshCw size={12} color={COLORS.accentDeep} />
                            <Text style={styles.itemActionText}>Đổi điểm</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          onPress={() => handleNavigateStop(item)}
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

              {!isCompletedTrip && (
                <TouchableOpacity
                  activeOpacity={0.85}
                  disabled={isReplanning || (simulating && (demo.loading || !!demo.error))}
                  onPress={() => {
                    setSwapPickerQuery('');
                    setSwapPickerTarget({ mode: 'insert' });
                  }}
                  style={styles.midTripInsertBtn}
                >
                  <Plus size={15} color={COLORS.accentDeep} />
                  <Text style={styles.midTripInsertBtnText}>
                    Chèn thêm 1 điểm đến giữa hành trình
                  </Text>
                </TouchableOpacity>
              )}

              {/* Explicit Complete Journey CTA (Locked until 100% stops have photo proof) */}
              {!simulating && !isCompletedTrip && (
                <TouchableOpacity
                  activeOpacity={0.86}
                  onPress={() => void handleMarkJourneyCompleted()}
                  style={[
                    styles.completeTripBtn,
                    missingPhotoCount > 0 && styles.completeTripBtnLocked,
                  ]}
                >
                  {missingPhotoCount > 0 ? (
                    <Camera size={16} color="#92400E" />
                  ) : (
                    <Award size={16} color={COLORS.white} />
                  )}
                  <Text
                    style={[
                      styles.completeTripBtnText,
                      missingPhotoCount > 0 && styles.completeTripBtnTextLocked,
                    ]}
                  >
                    {missingPhotoCount > 0
                      ? `Cần chụp ảnh check-in đủ ${verifiedStopsCount}/${planSiteIds.length} điểm để hoàn thành`
                      : 'Hoàn thành hành trình này & Nhận đề xuất mới'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </ScrollView>
      </View>
    );
  }

  // =========================================================================
  // VIEW A: 3-SECTION ITINERARY HUB (Đã lưu · Đề xuất AI · Tạo mới AI)
  // =========================================================================
  return (
    <View style={styles.root}>
      <View style={styles.hubHeader}>
        <View style={styles.hubTitleRow}>
          <Compass size={18} color={COLORS.accent} />
          <View style={{ flex: 1 }}>
            <Text style={styles.hubTitle}>Lập lịch trình</Text>
            <Text style={styles.hubSubtitle}>
              Tự chọn theo ý muốn hoặc đề xuất tối ưu 1–7 ngày · Lưu tiến độ &amp; né mưa/ngập
            </Text>
          </View>
        </View>

        <View style={styles.segmentedBar}>
          <TouchableOpacity
            onPress={() => setSubTab('create')}
            style={[
              styles.segmentBtn,
              subTab === 'create' && styles.segmentBtnActive,
            ]}
          >
            <Text
              style={[
                styles.segmentText,
                subTab === 'create' && styles.segmentTextActive,
              ]}
            >
              Tạo theo ý muốn
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setSubTab('suggestions')}
            style={[
              styles.segmentBtn,
              subTab === 'suggestions' && styles.segmentBtnActive,
            ]}
          >
            <Text
              style={[
                styles.segmentText,
                subTab === 'suggestions' && styles.segmentTextActive,
              ]}
            >
              Đề xuất ({dynamicSuggestions.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setSubTab('saved')}
            style={[
              styles.segmentBtn,
              subTab === 'saved' && styles.segmentBtnActive,
            ]}
          >
            <Text
              style={[
                styles.segmentText,
                subTab === 'saved' && styles.segmentTextActive,
              ]}
            >
              Đã lưu ({savedList.length})
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {toastMsg && (
        <View style={styles.toastBanner}>
          <Check size={13} color={COLORS.visited} />
          <Text style={styles.toastText}>{toastMsg}</Text>
        </View>
      )}

      <ScrollView
        contentContainerStyle={styles.scrollBody}
        showsVerticalScrollIndicator={false}
      >
        {/* SUB-TAB 1: SAVED ITINERARIES (with Đang đi / Hoàn thành status filters & cover photos!) */}
        {subTab === 'saved' && (
          <>
            {savedList.length > 0 && (
              <View style={styles.filterRow}>
                {(
                  [
                    { id: 'all', label: `Tất cả (${savedList.length})` },
                    {
                      id: 'in_progress',
                      label: `Đang đi (${savedList.length - completedCount})`,
                    },
                    { id: 'completed', label: `Hoàn thành (${completedCount})` },
                  ] as Array<{ id: SavedFilter; label: string }>
                ).map((f) => {
                  const active = savedFilter === f.id;
                  return (
                    <TouchableOpacity
                      key={f.id}
                      onPress={() => setSavedFilter(f.id)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          active && styles.chipTextActive,
                        ]}
                      >
                        {f.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {loadingSaved ? (
              <ActivityIndicator
                size="small"
                color={COLORS.accent}
                style={{ marginTop: 24 }}
              />
            ) : filteredSavedList.length === 0 ? (
              <View style={styles.emptyCard}>
                <Bookmark size={28} color={COLORS.accent} />
                <Text style={styles.emptyTitle}>
                  {savedList.length === 0
                    ? 'Chưa có lịch trình nào được lưu'
                    : 'Chưa có lịch trình ở trạng thái này'}
                </Text>
                <Text style={styles.emptyDesc}>
                  Chọn một hành trình trong mục Đề xuất AI hoặc tự tạo lộ trình
                  1–5 ngày; sau khi lưu hoặc hoàn thành, hệ thống sẽ tự đề xuất
                  thêm hành trình mới.
                </Text>
                <View style={styles.emptyActions}>
                  <TouchableOpacity
                    onPress={() => setSubTab('suggestions')}
                    style={styles.emptyPrimaryBtn}
                  >
                    <Text style={styles.emptyPrimaryBtnText}>
                      Xem Đề xuất AI
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setSubTab('create')}
                    style={styles.emptySecondaryBtn}
                  >
                    <Text style={styles.emptySecondaryBtnText}>
                      Tự tạo bằng AI
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              filteredSavedList.map((rec) => {
                const totalStops = rec.plan?.summary?.totalSites || 0;
                const doneCount = Array.isArray(rec.completedSiteIds)
                  ? rec.completedSiteIds.length
                  : 0;
                const pct =
                  rec.status === 'completed'
                    ? 100
                    : totalStops > 0
                      ? Math.min(100, Math.round((doneCount / totalStops) * 100))
                      : 0;
                const cover =
                  rec.coverImage || resolvePlanCoverImage(rec.plan, allSites);
                const isDone = rec.status === 'completed';

                return (
                  <View
                    key={rec.id}
                    style={[
                      styles.savedCard,
                      rec.isActive && !isDone && styles.savedCardActive,
                      isDone && styles.savedCardCompleted,
                    ]}
                  >
                    <TouchableOpacity
                      activeOpacity={0.78}
                      onPress={() => openSavedRecord(rec)}
                      style={styles.savedCardTop}
                    >
                      {Boolean(cover) && (
                        <Image
                          source={{ uri: cover }}
                          style={styles.savedThumb}
                          resizeMode="cover"
                        />
                      )}
                      <View style={{ flex: 1, gap: 3 }}>
                        <View style={styles.savedTitleRow}>
                          <Text style={styles.savedTitle} numberOfLines={2}>
                            {rec.title}
                          </Text>
                          {isDone ? (
                            <View style={styles.completedPill}>
                              <Award size={11} color={COLORS.visited} />
                              <Text style={styles.completedPillText}>
                                Hoàn thành
                              </Text>
                            </View>
                          ) : rec.isActive ? (
                            <View style={styles.activePill}>
                              <Text style={styles.activePillText}>Đang đi</Text>
                            </View>
                          ) : (
                            <View style={styles.plannedPill}>
                              <Text style={styles.plannedPillText}>Đã lưu</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.savedMeta}>
                          {rec.numDays} ngày · {totalStops} di tích ·{' '}
                          {rec.plan?.summary?.totalMeals || 0} bữa ăn ·{' '}
                          {formatVnd(rec.plan?.summary?.estimatedTotalVnd || 0)}
                        </Text>
                        <View style={styles.progressTrack}>
                          <View
                            style={[
                              styles.progressFill,
                              isDone && { backgroundColor: COLORS.visited },
                              { width: `${pct}%` },
                            ]}
                          />
                        </View>
                        <Text style={styles.progressText}>
                          {isDone
                            ? `Đã hoàn thành toàn bộ ${totalStops} điểm`
                            : `Tiến độ: ${doneCount}/${totalStops} điểm (${pct}%)`}
                        </Text>
                      </View>
                    </TouchableOpacity>

                    <View style={styles.savedActionsRow}>
                      <TouchableOpacity
                        onPress={() => openSavedRecord(rec)}
                        style={[
                          styles.savedOpenBtn,
                          isDone && { backgroundColor: COLORS.visited },
                        ]}
                      >
                        <Navigation size={13} color={COLORS.white} />
                        <Text style={styles.savedOpenBtnText}>
                          {isDone ? 'Xem lại hành trình' : 'Mở & Tiếp tục'}
                        </Text>
                      </TouchableOpacity>
                      {!rec.isActive && !isDone && (
                        <TouchableOpacity
                          onPress={() => void handleSetActiveSaved(rec.id)}
                          style={styles.savedSubBtn}
                        >
                          <Text style={styles.savedSubBtnText}>Đặt đang đi</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        onPress={() => void handleDeleteSaved(rec.id)}
                        style={styles.savedDelBtn}
                        accessibilityLabel="Xóa lịch trình này"
                      >
                        <Trash2 size={14} color="#B91C1C" />
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </>
        )}

        {/* SUB-TAB 2: DYNAMIC AI SUGGESTIONS (Real Verified 3-Photo Mosaic + Auto-Replace on Save!) */}
        {subTab === 'suggestions' && (
          <>
            <View style={styles.suggestToolbar}>
              <View style={{ flex: 1 }}>
                <Text style={styles.suggestToolbarTitle}>
                  Đề xuất dành riêng cho bạn
                </Text>
                <Text style={styles.suggestToolbarSub}>
                  Tự làm mới và bổ sung hành trình khác ngay khi bạn lưu hoặc
                  hoàn thành.
                </Text>
              </View>
              <TouchableOpacity
                activeOpacity={0.82}
                onPress={() => {
                  setSuggestionSeed((s) => s + 1);
                  setToastMsg('Đã làm mới danh sách đề xuất AI!');
                }}
                style={styles.shuffleBtn}
              >
                <RefreshCw size={13} color={COLORS.accentDeep} />
                <Text style={styles.shuffleBtnText}>Đổi đề xuất</Text>
              </TouchableOpacity>
            </View>

            {dynamicSuggestions.map((sug) => {
              const busy = busySuggestionId === sug.id;
              const imgs = sug.previewImages || [];
              const mainImg = sug.coverImage || imgs[0] || '';
              const side1 = imgs[1] || '';
              const side2 = imgs[2] || '';
              return (
                <View key={sug.id} style={styles.presetCard}>
                  {/* Verified 3-Photo Mosaic Header from 97 HERITAGE_SITES */}
                  <View style={styles.mosaicWrap}>
                    {Boolean(mainImg) && (
                      <Image
                        source={{ uri: mainImg }}
                        style={styles.mosaicMain}
                        resizeMode="cover"
                      />
                    )}
                    {(Boolean(side1) || Boolean(side2)) && (
                      <View style={styles.mosaicSideCol}>
                        {Boolean(side1) && (
                          <Image
                            source={{ uri: side1 }}
                            style={styles.mosaicSideImg}
                            resizeMode="cover"
                          />
                        )}
                        {Boolean(side2) && (
                          <Image
                            source={{ uri: side2 }}
                            style={styles.mosaicSideImg}
                            resizeMode="cover"
                          />
                        )}
                      </View>
                    )}
                    <View style={styles.mosaicBadgeOverlay}>
                      <Sparkles size={11} color={COLORS.white} />
                      <Text style={styles.mosaicBadgeText}>{sug.badge}</Text>
                    </View>
                  </View>

                  <View style={styles.presetBody}>
                    <View style={styles.presetBadgeRow}>
                      <Text style={styles.presetZoneText}>
                        {sug.numDays} ngày · {sug.zoneLabel}
                      </Text>
                    </View>
                    <Text style={styles.presetTitle}>{sug.title}</Text>
                    <Text style={styles.presetSub}>{sug.subtitle}</Text>
                    <View style={styles.presetHighlightRow}>
                      {sug.highlights.map((hl, i) => (
                        <View key={i} style={styles.highlightChip}>
                          <Text style={styles.highlightChipText}>{hl}</Text>
                        </View>
                      ))}
                    </View>
                    <View style={styles.presetActionsRow}>
                      <TouchableOpacity
                        disabled={busy}
                        onPress={() => void handleLaunchSuggestion(sug, false)}
                        style={styles.presetPreviewBtn}
                      >
                        {busy ? (
                          <ActivityIndicator
                            size="small"
                            color={COLORS.accent}
                          />
                        ) : (
                          <Calendar size={13} color={COLORS.accentDeep} />
                        )}
                        <Text style={styles.presetPreviewBtnText}>
                          Xem chi tiết
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        disabled={busy}
                        onPress={() => void handleLaunchSuggestion(sug, true)}
                        style={styles.presetSaveBtn}
                      >
                        <Bookmark size={13} color={COLORS.white} />
                        <Text style={styles.presetSaveBtnText}>
                          Chọn &amp; Lưu ngay
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              );
            })}
          </>
        )}

        {/* SUB-TAB 3: CALM APPLE-MINIMALIST BUILDER (Progressive Disclosure) */}
        {subTab === 'create' && (
          <View style={styles.builderStack}>
            {/* Quiet 2-Segment Mode Switcher */}
            <View style={styles.quietSegmentBar}>
              <TouchableOpacity
                activeOpacity={0.82}
                onPress={() => setBuilderMode('smart')}
                style={[
                  styles.quietSegmentBtn,
                  builderMode === 'smart' && styles.quietSegmentBtnActive,
                ]}
              >
                <Sparkles
                  size={13}
                  color={builderMode === 'smart' ? COLORS.accent : COLORS.inkMuted}
                />
                <Text
                  style={[
                    styles.quietSegmentText,
                    builderMode === 'smart' && styles.quietSegmentTextActive,
                  ]}
                >
                  Đề xuất tự động
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.82}
                onPress={() => setBuilderMode('manual')}
                style={[
                  styles.quietSegmentBtn,
                  builderMode === 'manual' && styles.quietSegmentBtnActive,
                ]}
              >
                <ListChecks
                  size={13}
                  color={builderMode === 'manual' ? COLORS.accent : COLORS.inkMuted}
                />
                <Text
                  style={[
                    styles.quietSegmentText,
                    builderMode === 'manual' && styles.quietSegmentTextActive,
                  ]}
                >
                  Tự chọn điểm
                  {pickedSiteIds.length > 0 ? ` (${pickedSiteIds.length})` : ''}
                </Text>
              </TouchableOpacity>
            </View>

            {/* CARD 1: WHEN & WHERE (Flat Apple Grouped Rows) */}
            <View style={styles.appleGroupCard}>
              {/* Row 1: Start Date (Calendar) + Inline Days Stepper (1–7) */}
              <View style={styles.appleRow}>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => setCalendarModalOpen(true)}
                  style={styles.appleRowMain}
                >
                  <View style={styles.appleRowIcon}>
                    <Calendar size={16} color={COLORS.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.appleRowLabel}>Ngày khởi hành</Text>
                    <Text style={styles.appleRowValue} numberOfLines={1}>
                      {formatTripDateLabel(startDateIso, true)}
                    </Text>
                  </View>
                </TouchableOpacity>
                <View style={styles.daysStepper}>
                  <TouchableOpacity
                    activeOpacity={0.75}
                    disabled={numDays <= 1}
                    onPress={() => setNumDays((d) => Math.max(1, d - 1))}
                    style={[
                      styles.daysStepBtn,
                      numDays <= 1 && styles.daysStepBtnDisabled,
                    ]}
                    accessibilityLabel="Giảm số ngày"
                  >
                    <Minus size={13} color={COLORS.ink} />
                  </TouchableOpacity>
                  <Text style={styles.daysStepText}>{numDays} ngày</Text>
                  <TouchableOpacity
                    activeOpacity={0.75}
                    disabled={numDays >= 7}
                    onPress={() => setNumDays((d) => Math.min(7, d + 1))}
                    style={[
                      styles.daysStepBtn,
                      numDays >= 7 && styles.daysStepBtnDisabled,
                    ]}
                    accessibilityLabel="Tăng số ngày"
                  >
                    <Plus size={13} color={COLORS.ink} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.appleDivider} />

              {/* Row 2: Freeform Wheel Time Range */}
              <View style={styles.appleRow}>
                <View style={styles.appleRowIcon}>
                  <Clock size={16} color={COLORS.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.appleRowLabel}>Khung giờ mỗi ngày</Text>
                  <Text style={styles.appleRowHint}>Chạm giờ để xoay chọn</Text>
                </View>
                <View style={styles.inlineTimePills}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setTimePickerTarget('start')}
                    style={styles.inlineTimeBtn}
                  >
                    <Text style={styles.inlineTimeText}>{dayStartTime}</Text>
                  </TouchableOpacity>
                  <Text style={styles.inlineTimeDash}>–</Text>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setTimePickerTarget('end')}
                    style={styles.inlineTimeBtn}
                  >
                    <Text style={styles.inlineTimeText}>{dayEndTime}</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {(todayTimeWarning.message || smartScheduleNote) && (
                <View style={styles.todayWarnBox}>
                  <AlertTriangle
                    size={14}
                    color={
                      todayTimeWarning.isTooLateForToday
                        ? '#B45309'
                        : COLORS.accentDeep
                    }
                  />
                  <View style={{ flex: 1, gap: 6 }}>
                    <Text style={styles.todayWarnText}>
                      {todayTimeWarning.message || smartScheduleNote}
                    </Text>
                    {todayTimeWarning.isTooLateForToday && (
                      <TouchableOpacity
                        activeOpacity={0.82}
                        onPress={() => {
                          setStartDateIso(addDaysIso(toLocalDateIso(new Date()), 1));
                          setDayStartTime('08:00');
                          setDayEndTime('19:30');
                          setSmartScheduleNote(
                            'Đã chuyển sang ngày mai (08:00–19:30).'
                          );
                        }}
                        style={styles.todayWarnBtn}
                      >
                        <Text style={styles.todayWarnBtnText}>
                          Chuyển sang ngày mai (08:00)
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}

              <View style={styles.appleDivider} />

              {/* Row 3: 1-Line Horizontal Scrollable Zone Strip */}
              <View style={styles.appleZoneBlock}>
                <View style={styles.appleZoneHeader}>
                  <Text style={styles.appleRowLabel}>Khu vực</Text>
                  {zoneTagHint && (
                    <Text style={styles.appleZoneShortHint} numberOfLines={1}>
                      {zonePath === 'hcm.core' || zonePath === 'hcm.binh_duong'
                        ? 'Đã lọc bỏ chủ đề biển đảo'
                        : 'Đã lọc chủ đề phù hợp vùng'}
                    </Text>
                  )}
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.horizontalPills}
                >
                  {ZONE_PICKER_OPTIONS.map((z) => {
                    const active = zonePath === z.path;
                    return (
                      <TouchableOpacity
                        key={z.path}
                        activeOpacity={0.8}
                        onPress={() => handleSelectZonePath(z.path)}
                        style={[
                          styles.cleanPill,
                          active && styles.cleanPillActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.cleanPillText,
                            active && styles.cleanPillTextActive,
                          ]}
                        >
                          {z.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            </View>

            {/* CARD 2: TRANSPORT + INTERESTS (Smart) OR SITE PICKER (Manual) */}
            <View style={styles.appleGroupCard}>
              <View style={styles.appleSectionPad}>
                <Text style={styles.appleSectionTitle}>Phương tiện</Text>
                <View style={styles.quietSegmentBar}>
                  {TRANSPORT_OPTIONS.map((t) => {
                    const active = transportMode === t.id;
                    return (
                      <TouchableOpacity
                        key={t.id}
                        activeOpacity={0.82}
                        onPress={() => setTransportMode(t.id)}
                        style={[
                          styles.quietSegmentBtn,
                          active && styles.quietSegmentBtnActive,
                        ]}
                      >
                        {t.id === 'walking' ? (
                          <Footprints
                            size={13}
                            color={active ? COLORS.accent : COLORS.inkMuted}
                          />
                        ) : t.id === 'car' ? (
                          <Car
                            size={13}
                            color={active ? COLORS.accent : COLORS.inkMuted}
                          />
                        ) : (
                          <Bike
                            size={13}
                            color={active ? COLORS.accent : COLORS.inkMuted}
                          />
                        )}
                        <Text
                          style={[
                            styles.quietSegmentText,
                            active && styles.quietSegmentTextActive,
                          ]}
                        >
                          {t.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={styles.appleDivider} />

              {builderMode === 'smart' ? (
                <View style={styles.appleSectionPad}>
                  <Text style={styles.appleSectionTitle}>
                    Sở thích chuyến đi
                  </Text>
                  <View style={styles.chipWrap}>
                    {visibleExperienceTags.map((tag) => {
                      const active = selectedTags.includes(tag.id);
                      return (
                        <TouchableOpacity
                          key={tag.id}
                          activeOpacity={0.8}
                          onPress={() =>
                            setSelectedTags((prev) =>
                              prev.includes(tag.id)
                                ? prev.filter((x) => x !== tag.id)
                                : [...prev, tag.id]
                            )
                          }
                          style={[
                            styles.cleanPill,
                            active && styles.cleanPillActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.cleanPillText,
                              active && styles.cleanPillTextActive,
                            ]}
                          >
                            {tag.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ) : (
                <View style={styles.appleSectionPad}>
                  <Text style={styles.appleSectionTitle}>
                    Chọn địa điểm muốn đi ({pickedSiteIds.length})
                  </Text>

                  {pickedSiteIds.length > 0 && (
                    <View style={styles.pickedListBox}>
                      {pickedSiteIds.map((id, idx) => {
                        const s = siteById.get(id);
                        if (!s) return null;
                        return (
                          <View key={id} style={styles.pickedItemRow}>
                            <Text style={styles.pickedItemIdx}>{idx + 1}.</Text>
                            <Text style={styles.pickedItemName} numberOfLines={1}>
                              {s.translations[selectedLanguage]?.name ||
                                s.translations.vi.name}
                            </Text>
                            <TouchableOpacity
                              onPress={() => movePickedSite(id, -1)}
                              disabled={idx === 0}
                              style={styles.pickedMiniBtn}
                            >
                              <ArrowUp
                                size={12}
                                color={
                                  idx === 0 ? COLORS.border : COLORS.inkSecondary
                                }
                              />
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => movePickedSite(id, 1)}
                              disabled={idx === pickedSiteIds.length - 1}
                              style={styles.pickedMiniBtn}
                            >
                              <ArrowDown
                                size={12}
                                color={
                                  idx === pickedSiteIds.length - 1
                                    ? COLORS.border
                                    : COLORS.inkSecondary
                                }
                              />
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => togglePickedSite(id)}
                              style={styles.pickedMiniBtn}
                            >
                              <X size={12} color={COLORS.danger} />
                            </TouchableOpacity>
                          </View>
                        );
                      })}
                    </View>
                  )}

                  <View style={styles.pickerSearchRow}>
                    <Search size={14} color={COLORS.inkMuted} />
                    <TextInput
                      value={sitePickerQuery}
                      onChangeText={setSitePickerQuery}
                      placeholder="Tìm di tích theo tên hoặc quận..."
                      placeholderTextColor={COLORS.inkMuted}
                      style={styles.pickerSearchInput}
                    />
                    {sitePickerQuery.length > 0 && (
                      <TouchableOpacity onPress={() => setSitePickerQuery('')}>
                        <X size={14} color={COLORS.inkMuted} />
                      </TouchableOpacity>
                    )}
                  </View>

                  <ScrollView
                    nestedScrollEnabled
                    style={styles.pickerScrollBox}
                    contentContainerStyle={{ gap: 6 }}
                  >
                    {filteredPickerSites.map((s) => {
                      const selected = pickedSiteIds.includes(s.id);
                      return (
                        <TouchableOpacity
                          key={s.id}
                          activeOpacity={0.8}
                          onPress={() => togglePickedSite(s.id)}
                          style={[
                            styles.pickerOptionRow,
                            selected && styles.pickerOptionRowActive,
                          ]}
                        >
                          <View
                            style={[
                              styles.pickerCheckBox,
                              selected && styles.pickerCheckBoxActive,
                            ]}
                          >
                            {selected && (
                              <Check
                                size={11}
                                color={COLORS.white}
                                strokeWidth={3}
                              />
                            )}
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text
                              style={styles.pickerOptionTitle}
                              numberOfLines={1}
                            >
                              {s.translations[selectedLanguage]?.name ||
                                s.translations.vi.name}
                            </Text>
                            <Text
                              style={styles.pickerOptionSub}
                              numberOfLines={1}
                            >
                              {s.city} · ★ {s.rating.toFixed(1)}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              )}
            </View>

            {/* CARD 3: PROGRESSIVE DISCLOSURE — ADVANCED OPTIONS (Collapsed by default!) */}
            <View style={styles.appleGroupCard}>
              <TouchableOpacity
                activeOpacity={0.78}
                onPress={() => setShowAdvancedOptions((v) => !v)}
                style={styles.advancedToggleRow}
              >
                <View style={styles.appleRowIcon}>
                  <SlidersHorizontal size={15} color={COLORS.inkSecondary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.appleRowValue}>Tùy chọn nâng cao</Text>
                  <Text style={styles.appleRowHint} numberOfLines={1}>
                    {PACE_OPTIONS.find((p) => p.id === pace)?.label} ·{' '}
                    {budgetVnd
                      ? `≤ ${budgetVnd.toLocaleString('vi-VN')}đ`
                      : 'Không giới hạn ngân sách'}
                    {includeMeals ? ' · Có bữa ăn' : ''}
                    {builderMode === 'smart' && pickedSiteIds.length > 0
                      ? ` · Ghim ${pickedSiteIds.length} điểm`
                      : ''}
                  </Text>
                </View>
                {showAdvancedOptions ? (
                  <ChevronUp size={16} color={COLORS.inkMuted} />
                ) : (
                  <ChevronDown size={16} color={COLORS.inkMuted} />
                )}
              </TouchableOpacity>

              {showAdvancedOptions && (
                <View style={styles.advancedBody}>
                  <View style={styles.appleDivider} />

                  {/* Optional Trip Title */}
                  <View style={styles.appleSectionPad}>
                    <Text style={styles.appleSectionTitle}>
                      Tên chuyến đi (tùy chọn)
                    </Text>
                    <TextInput
                      value={customTitle}
                      onChangeText={setCustomTitle}
                      placeholder="VD: Cuối tuần Sài Gòn – Vũng Tàu"
                      placeholderTextColor={COLORS.inkMuted}
                      style={styles.titleInput}
                    />
                  </View>

                  {builderMode === 'smart' && (
                    <>
                      <View style={styles.appleDivider} />
                      {/* Pace */}
                      <View style={styles.appleSectionPad}>
                        <Text style={styles.appleSectionTitle}>
                          Nhịp độ di chuyển
                        </Text>
                        <View style={styles.quietSegmentBar}>
                          {PACE_OPTIONS.map((p) => {
                            const active = pace === p.id;
                            return (
                              <TouchableOpacity
                                key={p.id}
                                activeOpacity={0.82}
                                onPress={() => setPace(p.id)}
                                style={[
                                  styles.quietSegmentBtn,
                                  active && styles.quietSegmentBtnActive,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.quietSegmentText,
                                    active && styles.quietSegmentTextActive,
                                  ]}
                                  numberOfLines={1}
                                >
                                  {p.label}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>

                      <View style={styles.appleDivider} />
                      {/* Budget (Quick Pills + Manual VNĐ Input) */}
                      <View style={styles.appleSectionPad}>
                        <Text style={styles.appleSectionTitle}>
                          Ngân sách dự kiến
                        </Text>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.horizontalPills}
                        >
                          {BUDGET_PRESETS.map((b) => {
                            const active = budgetVnd === b.value;
                            return (
                              <TouchableOpacity
                                key={b.id}
                                activeOpacity={0.8}
                                onPress={() => handleBudgetPresetPress(b.value)}
                                style={[
                                  styles.cleanPill,
                                  active && styles.cleanPillActive,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.cleanPillText,
                                    active && styles.cleanPillTextActive,
                                  ]}
                                >
                                  {b.label}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                        <View style={styles.budgetInputRow}>
                          <TextInput
                            value={budgetInputText}
                            onChangeText={handleBudgetInputChange}
                            keyboardType="numeric"
                            placeholder="Nhập tay số tiền (VD: 750.000)"
                            placeholderTextColor={COLORS.inkMuted}
                            style={styles.budgetInput}
                          />
                          <Text style={styles.budgetSuffix}>VNĐ</Text>
                          {budgetInputText.length > 0 && (
                            <TouchableOpacity
                              onPress={() => handleBudgetPresetPress(null)}
                              hitSlop={{ top: 6, right: 6, bottom: 6, left: 6 }}
                            >
                              <X size={14} color={COLORS.inkMuted} />
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>

                      <View style={styles.appleDivider} />
                      {/* Must-Include Sites Picker */}
                      <View style={styles.appleSectionPad}>
                        <Text style={styles.appleSectionTitle}>
                          Ghim điểm bắt buộc phải ghé ({pickedSiteIds.length})
                        </Text>
                        {pickedSiteIds.length > 0 && (
                          <View style={styles.pickedListBox}>
                            {pickedSiteIds.map((id, idx) => {
                              const s = siteById.get(id);
                              if (!s) return null;
                              return (
                                <View key={id} style={styles.pickedItemRow}>
                                  <Text style={styles.pickedItemIdx}>
                                    {idx + 1}.
                                  </Text>
                                  <Text
                                    style={styles.pickedItemName}
                                    numberOfLines={1}
                                  >
                                    {s.translations[selectedLanguage]?.name ||
                                      s.translations.vi.name}
                                  </Text>
                                  <TouchableOpacity
                                    onPress={() => togglePickedSite(id)}
                                    style={styles.pickedMiniBtn}
                                  >
                                    <X size={12} color={COLORS.danger} />
                                  </TouchableOpacity>
                                </View>
                              );
                            })}
                          </View>
                        )}
                        <View style={styles.pickerSearchRow}>
                          <Search size={14} color={COLORS.inkMuted} />
                          <TextInput
                            value={sitePickerQuery}
                            onChangeText={setSitePickerQuery}
                            placeholder="Tìm điểm muốn ghim..."
                            placeholderTextColor={COLORS.inkMuted}
                            style={styles.pickerSearchInput}
                          />
                          {sitePickerQuery.length > 0 && (
                            <TouchableOpacity
                              onPress={() => setSitePickerQuery('')}
                            >
                              <X size={14} color={COLORS.inkMuted} />
                            </TouchableOpacity>
                          )}
                        </View>
                        <ScrollView
                          nestedScrollEnabled
                          style={styles.pickerScrollBox}
                          contentContainerStyle={{ gap: 6 }}
                        >
                          {filteredPickerSites.map((s) => {
                            const selected = pickedSiteIds.includes(s.id);
                            return (
                              <TouchableOpacity
                                key={s.id}
                                activeOpacity={0.8}
                                onPress={() => togglePickedSite(s.id)}
                                style={[
                                  styles.pickerOptionRow,
                                  selected && styles.pickerOptionRowActive,
                                ]}
                              >
                                <View
                                  style={[
                                    styles.pickerCheckBox,
                                    selected && styles.pickerCheckBoxActive,
                                  ]}
                                >
                                  {selected && (
                                    <Check
                                      size={11}
                                      color={COLORS.white}
                                      strokeWidth={3}
                                    />
                                  )}
                                </View>
                                <View style={{ flex: 1 }}>
                                  <Text
                                    style={styles.pickerOptionTitle}
                                    numberOfLines={1}
                                  >
                                    {s.translations[selectedLanguage]?.name ||
                                      s.translations.vi.name}
                                  </Text>
                                  <Text
                                    style={styles.pickerOptionSub}
                                    numberOfLines={1}
                                  >
                                    {s.city} · ★ {s.rating.toFixed(1)}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      </View>
                    </>
                  )}

                  <View style={styles.appleDivider} />
                  {/* Clean Toggle Switches */}
                  <View style={styles.appleSectionPad}>
                    <View style={styles.switchRow}>
                      <Text style={styles.switchLabel}>
                        Tự động gợi ý bữa ăn gần điểm tham quan
                      </Text>
                      <Switch
                        value={includeMeals}
                        onValueChange={setIncludeMeals}
                        trackColor={{ false: COLORS.border, true: COLORS.accent }}
                        thumbColor={COLORS.white}
                      />
                    </View>
                    {builderMode === 'smart' && (
                      <View style={styles.switchRow}>
                        <Text style={styles.switchLabel}>
                          Ẩn di tích đã check-in ({visitedSiteIds.length})
                        </Text>
                        <Switch
                          value={excludeVisited}
                          onValueChange={setExcludeVisited}
                          trackColor={{
                            false: COLORS.border,
                            true: COLORS.accent,
                          }}
                          thumbColor={COLORS.white}
                        />
                      </View>
                    )}
                  </View>
                </View>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Sticky Minimal Footer CTA (only on Create sub-tab) */}
      {subTab === 'create' && (
        <View style={styles.stickyFooterBar}>
          <TouchableOpacity
            activeOpacity={0.86}
            disabled={isPlanning}
            onPress={() => void handleGenerateCustom()}
            style={styles.primaryBtn}
          >
            {isPlanning ? (
              <ActivityIndicator size="small" color={COLORS.white} />
            ) : builderMode === 'manual' ? (
              <ListChecks size={15} color={COLORS.white} />
            ) : (
              <Sparkles size={15} color={COLORS.white} />
            )}
            <Text style={styles.primaryBtnText}>
              {isPlanning
                ? 'Đang tối ưu lộ trình…'
                : builderMode === 'manual'
                  ? `Tạo lịch trình (${pickedSiteIds.length} điểm)`
                  : `Tạo lịch trình · ${numDays} ngày`}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <MonthCalendarModal
        visible={calendarModalOpen}
        selectedDateIso={startDateIso}
        numDays={numDays}
        onSelectDate={(iso) => {
          setStartDateIso(iso);
          setSmartScheduleNote(null);
          const check = evaluateTodayTimeWarning(iso, dayStartTime, dayEndTime);
          if (check.isStartInPast && !check.isTooLateForToday) {
            setDayStartTime(check.effectiveStartTime);
          }
        }}
        onClose={() => setCalendarModalOpen(false)}
      />

      <WheelTimePickerModal
        visible={timePickerTarget !== null}
        title={
          timePickerTarget === 'start'
            ? 'Chọn giờ bắt đầu buổi đi'
            : 'Chọn giờ kết thúc buổi đi'
        }
        valueHhmm={timePickerTarget === 'start' ? dayStartTime : dayEndTime}
        onConfirm={handleConfirmWheelTime}
        onClose={() => setTimePickerTarget(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  hubHeader: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.lg,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 10,
  },
  hubTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  hubTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.ink,
  },
  hubSubtitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkSecondary,
    marginTop: 1,
  },
  segmentedBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.bg,
    borderRadius: RADII.pill,
    padding: 3,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    alignItems: 'center',
  },
  segmentBtnActive: { backgroundColor: COLORS.accent },
  segmentText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  segmentTextActive: { color: COLORS.white, fontWeight: '700' },
  toastBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.visitedBg,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.accentBorder,
  },
  toastText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accentDeep,
    flex: 1,
  },
  scrollBody: {
    width: '100%',
    maxWidth: 780,
    alignSelf: 'center',
    padding: SPACING.lg,
    gap: 12,
    paddingBottom: 42,
  },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  suggestToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  suggestToolbarTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  suggestToolbarSub: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    color: COLORS.inkSecondary,
    marginTop: 1,
  },
  shuffleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  shuffleBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  mosaicWrap: {
    width: '100%',
    height: 156,
    flexDirection: 'row',
    gap: 2,
    backgroundColor: COLORS.surfaceMuted,
    position: 'relative',
  },
  mosaicMain: { flex: 2, height: '100%' },
  mosaicSideCol: { flex: 1, height: '100%', gap: 2 },
  mosaicSideImg: { flex: 1, width: '100%' },
  mosaicBadgeOverlay: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
  },
  mosaicBadgeText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.white,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    ...SHADOWS.card,
  },
  emptyTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  emptyDesc: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.inkSecondary,
    textAlign: 'center',
  },
  emptyActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  emptyPrimaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  emptyPrimaryBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.white,
  },
  emptySecondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  emptySecondaryBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  savedCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 13,
    gap: 9,
    ...SHADOWS.card,
  },
  savedCardActive: { borderColor: COLORS.accent },
  savedCardCompleted: { borderColor: COLORS.visited, backgroundColor: '#F8FFFC' },
  savedCardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  savedThumb: {
    width: 72,
    height: 72,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceMuted,
  },
  savedTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 6,
  },
  savedTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
    flex: 1,
  },
  activePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
  },
  activePillText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  completedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.visitedBg,
  },
  completedPillText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.visited,
  },
  plannedPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
  },
  plannedPillText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 10.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  savedMeta: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkSecondary,
  },
  progressTrack: {
    height: 6,
    borderRadius: 4,
    backgroundColor: COLORS.surfaceMuted,
    overflow: 'hidden',
    marginTop: 2,
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.accent,
    borderRadius: 4,
  },
  progressText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  savedActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  savedOpenBtn: {
    flex: 1,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  savedOpenBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.white,
  },
  savedSubBtn: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savedSubBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  savedDelBtn: {
    width: 36,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHADOWS.card,
  },
  presetBody: { padding: 14, gap: 7 },
  presetBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  presetZoneText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  presetTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  presetSub: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.inkSecondary,
  },
  presetHighlightRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  highlightChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  highlightChipText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  presetActionsRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  presetPreviewBtn: {
    flex: 1,
    height: 38,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  presetPreviewBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  presetSaveBtn: {
    flex: 1.2,
    height: 38,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  presetSaveBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.white,
  },
  detailTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 10,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  detailTopRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
  },
  backBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  completedTopBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.visitedBg,
    borderWidth: 1,
    borderColor: COLORS.visited,
  },
  completedTopBadgeText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.visited,
  },
  saveHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  saveHeaderBtnSaved: { backgroundColor: COLORS.visited },
  saveHeaderBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.white,
  },
  nextSuggestCard: {
    backgroundColor: '#ECFDF5',
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: '#10B981',
    padding: 12,
    gap: 8,
  },
  nextSuggestHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  nextSuggestHeaderText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: '#065F46',
    flex: 1,
  },
  nextSuggestBody: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  nextSuggestThumb: {
    width: 68,
    height: 68,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceMuted,
  },
  nextSuggestTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  nextSuggestSub: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkSecondary,
  },
  nextSuggestBtns: { flexDirection: 'row', gap: 7, marginTop: 4 },
  nextSuggestBtnOutline: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: '#10B981',
  },
  nextSuggestBtnOutlineText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#065F46',
  },
  nextSuggestBtnPrimary: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: '#059669',
  },
  nextSuggestBtnPrimaryText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.white,
  },
  titleEditCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 11,
    gap: 6,
  },
  titleEditHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tinyLabel: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.inkMuted,
  },
  statusChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  statusChipCompleted: { backgroundColor: COLORS.visitedBg },
  statusChipActive: { backgroundColor: COLORS.accentSoft },
  statusChipDraft: { backgroundColor: COLORS.surfaceMuted },
  statusChipText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 10.5,
    fontWeight: '700',
  },
  statusChipTextCompleted: { color: COLORS.visited },
  statusChipTextActive: { color: COLORS.accentDeep },
  statusChipTextDraft: { color: COLORS.inkSecondary },
  titleInput: {
    height: 38,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    paddingHorizontal: 11,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 11,
    ...SHADOWS.card,
  },
  block: { gap: 6 },
  label: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  iconChip: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  chipActive: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  chipText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  chipTextActive: { color: COLORS.white, fontWeight: '700' },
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
  completeTripBtn: {
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.visited,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
  },
  completeTripBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.white,
  },
  summaryStrip: { flexDirection: 'row', gap: 8 },
  metricBox: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  metricVal: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  metricLbl: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 10.5,
    color: COLORS.inkMuted,
    marginTop: 2,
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
  dayTabActive: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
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
  replanBarHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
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
  proposalCard: { borderRadius: RADII.lg, borderWidth: 1, padding: 13, gap: 7 },
  proposalWarning: { backgroundColor: '#FFFBEB', borderColor: '#F59E0B' },
  proposalCritical: { backgroundColor: '#FEF2F2', borderColor: '#EF4444' },
  proposalOpportunity: { backgroundColor: '#ECFDF5', borderColor: '#10B981' },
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
  proposalActions: { flexDirection: 'row', gap: 8, marginTop: 4 },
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
  },
  proposalAltText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accentDeep,
    flex: 1,
  },
  dayThemeTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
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
  timelineCardMeal: { backgroundColor: '#FFFDF5', borderColor: '#FDE68A' },
  timelineCardDone: { opacity: 0.78, borderColor: COLORS.visited },
  timelineMainRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  timelineThumb: {
    width: 60,
    height: 60,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceMuted,
  },
  timelineTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    flexWrap: 'wrap',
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
    fontSize: 11,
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
  itemTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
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
  itemActionBtnLock: { backgroundColor: COLORS.ink, borderColor: COLORS.ink },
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
  modeSwitchRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 4,
  },
  modeSwitchBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  modeSwitchBtnActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  modeSwitchText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  modeSwitchTextActive: {
    color: COLORS.white,
  },
  pickedListBox: {
    backgroundColor: COLORS.accentSoft,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    padding: 8,
    gap: 6,
  },
  pickedItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pickedItemIdx: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
    width: 18,
  },
  pickedItemName: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  pickedMiniBtn: {
    width: 24,
    height: 24,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  pickerSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    height: 38,
    borderRadius: RADII.md,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  pickerSearchInput: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    color: COLORS.ink,
    paddingVertical: 0,
  },
  pickerScrollBox: {
    maxHeight: 200,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    padding: 6,
  },
  pickerOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  pickerOptionRowActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  pickerCheckBox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  pickerCheckBoxActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  pickerOptionTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  pickerOptionSub: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  datePickerTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  datePickerMainText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  datePickerSubText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    color: COLORS.inkSecondary,
    marginTop: 1,
  },
  datePickerBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  datePickerBadgeText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.white,
  },
  timeWheelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  timeSlotCard: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    gap: 3,
  },
  timeSlotLabel: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  timeSlotValRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  timeSlotValue: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.accentDeep,
  },
  timeArrowText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.inkMuted,
  },
  zoneHintText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkSecondary,
    lineHeight: 16,
    marginTop: 2,
  },
  budgetInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: RADII.md,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  budgetInput: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
    paddingVertical: 0,
  },
  budgetSuffix: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkMuted,
  },
  builderStack: {
    gap: 12,
  },
  quietSegmentBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADII.lg,
    padding: 3,
    gap: 3,
  },
  quietSegmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: RADII.md,
  },
  quietSegmentBtnActive: {
    backgroundColor: COLORS.surface,
    ...SHADOWS.card,
  },
  quietSegmentText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  quietSegmentTextActive: {
    color: COLORS.ink,
    fontWeight: '700',
  },
  appleGroupCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  appleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  appleRowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  appleRowIcon: {
    width: 32,
    height: 32,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appleRowLabel: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  appleRowValue: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
    marginTop: 1,
  },
  appleRowHint: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    color: COLORS.inkMuted,
    marginTop: 1,
  },
  appleDivider: {
    height: 1,
    backgroundColor: COLORS.hairline,
    marginHorizontal: 14,
  },
  daysStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.bg,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 4,
    paddingVertical: 3,
  },
  daysStepBtn: {
    width: 26,
    height: 26,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  daysStepBtnDisabled: {
    opacity: 0.35,
  },
  daysStepText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
    minWidth: 46,
    textAlign: 'center',
  },
  inlineTimePills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inlineTimeBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  inlineTimeText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '800',
    color: COLORS.accentDeep,
  },
  inlineTimeDash: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.inkMuted,
  },
  appleZoneBlock: {
    paddingVertical: 12,
    gap: 8,
  },
  appleZoneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    gap: 8,
  },
  appleZoneShortHint: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    color: COLORS.accentDeep,
    fontWeight: '600',
  },
  horizontalPills: {
    paddingHorizontal: 14,
    gap: 7,
  },
  cleanPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cleanPillActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  cleanPillText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  cleanPillTextActive: {
    color: COLORS.white,
    fontWeight: '700',
  },
  appleSectionPad: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 9,
  },
  appleSectionTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  advancedToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  advancedBody: {
    backgroundColor: COLORS.surface,
  },
  stickyFooterBar: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  dayThemeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  reorderHintText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  timelineTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  reorderControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  reorderBtn: {
    width: 24,
    height: 24,
    borderRadius: 7,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reorderBtnDisabled: {
    opacity: 0.35,
  },
  completeTripBtnLocked: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  completeTripBtnTextLocked: {
    color: '#92400E',
  },
  todayWarnBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginHorizontal: 14,
    marginBottom: 12,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  todayWarnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    lineHeight: 16,
    color: '#92400E',
    fontWeight: '500',
  },
  todayWarnBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.accent,
  },
  todayWarnBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.white,
  },
  midTripInsertBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.accentDeep,
    backgroundColor: COLORS.accentSoft,
  },
  midTripInsertBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  swapModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'flex-end',
  },
  swapModalSheet: {
    maxHeight: '82%',
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 22,
    gap: 10,
  },
  swapModalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  swapModalTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 15.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  swapModalSub: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.inkSecondary,
    marginTop: 2,
  },
  swapModalCloseBtn: {
    padding: 4,
  },
  swapAutoAiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: COLORS.accentDeep,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 11,
  },
  swapAutoAiBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.white,
  },
  swapSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
  },
  swapSearchInput: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    color: COLORS.ink,
    padding: 0,
  },
  swapCandidateList: {
    maxHeight: 340,
  },
  swapEmptyText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    color: COLORS.inkMuted,
    textAlign: 'center',
    paddingVertical: 20,
  },
  swapCandidateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  swapCandidateTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  swapCandidateMeta: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  swapPickBadge: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentDeep,
  },
  swapPickBadgeText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
});

export default ItineraryTabView;
