import { Text, TextInput } from './src/components/Typography';
import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  FlatList,
  Image,
  Keyboard,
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
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { GUEST_FONT_FAMILY } from './src/fonts';
import * as Haptics from 'expo-haptics';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import {
  Bike,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSun,
  Compass,
  Droplets,
  Footprints,
  Globe,
  Headphones,
  Home,
  Landmark,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Menu,
  MessageSquareText,
  Navigation,
  Route,
  Search,
  ShieldCheck,
  Star,
  Sun,
  Trophy,
  Umbrella,
  User,
  Utensils,
  Volume2,
  Wind,
  X,
} from 'lucide-react-native';
import {
  CapturedPhoto,
  HeritageCategory,
  HeritageSite,
  NearbyRestaurant,
  SUPPORTED_LANGUAGES,
  SupportedLanguage,
  TRAVEL_MODE_OPTIONS,
  TravelMode,
  VisitedSiteRecord,
  WalkingRouteResult,
} from './src/types/heritage';
import { CITY_PRESETS, HERITAGE_SITES } from './src/data/heritageSites';
import {
  calculateBearingDegrees,
  calculateDistanceMeters,
  estimateTravelSeconds,
  estimateWalkingSeconds,
  formatDistance,
  formatTravelDuration,
  formatWalkingDuration,
  getNearbySitesWithMetrics,
  interpolateRouteForSmoothWalk,
} from './src/utils/geoUtils';
import { useMapBack } from './src/hooks/useMapBack';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { routeFor, tripInfo, type Place, type Point, type Preference } from './src/services/trip';
import { TripContext } from './src/components/TripText';
import { initialFilters, type MapFilters } from './src/utils/mapSearch';
import {
  INITIAL_SAMPLE_JOURNEYS,
  applyVerificationMetaToLocalRecord,
  loadJourneys,
  syncAllOfflineJourneys,
  syncCheckInToCloud,
  uploadPhotoToCloud,
  upsertSiteVisitRecord,
} from './src/services/journeyStorage';
import {
  AuthSessionState,
  UserProfile,
  fetchCurrentProfile,
  loadStoredAuthState,
  logoutAccount,
} from './src/services/authService';
import {
  LocationWatchHandle,
  getCurrentLocation,
  watchDeviceHeading,
  watchLocation,
} from './src/services/locationService';
import { speechService } from './src/services/speechService';
import {
  WeatherSnapshot,
  fetchLiveWeather,
  fetchSevenDayForecast,
} from './src/services/weatherService';
import {
  SavedTourPlan,
  TourWeatherEvaluation,
  evaluateSavedTourWeather,
  loadSavedTourPlans,
} from './src/utils/recommendationEngine';
import {
  CATALOG_OVERRIDES_STORAGE_KEY,
  fetchMergedCatalogSites,
  persistLocalSiteDelete,
  persistLocalSiteUpsert,
} from './src/services/catalogService';
import { MapExplorer } from './src/components/MapExplorer';
import {
  HeritageDetailModal,
  HeritageDetailTab,
} from './src/components/HeritageDetailModal';
import { PhotoCaptureModal } from './src/components/PhotoCaptureModal';
import { JourneyAndRankingView } from './src/components/JourneyAndRankingView';
import { AudioGuidePlayer } from './src/components/AudioGuidePlayer';
import { SiteCard } from './src/components/SiteCard';
import { RecommendedForYouSection } from './src/components/RecommendedForYouSection';
import { SmartTourModal } from './src/components/SmartTourModal';
import { ItineraryTabView } from './src/components/ItineraryTabView';
import { listSavedItineraries } from './src/services/savedItineraryService';
import { AiChatModal } from './src/components/AiChatModal';
import { AuthModal } from './src/components/AuthModal';
import { BrandLogo } from './src/components/BrandLogo';
import { EditorialArrowButton } from './src/components/PressableScale';
import { searchMap, type RestaurantSelection } from './src/utils/mapSearch';
import { MapSearchOverlay } from './src/components/MapSearchOverlay';
import { MapHeritageSheet } from './src/components/MapHeritageSheet';
import { AvatarMenuSheet } from './src/components/AvatarMenuSheet';
import { useSheetDragGesture } from './src/hooks/useSheetDragGesture';
import { COLORS, RADII, SERIF_FONT, SHADOWS, SPACING } from './src/theme';

// Code-split toàn bộ Admin Studio: du khách không tải code Admin, Admin tải từng tab theo nhu cầu
const LazyAdminWorkspaceShell = React.lazy(
  () => import('./src/components/admin/AdminWorkspaceShell')
);

// Code-split toàn bộ giao diện Web thuần: thiết bị Mobile native không tải bundle Web
const LazyWebAppShell = React.lazy(
  () => import('./src/components/WebAppShell')
);

type MainTab = 'explore' | 'map' | 'journey' | 'ranking';

const PROXIMITY_TRIGGER_METERS = 150;
const PROXIMITY_RESET_METERS = 220;

const RADIUS_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Toàn TP.HCM' },
  { value: 3000, label: '3 km' },
  { value: 8000, label: '8 km' },
  { value: 20000, label: '20 km' },
];

const CATEGORY_FILTERS: Array<{
  id: 'all' | HeritageCategory;
  label: string;
}> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'monument', label: 'Di tích' },
  { id: 'museum', label: 'Bảo tàng' },
  { id: 'temple', label: 'Đền Chùa' },
  { id: 'imperial', label: 'Dinh thự' },
  { id: 'ancient_town', label: 'Chợ & Sinh quyển' },
];

function triggerHaptic(type: 'light' | 'success' | 'selection'): void {
  if (Platform.OS === 'web') return;
  try {
    if (type === 'success') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else if (type === 'selection') {
      void Haptics.selectionAsync();
    } else {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  } catch {
    // Ignore haptic errors on unsupported hardware
  }
}

function SmartHeritageAppContent() {
  const insets = useSafeAreaInsets();
  const { width: viewportWidth, height: viewportHeight } = useWindowDimensions();
  const isWideWeb = viewportWidth >= 720;
  const exploreColumns = viewportWidth >= 1080 ? 3 : viewportWidth >= 720 ? 2 : 1;

  const [gpsLocation, updateGpsLocation] = useState<Point | null>(null);
  const setGpsLocation = useCallback((next: Point) => {
    updateGpsLocation(prev => prev && calculateDistanceMeters(...prev, ...next) < 12 ? prev : next);
  }, []);
  const [simulation, setSimulation] = useState<Point | null>(null);
  const [reference, setReference] = useState<Point>([
    10.7775, 106.699,
  ]);
  const [userHeading, setUserHeading] = useState<number | null>(null);
  const [activeCityId, setActiveCityId] = useState<string>('ALL_HCM');
  const userLocation = activeCityId === 'GPS' && gpsLocation ? gpsLocation : reference;
  const [filters, setFilters] = useState<MapFilters>(initialFilters);
  const [preference, setPreference] = useState<Preference>('auto');
  const changePreference = useCallback((mode: Preference) => {
    setPreference(mode);
  }, []);
  const nearbyState = useRef({ level: 1, offset: 0, index: 0 });
  const detailOffset = useRef(0);
  const routeSeq = useRef(0);
  const routePlace = useRef<Place | null>(null);
  type Camera = { lat: number; lng: number; zoom: number };
  const camera = useRef<Camera | null>(null);
  const previousCamera = useRef<Camera | null>(null);
  const diningCamera = useRef<Camera | null>(null);
  const rememberCamera = useCallback((view: Camera, dragged: boolean) => {
    camera.current = view;
    if (dragged) setArea([view.lat, view.lng]);
  }, []);
  const [area, setArea] = useState<Point>();
  const [focusHcmcOnly, setFocusHcmcOnly] = useState<boolean>(true);
  const guestVisits = useMemo<VisitedSiteRecord[]>(() => [], []);
  const [gpsStatus, setGpsStatus] = useState<string>('Quận 1');
  const [isLocatingGps, setIsLocatingGps] = useState<boolean>(false);

  const [selectedLanguage, setSelectedLanguage] =
    useState<SupportedLanguage>('vi');
  const [searchRadiusMeters, setSearchRadiusMeters] = useState<number>(0);
  const [selectedCategory, setSelectedCategory] = useState<
    'all' | HeritageCategory
  >('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchFocused, setSearchFocused] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<MainTab>('map');
  const [showWebHome, setShowWebHome] = useState<boolean>(false);
  const [exploreSection, setExploreSection] = useState<'sites' | 'dining'>('sites');
  const [isMapMounted, setIsMapMounted] = useState<boolean>(true);

  // Map-First UI State (Floating Search · 1-Tap Heritage Sheet · Avatar Menu)
  const [focusedRestaurant, setFocusedRestaurant] = useState<RestaurantSelection | null>(null);
  const [sheetSite, setSheetSite] = useState<HeritageSite | null>(null);
  const [heritageSheetHeight, setHeritageSheetHeight] = useState<number>(84);
  const [proximityTriggeredSiteId, setProximityTriggeredSiteId] = useState<
    string | null
  >(null);

  const [mapFocusTarget, setMapFocusTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    seq: number;
  } | null>(null);
  const [avatarSubModal, setAvatarSubModal] = useState<
    'itinerary' | 'journey' | 'ranking' | null
  >(null);
  const [itineraryInitialSubTab, setItineraryInitialSubTab] = useState<
    'create' | 'saved' | 'suggestions'
  >('create');
  const [savedItinerariesCount, setSavedItinerariesCount] = useState<number>(0);
  const focusSeqRef = useRef<number>(0);

  useEffect(() => {
    void listSavedItineraries().then((items) =>
      setSavedItinerariesCount(items.length)
    );
  }, []);

  // Floating ☰ Menu Popover & Clean Sheets
  const [menuPopoverVisible, setMenuPopoverVisible] = useState<boolean>(false);
  const [menuLangExpanded, setMenuLangExpanded] = useState<boolean>(false);
  const [filterSheetVisible, setFilterSheetVisible] = useState<boolean>(false);
  const [weatherSheetVisible, setWeatherSheetVisible] = useState<boolean>(false);

  const weatherSheetDrag = useSheetDragGesture({
    enabled: !isWideWeb && weatherSheetVisible,
    allowDragDown: true,
    allowDragUp: false,
    dismissOnSwipeDown: true,
    onSwipeDown: () => setWeatherSheetVisible(false),
    resetKey: weatherSheetVisible,
  });

  const [selectedSite, setSelectedSite] = useState<HeritageSite | null>(null);
  const [selectedSiteInitialTab, setSelectedSiteInitialTab] =
    useState<HeritageDetailTab>('overview');
  const [quickAudioSite, setQuickAudioSite] = useState<HeritageSite | null>(
    null
  );
  const [photoCaptureSite, setPhotoCaptureSite] =
    useState<HeritageSite | null>(null);

  const [activeRoute, setActiveRoute] = useState<WalkingRouteResult | null>(
    null
  );
  const [travelMode, setTravelMode] = useState<TravelMode>('walking');
  const [isRoutingLoading, setIsRoutingLoading] = useState<boolean>(false);
  const [activeWalkSeconds, setActiveWalkSeconds] = useState<number>(0);
  const [hasStartedRouteMovement, setHasStartedRouteMovement] = useState<boolean>(false);
  const [isSimulatingWalk, setIsSimulatingWalk] = useState<boolean>(false);
  const [autoAudioGuide, setAutoAudioGuide] = useState<boolean>(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [catalogSites, setCatalogSites] = useState<HeritageSite[]>(HERITAGE_SITES);
  const [visitedRecords, setVisitedRecords] = useState<VisitedSiteRecord[]>([]);
  const [pendingOpenSmartTour, setPendingOpenSmartTour] = useState<boolean>(false);
  const [proactiveTourAlert, setProactiveTourAlert] = useState<{
    savedPlan: SavedTourPlan;
    evaluation: TourWeatherEvaluation;
  } | null>(null);
  const dismissedTourAlertIdsRef = useRef<Set<string>>(new Set());
  const notifiedTourAlertIdsRef = useRef<Set<string>>(new Set());

  const [authState, setAuthState] = useState<AuthSessionState>({
    isAuthenticated: false,
    isGuest: true,
    profile: null,
  });
  const [authModalVisible, setAuthModalVisible] = useState<boolean>(false);
  const [adminPreviewAsUser, setAdminPreviewAsUser] = useState<boolean>(false);
  const [smartTourVisible, setSmartTourVisible] = useState<boolean>(false);
  const [aiChatVisible, setAiChatVisible] = useState<boolean>(false);
  const [aiChatContextSite, setAiChatContextSite] =
    useState<HeritageSite | null>(null);
  const [isSyncingCloud, setIsSyncingCloud] = useState<boolean>(false);
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const lastWeatherCoordsRef = useRef<[number, number] | null>(null);

  const walkTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const gpsWatchRef = useRef<LocationWatchHandle | null>(null);
  const lastAutoTriggeredSiteIdRef = useRef<string | null>(null);
  const usedSimulatedWalkRef = useRef<boolean>(false);
  const autoGpsAttemptedRef = useRef<boolean>(false);
  const returnDetailAfterPhotoRef = useRef<HeritageSite | null>(null);
  const returnDetailAfterAiChatRef = useRef<HeritageSite | null>(null);

  // Tự động xin quyền GPS thực tế ngay khi mở app (từ chối sẽ giữ fallback an toàn tại Quận 1)
  useEffect(() => {
    if (autoGpsAttemptedRef.current) return;
    autoGpsAttemptedRef.current = true;
    let cancelled = false;

    void (async () => {
      setIsLocatingGps(true);
      const res = await getCurrentLocation({ timeoutMs: 7000 });
      if (cancelled) return;
      setIsLocatingGps(false);

      if (res.ok && res.tuple) {
        const [lat, lng] = res.tuple;
        setGpsLocation([lat, lng]);
        setActiveCityId(prev => prev === 'ALL_HCM' ? 'GPS' : prev);
        setGpsStatus('Vị trí của bạn');

        const handle = await watchLocation({
          distanceIntervalMeters: 20,
          timeIntervalMs: 6000,
          onUpdate: (_coords, tuple) => {
            if (!cancelled) {
              setGpsLocation(tuple);
            }
          },
        });
        if (cancelled) {
          handle?.remove();
        } else {
          gpsWatchRef.current = handle;
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const lastCatalogSyncAtRef = useRef<number>(0);
  const catalogSyncInFlightRef = useRef<boolean>(false);

  const syncCatalogFromBackend = useCallback(async (force = false) => {
    const now = Date.now();
    if (catalogSyncInFlightRef.current) return;
    if (!force && now - lastCatalogSyncAtRef.current < 60_000) return;
    catalogSyncInFlightRef.current = true;
    try {
      const { sites } = await fetchMergedCatalogSites(HERITAGE_SITES);
      setCatalogSites(sites);
      lastCatalogSyncAtRef.current = Date.now();
    } finally {
      catalogSyncInFlightRef.current = false;
    }
  }, []);

  // Đồng bộ danh mục di tích & quán ăn live từ Backend (`/api/v1/sites`) + bộ nhớ cục bộ
  // mỗi khi khởi động, đổi vai trò (Admin <-> Du khách), hoặc chuyển giữa các tab trình duyệt
  useEffect(() => {
    void syncCatalogFromBackend();
  }, [
    syncCatalogFromBackend,
    authState.isAuthenticated,
    authState.profile?.role,
    adminPreviewAsUser,
  ]);

  useEffect(() => {
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void syncCatalogFromBackend();
      }
    });

    let removeWebListeners: (() => void) | undefined;
    if (Platform.OS === 'web') {
      const doc = (
        globalThis as unknown as {
          document?: {
            visibilityState?: string;
            addEventListener?: (ev: string, fn: () => void) => void;
            removeEventListener?: (ev: string, fn: () => void) => void;
          };
        }
      ).document;
      const win = globalThis as unknown as {
        addEventListener?: (
          ev: string,
          fn: (e: { key?: string | null }) => void
        ) => void;
        removeEventListener?: (
          ev: string,
          fn: (e: { key?: string | null }) => void
        ) => void;
      };
      const onVis = () => {
        if (doc?.visibilityState === 'visible') {
          void syncCatalogFromBackend();
        }
      };
      const onStorage = (e: { key?: string | null }) => {
        if (!e.key || e.key === CATALOG_OVERRIDES_STORAGE_KEY) {
          void syncCatalogFromBackend();
        }
      };
      doc?.addEventListener?.('visibilitychange', onVis);
      win.addEventListener?.('storage', onStorage);
      removeWebListeners = () => {
        doc?.removeEventListener?.('visibilitychange', onVis);
        win.removeEventListener?.('storage', onStorage);
      };
    }

    return () => {
      appSub.remove();
      removeWebListeners?.();
    };
  }, [syncCatalogFromBackend]);

  useEffect(() => {
    let mounted = true;
    void loadJourneys().then((loaded) => {
      if (mounted) {
        setVisitedRecords(loaded);
      }
    });
    void loadStoredAuthState().then((storedAuth) => {
      if (!mounted) return;
      setAuthState(storedAuth);
      if (storedAuth.isAuthenticated) {
        void fetchCurrentProfile().then((res) => {
          if (!mounted) return;
          if (res.ok) {
            setAuthState({
              isAuthenticated: true,
              isGuest: false,
              profile: res.data,
            });
          } else if (res.status === 401) {
            setAuthState({
              isAuthenticated: false,
              isGuest: true,
              profile: null,
            });
          }
        });
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (walkTimerRef.current) {
        clearInterval(walkTimerRef.current);
        walkTimerRef.current = null;
      }
      if (gpsWatchRef.current) {
        gpsWatchRef.current.remove();
        gpsWatchRef.current = null;
      }
      speechService.stop();
    };
  }, []);

  // Chỉ bắt đầu đếm thời gian "Đã đi" khi người dùng thực sự di chuyển GPS (>= 10m) — không đếm ngay khi mới bấm Chỉ đường
  useEffect(() => {
    if (!activeRoute) {
      setHasStartedRouteMovement(false);
      return;
    }
    if (isSimulatingWalk || hasStartedRouteMovement) return;
    const movedFromOrigin = calculateDistanceMeters(
      activeRoute.origin[0],
      activeRoute.origin[1],
      userLocation[0],
      userLocation[1]
    );
    if (movedFromOrigin >= 10) {
      setHasStartedRouteMovement(true);
    }
  }, [activeRoute, hasStartedRouteMovement, isSimulatingWalk, userLocation]);

  useEffect(() => {
    if (!activeRoute || !hasStartedRouteMovement || isSimulatingWalk) return;
    const interval = setInterval(() => {
      setActiveWalkSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [activeRoute, hasStartedRouteMovement, isSimulatingWalk]);

  // Theo dõi la bàn điện thoại thật (Heading-Up 3D) khi đang dẫn đường OSRM và không chạy mô phỏng
  useEffect(() => {
    if (!activeRoute || isSimulatingWalk) return;
    let cancelled = false;
    let handle: LocationWatchHandle | null = null;

    void watchDeviceHeading({
      onUpdate: (headingDeg) => {
        if (!cancelled) {
          setUserHeading(headingDeg);
        }
      },
    }).then((sub) => {
      if (cancelled) {
        sub?.remove();
      } else {
        handle = sub;
      }
    });

    return () => {
      cancelled = true;
      handle?.remove();
    };
  }, [activeRoute, isSimulatingWalk]);

  useEffect(() => {
    if (!toastMessage) return;
    const timeout = setTimeout(() => setToastMessage(null), 3800);
    return () => clearTimeout(timeout);
  }, [toastMessage]);

  const refreshLiveWeather = useCallback(
    async (lat: number, lng: number, forceRefresh = false) => {
      const snapshot = await fetchLiveWeather(lat, lng, { forceRefresh });
      setWeather(snapshot);
      lastWeatherCoordsRef.current = [lat, lng];
    },
    []
  );

  // Tự động cập nhật thời tiết khi đổi vị trí (> 1.5km), mỗi 5 phút & khi quay lại ứng dụng
  useEffect(() => {
    const prev = lastWeatherCoordsRef.current;
    const movedEnough =
      !prev ||
      calculateDistanceMeters(
        prev[0],
        prev[1],
        userLocation[0],
        userLocation[1]
      ) > 1500;

    if (movedEnough) {
      void refreshLiveWeather(userLocation[0], userLocation[1], false);
    }

    const interval = setInterval(() => {
      void refreshLiveWeather(userLocation[0], userLocation[1], true);
    }, 5 * 60 * 1000);

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshLiveWeather(userLocation[0], userLocation[1], true);
      }
    });

    let removeVisibility: (() => void) | undefined;
    if (Platform.OS === 'web') {
      const doc = (
        globalThis as unknown as {
          document?: {
            visibilityState?: string;
            addEventListener?: (ev: string, fn: () => void) => void;
            removeEventListener?: (ev: string, fn: () => void) => void;
          };
        }
      ).document;
      if (doc?.addEventListener && doc.removeEventListener) {
        const onVis = () => {
          if (doc.visibilityState === 'visible') {
            void refreshLiveWeather(userLocation[0], userLocation[1], true);
          }
        };
        doc.addEventListener('visibilitychange', onVis);
        removeVisibility = () => doc.removeEventListener?.('visibilitychange', onVis);
      }
    }

    return () => {
      clearInterval(interval);
      appSub.remove();
      removeVisibility?.();
    };
  }, [userLocation, refreshLiveWeather]);

  const stopWalkSimulation = useCallback(() => {
    if (walkTimerRef.current) {
      clearInterval(walkTimerRef.current);
      walkTimerRef.current = null;
    }
    setIsSimulatingWalk(false);
    setSimulation(null);
  }, []);

  const stopGpsWatch = useCallback(() => {
    if (gpsWatchRef.current) {
      gpsWatchRef.current.remove();
      gpsWatchRef.current = null;
    }
  }, []);

  const allSitesWithMetrics = useMemo(
    () =>
      getNearbySitesWithMetrics(
        catalogSites,
        userLocation[0],
        userLocation[1]
      ),
    [catalogSites, userLocation]
  );

  const visitedMap = useMemo(() => {
    const map = new Map<string, VisitedSiteRecord>();
    visitedRecords.forEach((rec) => map.set(rec.siteId, rec));
    return map;
  }, [visitedRecords]);

  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (!filters.open) return;
    setClock(Date.now());
    const id = setInterval(() => setClock(Date.now()), 60000);
    return () => clearInterval(id);
  }, [filters.open]);
  const filterOffset = 0;
  const foodVisible = filters.food && !filters.audio && !filters.unvisited;
  const searchWith = useCallback((f: MapFilters) => searchMap(allSitesWithMetrics, userLocation,
    selectedLanguage, searchQuery, 'all', f.radius, f.food, f, visitedMap, preference, clock),
    [allSitesWithMetrics, userLocation, selectedLanguage, searchQuery, visitedMap, preference, clock]);
  const { sites: nearbySitesWithMetrics, restaurants: mapRestaurants, suggestions } = useMemo(
    () => searchWith(filters), [filters, searchWith]);
  const applyFilters = (f: MapFilters, mode: Preference) => {
    clearMapSelection();
    nearbyState.current = { level: 1, offset: 0, index: 0 };
    setFilters(f);
    setSearchRadiusMeters(f.radius);
    if (mode !== preference) changePreference(mode);
  };

  function clearMapSelection() {
    setSheetSite(null);
    setFocusedRestaurant(null);
    setProximityTriggeredSiteId(null);
  }

  // Escape key on Web closes Smart Search dropdown cleanly
  useEffect(() => {
    if (!searchFocused || Platform.OS !== 'web') return;
    const win = globalThis as unknown as {
      addEventListener?: (ev: string, fn: (e: { key?: string }) => void) => void;
      removeEventListener?: (ev: string, fn: (e: { key?: string }) => void) => void;
    };
    if (!win.addEventListener || !win.removeEventListener) return;
    const onKeyDown = (e: { key?: string }) => {
      if (e.key === 'Escape') {
        setSearchFocused(false);
        Keyboard.dismiss();
      }
    };
    win.addEventListener('keydown', onKeyDown);
    return () => win.removeEventListener?.('keydown', onKeyDown);
  }, [searchFocused]);

  const closestSiteItem = allSitesWithMetrics[0];

  const handleFocusSiteOnMap = useCallback(
    (site: HeritageSite, isProximity = false) => {
      const liveSite = catalogSites.find((s) => s.id === site.id) || site;
      setFocusedRestaurant(null);
      setSheetSite(liveSite);
      setProximityTriggeredSiteId(isProximity ? liveSite.id : null);
      focusSeqRef.current += 1;
      setMapFocusTarget({
        lat: liveSite.lat,
        lng: liveSite.lng,
        zoom: 16.6,
        seq: focusSeqRef.current,
      });
      triggerHaptic('selection');
    },
    [catalogSites]
  );

  useEffect(() => {
    if (activeCityId !== 'GPS' || selectedSite || sheetSite || isRoutingLoading || filters.area ||
        !closestSiteItem || activeRoute || focusedRestaurant || searchFocused ||
        searchQuery.trim() || !nearbySitesWithMetrics.includes(closestSiteItem)) return;

    if (closestSiteItem.distanceMeters < PROXIMITY_TRIGGER_METERS) {
      if (
        autoAudioGuide &&
        lastAutoTriggeredSiteIdRef.current !== closestSiteItem.site.id
      ) {
        lastAutoTriggeredSiteIdRef.current = closestSiteItem.site.id;
        handleFocusSiteOnMap(closestSiteItem.site, true);
        const localName = (
          closestSiteItem.site.translations[selectedLanguage] ||
          closestSiteItem.site.translations.vi
        ).name;
        setToastMessage(
          `Gần ${localName} (${formatDistance(closestSiteItem.distanceMeters)}) · Đã mở thẻ di sản, bấm Play để nghe.`
        );
      }
    } else if (closestSiteItem.distanceMeters >= PROXIMITY_RESET_METERS) {
      lastAutoTriggeredSiteIdRef.current = null;
    }
  }, [
    activeRoute, activeCityId, isRoutingLoading, filters.area, selectedSite, sheetSite,
    autoAudioGuide,
    focusedRestaurant,
    searchFocused,
    searchQuery,
    nearbySitesWithMetrics,
    closestSiteItem,
    handleFocusSiteOnMap,
    selectedLanguage,
  ]);

  const handleDetectRealGps = useCallback(async () => {
    stopWalkSimulation();
    stopGpsWatch();
    setIsLocatingGps(true);
    setGpsStatus('Đang định vị…');

    const result = await getCurrentLocation({ timeoutMs: 8000 });
    setIsLocatingGps(false);

    if (result.ok && result.tuple) {
      const [lat, lng] = result.tuple;
      setGpsLocation([lat, lng]);
      setSearchRadiusMeters(0);
      setFilters(f => ({ ...f, radius: 0, area: undefined }));
      setArea(undefined);
      setActiveCityId('GPS');
      setGpsStatus('Vị trí của bạn');
      setToastMessage('Đã cập nhật vị trí GPS thực tế.');
      triggerHaptic('light');

      const handle = await watchLocation({
        distanceIntervalMeters: 15,
        timeIntervalMs: 5000,
        onUpdate: (_coords, tuple) => {
          setGpsLocation(tuple);
        },
      });
      gpsWatchRef.current = handle;
    } else {
      setGpsStatus('Chưa cập nhật được GPS');
      setToastMessage(
        result.error ||
          'Chưa lấy được GPS. Giữ nguyên điểm xuất phát trước đó.'
      );
    }
  }, [stopGpsWatch, stopWalkSimulation]);

  const handleSelectCityPreset = useCallback(
    (presetId: string) => {
      const preset = CITY_PRESETS.find((c) => c.id === presetId);
      if (!preset) return;
      stopWalkSimulation();
      setActiveCityId(preset.id);
      setFocusHcmcOnly(true);
      setReference([preset.lat, preset.lng]);
      setSearchRadiusMeters(preset.defaultRadius);
      setFilters(f => ({ ...f, radius: preset.defaultRadius, area: undefined }));
      setActiveRoute(null);
      setGpsStatus(preset.label);
      triggerHaptic('selection');
    },
    [stopGpsWatch, stopWalkSimulation]
  );

  // Đồng bộ lịch sử hash (#home / #explore / #map / #journey / #ranking) trên Web
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onHashChange = () => {
      const h = window.location.hash;
      if (h === '#explore' || h === '#app') {
        setActiveTab('explore');
        setShowWebHome(false);
      } else if (h === '#map') {
        setActiveTab('map');
        setIsMapMounted(true);
        setShowWebHome(false);
      } else if (h === '#journey') {
        setActiveTab('journey');
        setShowWebHome(false);
      } else if (h === '#ranking') {
        setActiveTab('ranking');
        setShowWebHome(false);
      } else {
        setShowWebHome(true);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleWebRouteChange = useCallback(
    (route: 'home' | MainTab) => {
      if (Platform.OS !== 'web') return;
      setMenuPopoverVisible(false);
      setSearchFocused(false);
      if (route === 'home') {
        setShowWebHome(true);
      } else {
        setActiveTab(route);
        if (route === 'map') {
          setIsMapMounted(true);
        }
        setShowWebHome(false);
      }
      if (typeof window !== 'undefined') {
        const nextHash = `#${route}`;
        if (window.location.hash !== nextHash) {
          try {
            window.history.pushState(null, '', nextHash);
          } catch {
            window.location.hash = nextHash;
          }
        }
      }
      triggerHaptic('selection');
    },
    []
  );

  const handleReturnToWebHome = useCallback(() => {
    handleWebRouteChange('home');
  }, [handleWebRouteChange]);

  const [minimized, setMinimized] = useState(false);
  const startRoute = useCallback(async (place: Place, explicit?: TravelMode) => {
    setMinimized(false);
    const request = ++routeSeq.current;
    if (!activeRoute || minimized) previousCamera.current = camera.current;
    routePlace.current = place;
    stopWalkSimulation();
    const mode = tripInfo(userLocation, place, explicit ?? preference).mode;
    setTravelMode(mode);
    setSearchFocused(false);
    setActiveTab('map');
    setIsRoutingLoading(true);
    triggerHaptic('light');
    try {
      const route = await routeFor(userLocation, place, mode);
      if (request !== routeSeq.current) return;
      const targetName = 'translations' in place
        ? (place.translations[selectedLanguage] || place.translations.vi).name : place.name;
      setActiveRoute({ ...route, targetName });
      setUserHeading(calculateBearingDegrees(route.coordinates[0] || userLocation,
        route.coordinates[1] || route.destination));
      setActiveWalkSeconds(0);
      setHasStartedRouteMovement(false);
      usedSimulatedWalkRef.current = false;
    } catch {
      if (request === routeSeq.current) {
        routePlace.current = null;
        setToastMessage('Không tải được tuyến đường. Vui lòng thử lại.');
      }
    } finally {
      if (request === routeSeq.current) setIsRoutingLoading(false);
    }
  }, [activeRoute, minimized, preference, selectedLanguage, stopWalkSimulation, userLocation]);

  const handleStartNavigationToSite = useCallback((site: HeritageSite, mode?: TravelMode) =>
    startRoute(site, mode), [startRoute]);

  const previewRestaurant = (restaurant: NearbyRestaurant, parentSite: HeritageSite) => {
    diningCamera.current = camera.current;
    setProximityTriggeredSiteId(null);
    setFocusedRestaurant({ restaurant, parentSite });
    setMapFocusTarget({ lat: restaurant.lat, lng: restaurant.lng, zoom: 17, seq: ++focusSeqRef.current });
    triggerHaptic('selection');
  };

  const handleNavigateToRestaurant = useCallback((restaurant: NearbyRestaurant, parentSite: HeritageSite) => {
    if (!focusedRestaurant) {
      diningCamera.current = camera.current;
      setFocusedRestaurant({ restaurant, parentSite });
    }
    return startRoute(restaurant);
  }, [focusedRestaurant, startRoute]);

  const handleChangeTravelMode = useCallback((mode: TravelMode) => {
    setTravelMode(mode);
    if (routePlace.current) void startRoute(routePlace.current, mode);
  }, [startRoute]);

  const handleSimulateWalkAlongRoute = useCallback(() => {
    if (!activeRoute || isSimulatingWalk) return;
    usedSimulatedWalkRef.current = true;
    setIsSimulatingWalk(true);
    triggerHaptic('light');

    const routeMode: TravelMode = activeRoute.travelMode || travelMode;
    const stepMeters =
      routeMode === 'car' ? 80 : routeMode === 'motorbike' ? 45 : 10;
    const coords = interpolateRouteForSmoothWalk(
      activeRoute.coordinates,
      stepMeters
    );
    let stepIdx = 0;
    const stepDurationIncrement = Math.max(
      6,
      Math.round(
        activeRoute.estimatedDurationSeconds / Math.max(1, coords.length)
      )
    );

    if (coords.length >= 2) {
      setUserHeading(calculateBearingDegrees(coords[0], coords[1]));
    }

    walkTimerRef.current = setInterval(() => {
      stepIdx += 1;
      if (stepIdx >= coords.length) {
        if (walkTimerRef.current) {
          clearInterval(walkTimerRef.current);
          walkTimerRef.current = null;
        }
        setIsSimulatingWalk(false);
        const dest = activeRoute.destination;
        setSimulation(dest);

        setActiveWalkSeconds((prev) =>
          Math.max(prev, activeRoute.estimatedDurationSeconds)
        );
        triggerHaptic('success');

        if (activeRoute.targetType === 'heritage') {
          const targetSite = catalogSites.find(
            (s) => s.id === activeRoute.targetId
          );
          if (targetSite) {
            lastAutoTriggeredSiteIdRef.current = targetSite.id;
            const arriveVerb =
              routeMode === 'walking'
                ? 'đi bộ đến'
                : routeMode === 'motorbike'
                  ? 'chạy xe máy đến'
                  : 'lái ô tô đến';
            setToastMessage(
              `Đã ${arriveVerb} ${targetSite.translations.vi.name}! Bạn có thể check-in lưu ảnh ngay.`
            );
            if (autoAudioGuide) {
              setSheetSite(targetSite);
              setProximityTriggeredSiteId(targetSite.id);
            }
          }
        } else {
          setToastMessage(`Đã đến ${activeRoute.targetName}!`);
        }
        return;
      }

      const nextCoord = coords[stepIdx];
      const lookAheadIdx = Math.min(coords.length - 1, stepIdx + 2);
      const lookAheadCoord = coords[lookAheadIdx];
      if (lookAheadIdx > stepIdx) {
        setUserHeading(calculateBearingDegrees(nextCoord, lookAheadCoord));
      }
      setSimulation(nextCoord);
      setActiveWalkSeconds((prev) => prev + stepDurationIncrement);
    }, 260);
  }, [activeRoute, autoAudioGuide, catalogSites, isSimulatingWalk, stopGpsWatch, travelMode]);

  const handleCancelRoute = useCallback(() => {
    setMinimized(false);
    stopWalkSimulation();
    routeSeq.current++;
    routePlace.current = null;
    setIsRoutingLoading(false);
    setActiveRoute(null);
    setUserHeading(null);
    setActiveWalkSeconds(0);
  }, [stopWalkSimulation]);


  const routeVisible = (!!activeRoute && !minimized) || isRoutingLoading;
  const tripContext = useMemo(() => ({
    origin: filters.area || userLocation, preference, language: selectedLanguage,
    paused: routeVisible, change: changePreference,
  }), [filters.area, userLocation, preference, selectedLanguage, routeVisible, changePreference]);

  function restoreCamera(view: typeof camera.current) {
    if (view) setMapFocusTarget({ ...view, seq: ++focusSeqRef.current });
  }
  function closeDetail() {
    speechService.stop();
    setSelectedSite(null);
    setSelectedSiteInitialTab('overview');
    detailOffset.current = 0;
  }
  function goBack() {
    if (routeVisible) {
      if (isRoutingLoading) handleCancelRoute();
      else setMinimized(true);
      if (focusedRestaurant && selectedSite) {
        setMapFocusTarget({ lat: focusedRestaurant.restaurant.lat, lng: focusedRestaurant.restaurant.lng,
          zoom: 17, seq: ++focusSeqRef.current });
      } else restoreCamera(previousCamera.current);
    } else if (focusedRestaurant) {
      setFocusedRestaurant(null);
      restoreCamera(diningCamera.current);
      diningCamera.current = null;
    } else if (selectedSite) {
      if (selectedSiteInitialTab === 'overview') closeDetail();
      else {
        detailOffset.current = 0;
        setSelectedSiteInitialTab('overview');
      }
    } else if (searchFocused) {
      setSearchFocused(false);
      Keyboard.dismiss();
    } else if (sheetSite) clearMapSelection();
  }
  useMapBack(Number(!!sheetSite) + Number(searchFocused) + Number(!!selectedSite)
    + Number(!!selectedSite && selectedSiteInitialTab !== 'overview')
    + Number(!!focusedRestaurant) + Number(routeVisible), goBack);

  const handleRequestPhotoCheckIn = useCallback(
    (site: HeritageSite) => {
      if (visitedMap.has(site.id)) {
        setToastMessage('Bạn đã đánh giá địa điểm này rồi.');
        return;
      }
      setPhotoCaptureSite(site);
    },
    [visitedMap]
  );

  const handleFinishWalkAndCheckIn = useCallback(() => {
    if (!activeRoute) return;
    stopWalkSimulation();
    triggerHaptic('success');
    const targetSite = catalogSites.find(
      (s) => s.id === activeRoute.targetId
    );
    if (targetSite && !visitedMap.has(targetSite.id)) {
      setPhotoCaptureSite(targetSite);
    } else {
      setActiveRoute(null);
      setToastMessage(`Hoàn thành hành trình tới ${activeRoute.targetName}!`);
    }
  }, [activeRoute, catalogSites, stopWalkSimulation, visitedMap]);

  const handleSavePhotoCheckIn = useCallback(
    async (data: {
      photo: CapturedPhoto;
      userNote: string;
      userRating: number;
      walkingDurationSeconds: number;
      walkingDistanceMeters: number;
      imageBase64?: string | null;
      mimeType?: string;
      visionDetectedSiteId?: string | null;
      visionConfidence?: number | null;
    }) => {
      if (!photoCaptureSite) return;
      const routeCoords: [number, number][] = activeRoute?.coordinates || [
        userLocation,
        [photoCaptureSite.lat, photoCaptureSite.lng],
      ];
      const wasSimulated = usedSimulatedWalkRef.current;
      const checkInMode: TravelMode = activeRoute?.travelMode || travelMode;

      const updated = await upsertSiteVisitRecord(visitedRecords, {
        siteId: photoCaptureSite.id,
        siteName: photoCaptureSite.translations.vi.name,
        city: photoCaptureSite.city,
        coverImage: photoCaptureSite.coverImage,
        walkingDurationSeconds: data.walkingDurationSeconds,
        walkingDistanceMeters: data.walkingDistanceMeters,
        routeCoordinates: routeCoords,
        photo: data.photo,
        userNote: data.userNote,
        userRating: data.userRating,
        travelMode: checkInMode,
      });
      setVisitedRecords(updated);
      // Cập nhật live số sao & lượt đánh giá hiển thị bên ngoài của địa điểm
      setCatalogSites((prev) =>
        prev.map((s) => {
          if (s.id !== photoCaptureSite.id) return s;
          const prevCount = Number.isFinite(s.reviewCount) ? s.reviewCount : 0;
          const prevRating = Number.isFinite(s.rating) ? s.rating : 4.7;
          const nextCount = prevCount + 1;
          const nextRating = Number(
            ((prevRating * prevCount + data.userRating) / nextCount).toFixed(1)
          );
          return { ...s, rating: nextRating, reviewCount: nextCount };
        })
      );
      setActiveRoute(null);
      setActiveWalkSeconds(0);
      setHasStartedRouteMovement(false);
      usedSimulatedWalkRef.current = false;
      setPhotoCaptureSite(null);
      triggerHaptic('success');

      if (!authState.isAuthenticated) {
        setToastMessage(
          `Đã lưu ảnh & xếp hạng hành trình tại ${photoCaptureSite.translations.vi.name}.`
        );
        return;
      }

      const cloudRes = await syncCheckInToCloud({
        siteId: photoCaptureSite.id,
        checkinLat: data.photo.lat,
        checkinLng: data.photo.lng,
        walkingDurationSeconds: data.walkingDurationSeconds,
        walkingDistanceMeters: data.walkingDistanceMeters,
        routeCoordinates: routeCoords,
        userNote: data.userNote,
        userRating: data.userRating,
        isSimulated: wasSimulated,
        travelMode: checkInMode,
        visionVerifiedSiteId: data.visionDetectedSiteId ?? null,
        visionConfidence: data.visionConfidence ?? null,
      });

      if (cloudRes.ok) {
        const syncedList = await applyVerificationMetaToLocalRecord(
          updated,
          photoCaptureSite.id,
          {
            cloudJourneyId: cloudRes.data.journey.id,
            verificationStatus: cloudRes.data.verification.status,
            verificationScore: cloudRes.data.verification.score,
          }
        );
        setVisitedRecords(syncedList);

        if (data.imageBase64) {
          void uploadPhotoToCloud(cloudRes.data.journey.id, data.photo, {
            imageBase64: data.imageBase64,
            mimeType: data.mimeType,
            visionDetectedSiteId: data.visionDetectedSiteId,
            visionConfidence: data.visionConfidence,
          });
        }

        void fetchCurrentProfile().then((profRes) => {
          if (profRes.ok) {
            setAuthState({
              isAuthenticated: true,
              isGuest: false,
              profile: profRes.data,
            });
          }
        });

        const newBadges = cloudRes.data.newly_unlocked_badges || [];
        if (newBadges.length > 0) {
          const badgeTitles = newBadges.map((b) => b.title_vi).join(', ');
          setToastMessage(
            `Mở khóa huy hiệu mới: ${badgeTitles}! (${photoCaptureSite.translations.vi.name})`
          );
        } else if (cloudRes.data.verification.status === 'verified') {
          setToastMessage(
            `Đã đồng bộ & xác thực GPS (${Math.round(
              cloudRes.data.verification.score
            )}đ) tại ${photoCaptureSite.translations.vi.name}.`
          );
        } else if (cloudRes.data.verification.status === 'simulated') {
          setToastMessage(
            `Đã lưu nhật ký (Chế độ Mô phỏng) tại ${photoCaptureSite.translations.vi.name}.`
          );
        } else {
          setToastMessage(
            `Đã lưu hành trình tại ${photoCaptureSite.translations.vi.name} (cần kiểm tra tốc độ/GPS).`
          );
        }
      } else {
        setToastMessage(
          `Đã lưu cục bộ (Offline) tại ${photoCaptureSite.translations.vi.name}.`
        );
      }
    },
    [
      activeRoute,
      authState.isAuthenticated,
      photoCaptureSite,
      userLocation,
      visitedRecords,
    ]
  );

  const isAdminUser =
    authState.isAuthenticated &&
    (authState.profile?.role === 'admin' || authState.profile?.role === 'editor');
  const isAdminWorkspaceActive = isAdminUser && !adminPreviewAsUser;

  const handleRequestOpenSmartTour = useCallback(() => {
    setItineraryInitialSubTab('create');
    setAvatarSubModal('itinerary');
  }, []);

  // Proactive Weather Watch: check active saved tours against 7-day Open-Meteo forecast on app open / after saving
  useEffect(() => {
    if (!authState.isAuthenticated || smartTourVisible) return;
    let active = true;
    void (async () => {
      const plans = await loadSavedTourPlans();
      if (!active) return;

      const todayIso = new Date().toISOString().slice(0, 10);
      const upcomingActive = plans
        .filter((p) => p.status !== 'cancelled' && p.targetDate >= todayIso)
        .sort((a, b) => a.targetDate.localeCompare(b.targetDate));

      if (upcomingActive.length === 0) {
        setProactiveTourAlert(null);
        return;
      }

      // Use the saved tour's destination coordinates so remote travelers get accurate destination weather
      const anchorPlan = upcomingActive[0];
      const firstStop = anchorPlan.plan.stops[0];
      const destCoords: [number, number] =
        anchorPlan.originCoords ||
        (firstStop ? [firstStop.lat, firstStop.lng] : userLocation);
      const days = await fetchSevenDayForecast(destCoords[0], destCoords[1]);
      if (!active) return;

      let found: { savedPlan: SavedTourPlan; evaluation: TourWeatherEvaluation } | null = null;
      for (const saved of upcomingActive) {
        if (dismissedTourAlertIdsRef.current.has(saved.id)) continue;
        const dayForecast = days.find((d) => d.dateIso === saved.targetDate) || null;
        if (!dayForecast) continue;
        const ev = evaluateSavedTourWeather(saved, dayForecast, days, catalogSites);
        if (
          ev.actionRecommended === 'swap_indoor' ||
          ev.actionRecommended === 'cancel_or_reschedule'
        ) {
          found = { savedPlan: saved, evaluation: ev };
          break;
        }
      }

      setProactiveTourAlert(found);

      // Fire native Browser Notification once per affected plan if permission already granted
      if (
        found &&
        Platform.OS === 'web' &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted' &&
        !notifiedTourAlertIdsRef.current.has(found.savedPlan.id)
      ) {
        notifiedTourAlertIdsRef.current.add(found.savedPlan.id);
        try {
          new window.Notification(found.evaluation.headlineVi, {
            body: found.evaluation.detailVi,
          });
        } catch {
          // ignore browser notification restrictions
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [authState.isAuthenticated, smartTourVisible, userLocation, catalogSites]);

  const handleAuthSuccess = useCallback(
    (profile: UserProfile) => {
      setAuthState({
        isAuthenticated: true,
        isGuest: false,
        profile,
      });
      setAuthModalVisible(false);
      if (profile.role === 'admin') {
        setAdminPreviewAsUser(false);
        setPendingOpenSmartTour(false);
        setToastMessage(`Xin chào Quản trị viên ${profile.display_name}! Đã mở Admin Studio.`);
      } else if (profile.role === 'editor') {
        setAdminPreviewAsUser(false);
        setPendingOpenSmartTour(false);
        setToastMessage(`Xin chào Biên tập viên ${profile.display_name}! Đã mở Admin Studio.`);
      } else {
        setAdminPreviewAsUser(false);
        setToastMessage(`Xin chào ${profile.display_name}! Đã bật đồng bộ Cloud.`);
        if (pendingOpenSmartTour) {
          setPendingOpenSmartTour(false);
          setSmartTourVisible(true);
        }
      }
      triggerHaptic('success');
    },
    [pendingOpenSmartTour]
  );

  const handleLogout = useCallback(async () => {
    await logoutAccount();
    setAuthState({
      isAuthenticated: false,
      isGuest: true,
      profile: null,
    });
    setVisitedRecords([]);
    setProactiveTourAlert(null);
    setPendingOpenSmartTour(false);
    setAdminPreviewAsUser(false);
    setActiveTab('explore');
    setToastMessage('Đã chuyển về chế độ Khách (Offline).');
  }, []);

  const handleAdminUpsertSite = useCallback((nextSite: HeritageSite) => {
    void persistLocalSiteUpsert(nextSite);
    setCatalogSites((prev) => {
      const exists = prev.some((s) => s.id === nextSite.id);
      if (exists) {
        return prev.map((s) => (s.id === nextSite.id ? nextSite : s));
      }
      return [nextSite, ...prev];
    });
  }, []);

  const handleAdminDeleteSite = useCallback((siteId: string) => {
    void persistLocalSiteDelete(siteId);
    setCatalogSites((prev) => prev.filter((s) => s.id !== siteId));
    setSelectedSite((prev) => (prev?.id === siteId ? null : prev));
  }, []);

  const handleAdminUpsertRestaurant = useCallback(
    (siteId: string, nextRestaurant: NearbyRestaurant) => {
      setCatalogSites((prev) =>
        prev.map((site) => {
          if (site.id !== siteId) return site;
          const exists = site.nearbyRestaurants.some(
            (r) => r.id === nextRestaurant.id
          );
          const updatedSite: HeritageSite = {
            ...site,
            nearbyRestaurants: exists
              ? site.nearbyRestaurants.map((r) =>
                  r.id === nextRestaurant.id ? nextRestaurant : r
                )
              : [nextRestaurant, ...site.nearbyRestaurants],
          };
          void persistLocalSiteUpsert(updatedSite);
          return updatedSite;
        })
      );
    },
    []
  );

  const handleAdminDeleteRestaurant = useCallback(
    (siteId: string, restaurantId: string) => {
      setCatalogSites((prev) =>
        prev.map((site) => {
          if (site.id !== siteId) return site;
          const updatedSite: HeritageSite = {
            ...site,
            nearbyRestaurants: site.nearbyRestaurants.filter(
              (r) => r.id !== restaurantId
            ),
          };
          void persistLocalSiteUpsert(updatedSite);
          return updatedSite;
        })
      );
    },
    []
  );

  const handleSyncOfflineJourneys = useCallback(async () => {
    if (!authState.isAuthenticated || isSyncingCloud) return;
    setIsSyncingCloud(true);
    const res = await syncAllOfflineJourneys(visitedRecords);
    setIsSyncingCloud(false);

    if (res.ok) {
      let updatedList = visitedRecords;
      for (const j of res.data.journeys) {
        updatedList = await applyVerificationMetaToLocalRecord(
          updatedList,
          j.site_id,
          {
            cloudJourneyId: j.id,
            verificationStatus: j.verification_status,
            verificationScore: j.verification_score,
          }
        );
      }
      setVisitedRecords(updatedList);

      const profRes = await fetchCurrentProfile();
      if (profRes.ok) {
        setAuthState({
          isAuthenticated: true,
          isGuest: false,
          profile: profRes.data,
        });
      }

      const newBadges = res.data.newly_unlocked_badges || [];
      if (newBadges.length > 0) {
        setToastMessage(
          `Đã đồng bộ ${res.data.synced_count} hành trình & mở khóa: ${newBadges
            .map((b) => b.title_vi)
            .join(', ')}!`
        );
      } else {
        setToastMessage(
          `Đã đồng bộ ${res.data.synced_count} hành trình lên Cloud thành công.`
        );
      }
      triggerHaptic('success');
    } else {
      setToastMessage(res.error);
    }
  }, [authState.isAuthenticated, isSyncingCloud, visitedRecords]);

  const autoSyncAttemptedKeyRef = useRef<string>('');

  // Pre-warm bản đồ 3D ngầm cho chế độ Du khách (bỏ qua khi đang mở Admin Studio để tối ưu tốc độ tải)
  useEffect(() => {
    if (isAdminWorkspaceActive || isMapMounted) return;
    if (activeTab === 'map') {
      setIsMapMounted(true);
      return;
    }
    const timer = setTimeout(() => {
      setIsMapMounted(true);
    }, 650);
    return () => clearTimeout(timer);
  }, [activeTab, isAdminWorkspaceActive, isMapMounted]);

  const handleToggleFocusHcmcOnly = useCallback((next: boolean) => {
    setFocusHcmcOnly(next);
    triggerHaptic('selection');
    setToastMessage(
      next
        ? 'Đang tập trung TP.HCM · Đã làm mờ các tỉnh xung quanh.'
        : 'Đang mở bản đồ toàn lãnh thổ Việt Nam.'
    );
  }, []);

  const handleMoveUserLocation = useCallback(
    (lat: number, lng: number) => {
      stopWalkSimulation();
      if (minimized) handleCancelRoute();
      triggerHaptic('selection');
      setReference([lat, lng]);
      setActiveCityId('CUSTOM');
      setGpsStatus('Vị trí đã chọn');
    },
    [minimized, handleCancelRoute, stopWalkSimulation]
  );

  // Tự động đồng bộ ngầm các hành trình offline lên Cloud ngay khi người dùng đã đăng nhập
  useEffect(() => {
    if (!authState.isAuthenticated || isSyncingCloud) return;
    const unsyncedIds = visitedRecords
      .filter((r) => !r.cloudJourneyId)
      .map((r) => r.id)
      .sort()
      .join(',');
    if (!unsyncedIds) return;
    const key = `${authState.profile?.id || 'user'}|${unsyncedIds}`;
    if (autoSyncAttemptedKeyRef.current === key) return;
    autoSyncAttemptedKeyRef.current = key;
    void handleSyncOfflineJourneys();
  }, [
    authState.isAuthenticated,
    authState.profile?.id,
    isSyncingCloud,
    visitedRecords,
    handleSyncOfflineJourneys,
  ]);

  const handleOpenGlobalAiChat = useCallback(() => {
    returnDetailAfterAiChatRef.current = null;
    setAiChatContextSite(null);
    setAiChatVisible(true);
    triggerHaptic('light');
  }, []);

  const handleAskAiAboutSite = useCallback((site: HeritageSite) => {
    returnDetailAfterAiChatRef.current = site;
    setSelectedSite(null);
    setAiChatContextSite(site);
    setAiChatVisible(true);
    triggerHaptic('light');
  }, []);

  const handleOpenRecognizedSite = useCallback(
    (siteId: string) => {
      returnDetailAfterPhotoRef.current = null;
      const matched = catalogSites.find((s) => s.id === siteId);
      if (!matched) return;
      handleFocusSiteOnMap(matched, false);
      triggerHaptic('success');
    },
    [catalogSites, handleFocusSiteOnMap]
  );

  const handleCloseQuickAudio = useCallback(() => {
    try {
      speechService.stop();
    } catch {
      // Ignore audio stop errors
    }
    setQuickAudioSite(null);
  }, []);

  const activeFilterCount =
    (activeCityId !== 'ALL_HCM' ? 1 : 0) + (searchRadiusMeters > 0 ? 1 : 0);

  const activeSheetSite = useMemo(() => {
    if (!sheetSite) return null;
    return catalogSites.find((s) => s.id === sheetSite.id) || null;
  }, [catalogSites, sheetSite]);

  const sheetSiteMetrics = useMemo(() => {
    if (!activeSheetSite) return null;
    return (
      allSitesWithMetrics.find((i) => i.site.id === activeSheetSite.id) || null
    );
  }, [activeSheetSite, allSitesWithMetrics]);

  const photoCaptureMetrics = useMemo(() => {
    if (!photoCaptureSite) return null;
    return allSitesWithMetrics.find((i) => i.site.id === photoCaptureSite.id);
  }, [allSitesWithMetrics, photoCaptureSite]);

  const renderSiteItem = useCallback(
    ({
      item,
      index,
    }: {
      item: {
        site: HeritageSite;
        distanceMeters: number;
        estimatedWalkingSeconds: number;
      };
      index: number;
    }) => (
      <View
        style={
          exploreColumns > 1
            ? [
                styles.gridCell,
                { maxWidth: `${100 / exploreColumns}%` as unknown as number },
              ]
            : undefined
        }
      >
        <SiteCard
          site={item.site}
          index={index}
          distanceMeters={item.distanceMeters}
          estimatedWalkingSeconds={item.estimatedWalkingSeconds}
          selectedLanguage={selectedLanguage}
          visitedRecord={visitedMap.get(item.site.id)}
          isActiveRouteTarget={activeRoute?.targetId === item.site.id}
          isGridItem={exploreColumns > 1}
          onOpenDetail={setSelectedSite}
          onStartNavigation={handleStartNavigationToSite}
          onNavigateToRestaurant={handleNavigateToRestaurant}
          onOpenPhotoCapture={handleRequestPhotoCheckIn}
        />
      </View>
    ),
    [
      activeRoute?.targetId,
      exploreColumns,
      handleNavigateToRestaurant,
      handleRequestPhotoCheckIn,
      handleStartNavigationToSite,
      selectedLanguage,
      visitedMap,
    ]
  );

  // Top quán ăn & đồ uống gần vị trí hiện tại để hiển thị nổi bật ngay trong tab Khám phá
  const nearbyFeaturedRestaurants = useMemo(() => {
    if (isAdminWorkspaceActive) return [];
    const seen = new Set<string>();
    const list: Array<{
      restaurant: NearbyRestaurant;
      parentSite: HeritageSite;
      parentName: string;
      distanceMeters: number;
      walkingSeconds: number;
    }> = [];

    for (const { site } of nearbySitesWithMetrics.slice(0, 28)) {
      const parentName =
        (site.translations?.[selectedLanguage] || site.translations?.vi)?.name ||
        site.city;
      const eateries = Array.isArray(site.nearbyRestaurants)
        ? site.nearbyRestaurants
        : [];
      for (const res of eateries) {
        const key = `${res.name.trim().toLowerCase()}|${res.lat.toFixed(4)}|${res.lng.toFixed(4)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const dist = calculateDistanceMeters(
          userLocation[0],
          userLocation[1],
          res.lat,
          res.lng
        );
        list.push({
          restaurant: res,
          parentSite: site,
          parentName,
          distanceMeters: dist,
          walkingSeconds: estimateWalkingSeconds(dist),
        });
      }
    }

    return list
      .sort((a, b) => {
        const scoreA = a.distanceMeters - (a.restaurant.rating ?? 4.5) * 140;
        const scoreB = b.distanceMeters - (b.restaurant.rating ?? 4.5) * 140;
        return scoreA - scoreB;
      })
      .slice(0, 12);
  }, [isAdminWorkspaceActive, nearbySitesWithMetrics, selectedLanguage, userLocation]);

  const mapSites = useMemo(
    () => nearbySitesWithMetrics.map((i) => i.site),
    [nearbySitesWithMetrics]
  );

  const isWithinProximity =
    activeCityId === 'GPS' && !!closestSiteItem &&
    closestSiteItem.distanceMeters < PROXIMITY_TRIGGER_METERS;
  const isNearbyBannerVisible =
    !quickAudioSite &&
    !!closestSiteItem &&
    closestSiteItem.distanceMeters <= 300;

  const activeCityLabel =
    activeCityId === 'GPS'
      ? 'Vị trí của bạn'
      : activeCityId === 'ALL_HCM'
        ? 'Quận 1'
        : (
            CITY_PRESETS.find((c) => c.id === activeCityId)?.label || gpsStatus
          )
            .split('·')[0]
            .trim();

  const currentLangMeta =
    SUPPORTED_LANGUAGES.find((l) => l.code === selectedLanguage) ||
    SUPPORTED_LANGUAGES[0];

  // Clean Scrollable List Header: Editorial Exhibition Concierge Card + Segmented Switcher + Category Pills
  const exploreListHeader = (
    <View style={styles.listHeaderWrap}>
      {/* Editorial Exhibition Concierge Card */}
      <View
        style={[
          styles.conciergeBanner,
          isWideWeb && styles.conciergeBannerWide,
        ]}
      >
        <View style={styles.conciergeAccentBar} />
        <View style={styles.conciergeTextCol}>
          <View style={styles.conciergeEyebrowRow}>
            <View style={styles.goldTinyDot} />
            <Text style={styles.conciergeEyebrow}>
              TRỢ LÝ HÀNH TRÌNH · 5 NGÔN NGỮ
            </Text>
          </View>
          <Text style={styles.conciergeHeadline}>
            Lập lịch trình tham quan theo thời tiết hoặc hỏi đáp tư liệu di sản
          </Text>
        </View>

        <View
          style={[
            styles.conciergeActions,
            isWideWeb && styles.conciergeActionsWide,
          ]}
        >
          <EditorialArrowButton
            label="Lập lịch trình"
            tone="emerald"
            compact
            onPress={() => {
              handleRequestOpenSmartTour();
              triggerHaptic('light');
            }}
          />

          <TouchableOpacity
            activeOpacity={0.82}
            onPress={handleOpenGlobalAiChat}
            style={styles.conciergeSecondaryBtn}
          >
            <MessageSquareText
              size={14}
              color={COLORS.accentDeep}
              strokeWidth={2}
            />
            <Text style={styles.conciergeSecondaryText}>Hỏi trợ lý</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Clean Mode Switcher + Category Pills */}
      <View
        style={[
          styles.exploreControlsBar,
          isWideWeb && styles.exploreControlsBarWide,
        ]}
      >
        <View
          style={[
            styles.segmentedControl,
            isWideWeb && styles.segmentedControlWide,
          ]}
        >
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              setExploreSection('sites');
              triggerHaptic('selection');
            }}
            style={[
              styles.segBtn,
              exploreSection === 'sites' && styles.segBtnActive,
            ]}
          >
            <Landmark
              size={13}
              color={
                exploreSection === 'sites'
                  ? COLORS.accentDeep
                  : COLORS.inkSecondary
              }
              strokeWidth={2}
            />
            <Text
              style={[
                styles.segBtnText,
                exploreSection === 'sites' && styles.segBtnTextActive,
              ]}
            >
              Địa điểm ({nearbySitesWithMetrics.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              setExploreSection('dining');
              triggerHaptic('selection');
            }}
            style={[
              styles.segBtn,
              exploreSection === 'dining' && styles.segBtnActive,
            ]}
          >
            <Utensils
              size={13}
              color={
                exploreSection === 'dining'
                  ? COLORS.accentDeep
                  : COLORS.inkSecondary
              }
              strokeWidth={2}
            />
            <Text
              style={[
                styles.segBtnText,
                exploreSection === 'dining' && styles.segBtnTextActive,
              ]}
            >
              Ẩm thực ({nearbyFeaturedRestaurants.length})
            </Text>
          </TouchableOpacity>
        </View>

        {exploreSection === 'sites' && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryPillsRow}
          >
            {CATEGORY_FILTERS.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <TouchableOpacity
                  key={cat.id}
                  activeOpacity={0.78}
                  onPress={() => {
                    setSelectedCategory(cat.id);
                    triggerHaptic('selection');
                  }}
                  style={[
                    styles.catPill,
                    active && styles.catPillActive,
                  ]}
                >
                  {active && <View style={styles.catPillDot} />}
                  <Text
                    style={[
                      styles.catPillText,
                      active && styles.catPillTextActive,
                    ]}
                  >
                    {cat.label}
                  </Text>
                </TouchableOpacity>
              );
            })}

            {(activeFilterCount > 0 || selectedCategory !== 'all' || searchQuery.length > 0) && (
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  setActiveCityId('ALL_HCM');
                  setSearchRadiusMeters(0);
                  setSelectedCategory('all');
                  setSearchQuery('');
                  setGpsStatus('Quận 1');
                }}
                style={styles.quickResetPill}
              >
                <X size={12} color={COLORS.ink} strokeWidth={2.2} />
                <Text style={styles.quickResetPillText}>Đặt lại</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        )}
      </View>

      {/* Compact Proximity Banner (only shown when actually near a monument < 300m) */}
      {isNearbyBannerVisible && closestSiteItem && (
        <View
          style={[
            styles.proximityCard,
            isWithinProximity && styles.proximityCardHot,
          ]}
        >
          <View style={styles.proximityTextCol}>
            <Text style={styles.proximityEyebrow}>
              {isWithinProximity
                ? `Trong phạm vi < 150m · ${formatDistance(
                    closestSiteItem.distanceMeters
                  )}`
                : `Ngay gần bạn · ${formatDistance(
                    closestSiteItem.distanceMeters
                  )}`}
            </Text>
            <Text style={styles.proximityTitle} numberOfLines={1}>
              {(
                closestSiteItem.site.translations[selectedLanguage] ||
                closestSiteItem.site.translations.vi
              ).name}
            </Text>
          </View>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => setQuickAudioSite(closestSiteItem.site)}
            style={styles.proximityPlayBtn}
          >
            <Headphones size={14} color={COLORS.onAccent} strokeWidth={2.2} />
            <Text style={styles.proximityPlayText}>Nghe</Text>
          </TouchableOpacity>
        </View>
      )}

      {exploreSection === 'sites' &&
        selectedCategory === 'all' &&
        searchQuery.trim().length === 0 && (
          <RecommendedForYouSection
            variant="mobile"
            sites={catalogSites}
            userLocation={userLocation}
            visitedRecords={visitedRecords}
            language={selectedLanguage}
            weather={weather}
            onSelectSite={(site) => {
              setSelectedSiteInitialTab('overview');
              setSelectedSite(site);
            }}
            onNavigateToSite={handleStartNavigationToSite}
          />
        )}
    </View>
  );

  // Dedicated Admin Workspace Shell (tách biệt hoàn toàn giao diện & taskbar với Du khách, tải lười từng phân hệ)
  if (isAdminWorkspaceActive) {
    return (
      <View style={styles.adminShellRoot}>
        <StatusBar style="dark" />
        <Suspense
          fallback={
            <View style={styles.adminLoadingBox}>
              <ActivityIndicator size="small" color={COLORS.accent} />
              <Text style={styles.adminLoadingText}>
                Đang khởi động Admin Studio...
              </Text>
            </View>
          }
        >
          <LazyAdminWorkspaceShell
            sites={catalogSites}
            userLocation={userLocation}
            authState={authState}
            onUpsertSite={handleAdminUpsertSite}
            onDeleteSite={handleAdminDeleteSite}
            onUpsertRestaurant={handleAdminUpsertRestaurant}
            onDeleteRestaurant={handleAdminDeleteRestaurant}
            onOpenAuthModal={() => setAuthModalVisible(true)}
            onLogout={handleLogout}
            onEnterUserPreview={() => {
              setAdminPreviewAsUser(true);
              setShowWebHome(false);
              setActiveTab('map');
              setToastMessage('Đang xem ứng dụng bản đồ như Du khách.');
              triggerHaptic('selection');
            }}
            onNotify={(msg) => setToastMessage(msg)}
          />
        </Suspense>

        {toastMessage && (
          <View
            pointerEvents="none"
            style={[
              styles.toastWrap,
              { bottom: Math.max(insets.bottom, 8) + 70 },
            ]}
          >
            <View style={styles.toastPill}>
              <Check size={14} color={COLORS.visitedDot} strokeWidth={2.8} />
              <Text style={styles.toastText} numberOfLines={2}>
                {toastMessage}
              </Text>
            </View>
          </View>
        )}

        <AuthModal
          visible={authModalVisible}
          authState={authState}
          selectedLanguage={selectedLanguage}
          localJourneysCount={visitedRecords.length}
          isSyncing={isSyncingCloud}
          onClose={() => setAuthModalVisible(false)}
          onAuthSuccess={handleAuthSuccess}
          onLogout={handleLogout}
          onSyncOfflineJourneys={handleSyncOfflineJourneys}
          onOpenAdminDashboard={() => {
            setAuthModalVisible(false);
            setAdminPreviewAsUser(false);
          }}
        />
      </View>
    );
  }

  const safeTop = Math.max(insets.top, 8);
  const safeBottom = Math.max(insets.bottom, 8);
  const measuredSheetHeight =
    heritageSheetHeight > 0
      ? heritageSheetHeight
      : activeSheetSite
        ? 365
        : 84;
  const maxGpsBottomOffset = Math.max(
    safeBottom + 104,
    viewportHeight - (safeTop + 186) - 56
  );
  const gpsBottomOffset = isWideWeb
    ? 24
    : Math.min(maxGpsBottomOffset, safeBottom + 6 + measuredSheetHeight + 14);

  return (
    <TripContext.Provider value={tripContext}>
    <View style={styles.root}>
      <StatusBar style="dark" />

      {/* 100% Full-Screen Map Canvas (Default View on both Mobile & Web) */}
      <View style={{ flex: 1 }}>
        <MapExplorer
          isVisible={true}
          userLocation={minimized ? userLocation : simulation ?? userLocation}
          onCameraChange={rememberCamera}
          userHeading={userHeading}
          sites={mapSites}
          restaurants={mapRestaurants}
          focusedRestaurant={focusedRestaurant}
          setFocusedRestaurant={setFocusedRestaurant}
          onBack={goBack}
          selectedSiteId={
            (!minimized && activeRoute?.targetId) || (focusedRestaurant ? undefined : activeSheetSite?.id || selectedSite?.id)
          }
          visitedRecords={authState.isAuthenticated ? visitedRecords : guestVisits}
          selectedLanguage={selectedLanguage}
          activeRoute={minimized ? null : activeRoute}
          travelMode={travelMode}
          onChangeTravelMode={handleChangeTravelMode}
          isRoutingLoading={isRoutingLoading}
          activeWalkSeconds={activeWalkSeconds}
          isSimulatingWalk={isSimulatingWalk}
          searchRadiusMeters={filters.radius}
          radiusCenter={filters.area}
          focusHcmcOnly={focusHcmcOnly}
          onToggleFocusHcmcOnly={handleToggleFocusHcmcOnly}
          onSelectSite={(site) => {
            setSelectedSiteInitialTab('overview');
            setSelectedSite(site);
          }}
          onPinSelectSite={(site) => {
            if (routeVisible || selectedSite) return;
            setSheetSite(site);
            setProximityTriggeredSiteId(null);
          }}
          hideInternalSitePreview={true}
          externalFocusTarget={mapFocusTarget}
          showRestaurantsOverride={foodVisible}
          onToggleRestaurantsOverride={food => applyFilters({ ...filters, food, foodOnly: false,
            audio: false, unvisited: false }, preference)}
          topLeftOverlayOffset={isWideWeb ? 16 : safeTop + 106 + filterOffset}
          topLeftOverlayLeft={isWideWeb ? 436 : undefined}
          topRightOverlayOffset={isWideWeb ? 16 : safeTop + 106 + filterOffset}
          bottomRightOverlayOffset={gpsBottomOffset}
          onStartRouteToSite={handleStartNavigationToSite}
          onStartRouteToRestaurant={handleNavigateToRestaurant}
          onSimulateWalkAlongRoute={handleSimulateWalkAlongRoute}
          onFinishWalkAndCheckIn={handleFinishWalkAndCheckIn}
          onCancelRoute={() => {
            handleCancelRoute();
            clearMapSelection();
            if (selectedSite) closeDetail();
          }}
          onDetectRealGps={handleDetectRealGps}
          onMoveUserLocation={handleMoveUserLocation}
          weather={weather}
        />

        {/* Step 2: Google Maps–style Floating Search Bar + Autocomplete + Quick Filter Chips + Avatar */}
        {!routeVisible && (
          <MapSearchOverlay
            topInset={insets.top}
            isWideWeb={isWideWeb}
            searchQuery={searchQuery}
            searchFocused={searchFocused}
            onChangeSearchQuery={(value) => {
              clearMapSelection();
              setSearchQuery(value);
            }}
            onFocusChange={setSearchFocused}
            suggestions={suggestions}
            selectedLanguage={selectedLanguage}
            locationLabel={isLocatingGps ? 'Đang định vị…' : activeCityId === 'GPS' ? '' : activeCityId === 'ALL_HCM' ? 'Tham chiếu · Quận 1' : gpsStatus}
            searchArea={area ? () => {
              applyFilters({ ...filters, area }, preference);
              setArea(undefined);
            } : undefined}
            panel={{ filters, preference, apply: applyFilters, count: f => {
              const result = searchWith(f);
              return result.sites.length + result.restaurants.length;
            } }}
            onOpenSmartTour={() => {
              handleRequestOpenSmartTour();
              triggerHaptic('light');
            }}
            savedItinerariesCount={savedItinerariesCount}
            onSelectSite={(site) => handleFocusSiteOnMap(site, false)}
            onSelectRestaurant={previewRestaurant}
            authState={authState}
            visitedCount={visitedRecords.length}
            isGpsActive={activeCityId === 'GPS'}
            onOpenAvatarMenu={() => {
              setMenuPopoverVisible(true);
              triggerHaptic('selection');
            }}
          />
        )}

        {/* Step 3: "Nghe & Hiểu trong 1 chạm" Bottom Sheet / Left Card */}
        {!routeVisible && !focusedRestaurant && !searchFocused && (
          <MapHeritageSheet
            key={JSON.stringify(filters) + searchQuery}
            nearbyState={nearbyState}
            heading={filters.sort === 'rating' ? 'Đánh giá cao' : filters.sort === 'time' ? 'Thời gian dự kiến' :
              filters.area ? 'Quanh tâm bản đồ' : 'Gần điểm xuất phát'}
            topInset={Math.max(insets.top, 8) + filterOffset}
            noResults={!mapRestaurants.length && !nearbySitesWithMetrics.length}
            bottomInset={insets.bottom}
            isWideWeb={isWideWeb}
            site={activeSheetSite}
            siteDistanceMeters={sheetSiteMetrics?.distanceMeters ?? 0}
            isVisited={
              activeSheetSite ? visitedMap.has(activeSheetSite.id) : false
            }
            isGps={activeCityId === 'GPS'}
            isProximityTriggered={
              Boolean(activeSheetSite) &&
              proximityTriggeredSiteId === activeSheetSite?.id
            }
            nearbySites={nearbySitesWithMetrics}
            restaurants={mapRestaurants}
            onSelectFood={({ restaurant, parentSite }) => previewRestaurant(restaurant, parentSite)}
            visitedMap={visitedMap}
            selectedLanguage={selectedLanguage}
            onLanguageChange={setSelectedLanguage}
            onSelectSite={(site) => handleFocusSiteOnMap(site, false)}
            onCloseSite={() => {
              try {
                speechService.stop();
              } catch {
                // Ignore audio stop errors
              }
              setSheetSite(null);
              setProximityTriggeredSiteId(null);
            }}
            onStartNavigation={handleStartNavigationToSite}
            onAskAiAboutSite={handleAskAiAboutSite}
            onOpenPhotoCheckIn={handleRequestPhotoCheckIn}
            onOpenFullDetails={(site) => {
              setSelectedSiteInitialTab('overview');
              setSelectedSite(site);
            }}
            onOpenCameraVision={() => {
              const target =
                activeSheetSite ||
                closestSiteItem?.site ||
                catalogSites[0] ||
                null;
              if (target) setPhotoCaptureSite(target);
            }}
            onOpenGlobalAiChat={handleOpenGlobalAiChat}
            onSheetHeightChange={(nextHeight) => {
              setHeritageSheetHeight((prev) =>
                Math.abs(prev - nextHeight) >= 1 ? nextHeight : prev
              );
            }}
          />
        )}

        {minimized && activeRoute && !searchFocused && (
          <TouchableOpacity onPress={() => setMinimized(false)}
            style={{ position: 'absolute', top: safeTop + 110, alignSelf: 'center', zIndex: 35,
              backgroundColor: COLORS.accent, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 22, maxWidth: '82%' }}>
            <Text style={{ color: COLORS.onAccent, fontWeight: '600' }} numberOfLines={1}>
              Tiếp tục dẫn đường · {activeRoute.targetName}
            </Text>
          </TouchableOpacity>
        )}

        {/* Floating Quick Return Pill when Admin/Editor previews Guest Map */}
        {isAdminUser && adminPreviewAsUser && (
          <TouchableOpacity
            activeOpacity={0.88}
            onPress={() => {
              setAdminPreviewAsUser(false);
              triggerHaptic('selection');
            }}
            style={[
              styles.returnAdminPill,
              {
                bottom: isWideWeb ? 20 : safeBottom + 86,
              },
            ]}
            accessibilityLabel="Quay lại giao diện Admin Studio"
          >
            <ShieldCheck size={14} color={COLORS.onAccent} />
            <Text style={styles.returnAdminPillText}>
              Quay lại Admin Studio
            </Text>
          </TouchableOpacity>
        )}

        {/* Toast Notification */}
        {toastMessage && (
          <View
            pointerEvents="none"
            style={[
              styles.toastWrap,
              {
                bottom: isWideWeb ? 24 : safeBottom + 88,
              },
            ]}
          >
            <View style={styles.toastPill}>
              <Check size={14} color={COLORS.accent} strokeWidth={2.8} />
              <Text style={styles.toastText} numberOfLines={2}>
                {toastMessage}
              </Text>
            </View>
          </View>
        )}
      </View>

      {/* Itinerary / Journey & Badges / Leaderboard Modal (Apple Flat Sheet / Centered Dialog · 5 Languages) */}
      {(() => {
        const subModalCopy = {
          vi: { itinerary: 'Lịch trình', journey: 'Hành trình', ranking: 'Xếp hạng', close: 'Đóng' },
          en: { itinerary: 'Itineraries', journey: 'Journey', ranking: 'Leaderboard', close: 'Close' },
          fr: { itinerary: 'Itinéraires', journey: 'Parcours', ranking: 'Classement', close: 'Fermer' },
          zh: { itinerary: '多日行程', journey: '行程', ranking: '排行榜', close: '关闭' },
          ja: { itinerary: 'プラン', journey: '履歴', ranking: 'ランキング', close: '閉じる' },
        }[selectedLanguage];
        return (
          <Modal
            visible={avatarSubModal !== null}
            transparent={isWideWeb}
            animationType={isWideWeb ? 'fade' : 'slide'}
            presentationStyle={isWideWeb ? undefined : 'pageSheet'}
            onRequestClose={() => setAvatarSubModal(null)}
          >
            <View
              style={
                isWideWeb
                  ? {
                      flex: 1,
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
                    }
                  : {
                      flex: 1,
                      backgroundColor: COLORS.surface,
                      paddingTop: Platform.OS === 'web' ? 0 : safeTop,
                    }
              }
            >
              {isWideWeb && (
                <Pressable
                  style={StyleSheet.absoluteFill}
                  onPress={() => setAvatarSubModal(null)}
                  accessibilityLabel={subModalCopy.close}
                />
              )}
              <View
                style={
                  isWideWeb
                    ? {
                        width: '100%',
                        maxWidth: 560,
                        height: '86%',
                        maxHeight: 760,
                        borderRadius: 24,
                        backgroundColor: COLORS.surface,
                        borderWidth: 1,
                        borderColor: COLORS.border,
                        overflow: 'hidden',
                        ...SHADOWS.floating,
                      }
                    : { flex: 1, backgroundColor: COLORS.surface }
                }
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingHorizontal: 18,
                    paddingVertical: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: COLORS.hairline,
                    backgroundColor: COLORS.surface,
                    gap: 12,
                  }}
                >
                  <View
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      backgroundColor: COLORS.surfaceMuted,
                      borderRadius: 11,
                      padding: 3,
                      gap: 3,
                      maxWidth: 340,
                    }}
                  >
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => setAvatarSubModal('itinerary')}
                      style={{
                        flex: 1,
                        alignItems: 'center',
                        paddingVertical: 6.5,
                        borderRadius: 8.5,
                        backgroundColor:
                          avatarSubModal === 'itinerary'
                            ? COLORS.surface
                            : 'transparent',
                        ...(avatarSubModal === 'itinerary' ? SHADOWS.card : {}),
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12.5,
                          fontWeight:
                            avatarSubModal === 'itinerary' ? '700' : '600',
                          color:
                            avatarSubModal === 'itinerary'
                              ? COLORS.ink
                              : COLORS.inkMuted,
                        }}
                        numberOfLines={1}
                      >
                        {subModalCopy.itinerary}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => setAvatarSubModal('journey')}
                      style={{
                        flex: 1,
                        alignItems: 'center',
                        paddingVertical: 6.5,
                        borderRadius: 8.5,
                        backgroundColor:
                          avatarSubModal === 'journey'
                            ? COLORS.surface
                            : 'transparent',
                        ...(avatarSubModal === 'journey' ? SHADOWS.card : {}),
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight:
                            avatarSubModal === 'journey' ? '700' : '600',
                          color:
                            avatarSubModal === 'journey'
                              ? COLORS.ink
                              : COLORS.inkMuted,
                        }}
                        numberOfLines={1}
                      >
                        {subModalCopy.journey}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => setAvatarSubModal('ranking')}
                      style={{
                        flex: 1,
                        alignItems: 'center',
                        paddingVertical: 6.5,
                        borderRadius: 8.5,
                        backgroundColor:
                          avatarSubModal === 'ranking'
                            ? COLORS.surface
                            : 'transparent',
                        ...(avatarSubModal === 'ranking' ? SHADOWS.card : {}),
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight:
                            avatarSubModal === 'ranking' ? '700' : '600',
                          color:
                            avatarSubModal === 'ranking'
                              ? COLORS.ink
                              : COLORS.inkMuted,
                        }}
                        numberOfLines={1}
                      >
                        {subModalCopy.ranking}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={() => setAvatarSubModal(null)}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 16,
                      backgroundColor: COLORS.surfaceMuted,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    accessibilityLabel={subModalCopy.close}
                  >
                    <X size={16} color={COLORS.inkSecondary} strokeWidth={2.2} />
                  </TouchableOpacity>
                </View>

                <View style={{ flex: 1 }}>
                  {avatarSubModal === 'itinerary' ? (
                    <ItineraryTabView
                      userLocation={userLocation}
                      selectedLanguage={selectedLanguage}
                      visitedSiteIds={visitedRecords.map((r) => r.siteId)}
                      allSites={catalogSites}
                      weather={weather}
                      initialTravelMode={travelMode}
                      initialSubTab={itineraryInitialSubTab}
                      onStartNavigateStop={(site, mode) => {
                        setAvatarSubModal(null);
                        void handleStartNavigationToSite(site, mode);
                      }}
                      onCheckInStop={(site) => {
                        setAvatarSubModal(null);
                        if (Platform.OS === 'web') {
                          handleRequestPhotoCheckIn(site);
                        } else {
                          setTimeout(() => handleRequestPhotoCheckIn(site), 180);
                        }
                      }}
                      onSelectSite={(site) => {
                        setAvatarSubModal(null);
                        handleFocusSiteOnMap(site, false);
                      }}
                      onSavedCountChange={setSavedItinerariesCount}
                    />
                  ) : (
                    <JourneyAndRankingView
                      viewMode={avatarSubModal === 'ranking' ? 'ranking' : 'journey'}
                      records={authState.isAuthenticated ? visitedRecords : []}
                      allSites={catalogSites}
                      userLocation={userLocation}
                      selectedLanguage={selectedLanguage}
                      authState={authState}
                      isSyncing={isSyncingCloud}
                      onSelectSiteById={(siteId) => {
                        const target = catalogSites.find((s) => s.id === siteId);
                        if (target) {
                          setAvatarSubModal(null);
                          handleFocusSiteOnMap(target, false);
                        }
                      }}
                      onOpenReviewsForSite={(siteId) => {
                        const target = catalogSites.find((s) => s.id === siteId);
                        if (target) {
                          setAvatarSubModal(null);
                          setSelectedSiteInitialTab('reviews');
                          setSelectedSite(target);
                        }
                      }}
                      onOpenCaptureForSite={(siteId) => {
                        const target = catalogSites.find((s) => s.id === siteId);
                        if (target) {
                          setAvatarSubModal(null);
                          handleRequestPhotoCheckIn(target);
                        }
                      }}
                      onOpenAuthModal={() => {
                        setAvatarSubModal(null);
                        setAuthModalVisible(true);
                      }}
                    />
                  )}
                </View>
              </View>
            </View>
          </Modal>
        );
      })()}

      {/* Proactive Weather Alert Banner for Saved Tours (Web + Mobile) */}
      {proactiveTourAlert && authState.isAuthenticated && !smartTourVisible && (
        <View
          style={[
            styles.proactiveAlertWrap,
            Platform.OS === 'web' && styles.proactiveAlertWrapWeb,
            proactiveTourAlert.evaluation.actionRecommended === 'cancel_or_reschedule' &&
              styles.proactiveAlertStorm,
          ]}
        >
          <View style={styles.proactiveAlertTop}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text
                style={[
                  styles.proactiveAlertTitle,
                  proactiveTourAlert.evaluation.actionRecommended === 'cancel_or_reschedule' && {
                    color: COLORS.danger,
                  },
                ]}
              >
                {proactiveTourAlert.evaluation.headlineVi}
              </Text>
              <Text style={styles.proactiveAlertBody} numberOfLines={2}>
                {proactiveTourAlert.evaluation.detailVi}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                dismissedTourAlertIdsRef.current.add(proactiveTourAlert.savedPlan.id);
                setProactiveTourAlert(null);
              }}
              style={styles.proactiveAlertClose}
              accessibilityLabel="Đóng thông báo thời tiết lịch trình"
            >
              <X size={15} color={COLORS.inkSecondary} />
            </TouchableOpacity>
          </View>
          <View style={styles.proactiveAlertActions}>
            <TouchableOpacity
              onPress={() => {
                setProactiveTourAlert(null);
                setSmartTourVisible(true);
              }}
              style={styles.proactiveAlertCta}
              activeOpacity={0.85}
            >
              <Text style={styles.proactiveAlertCtaText}>
                {proactiveTourAlert.evaluation.actionRecommended === 'cancel_or_reschedule'
                  ? 'Xem & Hủy / Dời lịch'
                  : 'Xem & Đổi sang trong nhà'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Filter & Location Bottom Sheet */}
      <Modal
        visible={filterSheetVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setFilterSheetVisible(false)}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setFilterSheetVisible(false)}
          style={styles.sheetBackdrop}
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => {}}
            style={[
              styles.sheetCard,
              { paddingBottom: Math.max(insets.bottom, 16) + 8 },
            ]}
          >
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Khu vực & Bộ lọc</Text>
              <TouchableOpacity
                onPress={() => setFilterSheetVisible(false)}
                style={styles.sheetCloseBtn}
              >
                <X size={18} color={COLORS.inkSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              style={styles.sheetScroll}
            >
              {/* Real GPS Button */}
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => {
                  void handleDetectRealGps();
                  setFilterSheetVisible(false);
                }}
                style={styles.sheetGpsBtn}
              >
                <LocateFixed size={16} color={COLORS.gpsBlue} />
                <Text style={styles.sheetGpsBtnText}>
                  Dùng vị trí GPS thực tế của tôi
                </Text>
              </TouchableOpacity>

              {/* District Presets */}
              <Text style={styles.sheetSectionLabel}>Khu vực tại TP.HCM</Text>
              <View style={styles.sheetWrapGrid}>
                {CITY_PRESETS.map((city) => {
                  const active = activeCityId === city.id;
                  return (
                    <TouchableOpacity
                      key={city.id}
                      activeOpacity={0.8}
                      onPress={() => handleSelectCityPreset(city.id)}
                      style={[
                        styles.sheetChip,
                        active && styles.sheetChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.sheetChipText,
                          active && styles.sheetChipTextActive,
                        ]}
                      >
                        {city.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Radius Options */}
              <Text style={styles.sheetSectionLabel}>Bán kính tìm kiếm</Text>
              <View style={styles.sheetWrapGrid}>
                {RADIUS_OPTIONS.map((opt) => {
                  const active = searchRadiusMeters === opt.value;
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      activeOpacity={0.8}
                      onPress={() => {
                        setSearchRadiusMeters(opt.value);
                        triggerHaptic('selection');
                      }}
                      style={[
                        styles.sheetChip,
                        active && styles.sheetChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.sheetChipText,
                          active && styles.sheetChipTextActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Focus HCMC Map Mask Switch */}
              <View style={styles.sheetSwitchRow}>
                <View style={styles.sheetSwitchTextCol}>
                  <Text style={styles.sheetSwitchTitle}>
                    Chỉ tập trung bản đồ TP.HCM
                  </Text>
                  <Text style={styles.sheetSwitchSub}>
                    Làm mờ các tỉnh xung quanh (giới hạn toàn bản đồ trong lãnh thổ Việt Nam)
                  </Text>
                </View>
                <Switch
                  value={focusHcmcOnly}
                  onValueChange={(val) => {
                    setFocusHcmcOnly(val);
                    triggerHaptic('selection');
                  }}
                  trackColor={{
                    false: COLORS.borderStrong,
                    true: COLORS.accent,
                  }}
                  thumbColor={COLORS.white}
                />
              </View>
            </ScrollView>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setFilterSheetVisible(false)}
              style={styles.sheetApplyBtn}
            >
              <Text style={styles.sheetApplyText}>
                Xem {nearbySitesWithMetrics.length} di tích phù hợp
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Live Weather Detail Sheet (Apple Flat Sheet + Swipe-Down + 5 Languages) */}
      {(() => {
        const wCopy = {
          vi: {
            title: 'Thời tiết',
            feelsLike: 'Cảm giác',
            humidity: 'Độ ẩm',
            rain: 'Mưa',
            wind: 'Gió',
            planCta: 'Lập lịch trình theo thời tiết này',
            loading: 'Đang cập nhật thời tiết…',
            close: 'Đóng',
          },
          en: {
            title: 'Weather',
            feelsLike: 'Feels like',
            humidity: 'Humidity',
            rain: 'Rain',
            wind: 'Wind',
            planCta: 'Plan a tour for this weather',
            loading: 'Updating live weather…',
            close: 'Close',
          },
          fr: {
            title: 'Météo',
            feelsLike: 'Ressenti',
            humidity: 'Humidité',
            rain: 'Pluie',
            wind: 'Vent',
            planCta: 'Créer un itinéraire adapté',
            loading: 'Mise à jour météo…',
            close: 'Fermer',
          },
          zh: {
            title: '实时天气',
            feelsLike: '体感',
            humidity: '湿度',
            rain: '降雨',
            wind: '风速',
            planCta: '按当前天气规划行程',
            loading: '正在更新天气…',
            close: '关闭',
          },
          ja: {
            title: '天気',
            feelsLike: '体感',
            humidity: '湿度',
            rain: '降水',
            wind: '風速',
            planCta: 'この天気に合うルートを作成',
            loading: '天気を取得中…',
            close: '閉じる',
          },
        }[selectedLanguage];

        return (
          <Modal
            visible={weatherSheetVisible}
            transparent
            animationType={isWideWeb ? 'fade' : 'slide'}
            onRequestClose={() => setWeatherSheetVisible(false)}
          >
            <View
              style={{
                flex: 1,
                backgroundColor: 'rgba(15, 23, 20, 0.36)',
                justifyContent: isWideWeb ? 'center' : 'flex-end',
                alignItems: isWideWeb ? 'center' : 'stretch',
                padding: isWideWeb ? 20 : 0,
                ...(Platform.OS === 'web'
                  ? ({
                      backdropFilter: 'blur(8px)',
                      WebkitBackdropFilter: 'blur(8px)',
                    } as object)
                  : {}),
              }}
            >
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => setWeatherSheetVisible(false)}
                accessibilityLabel={wCopy.close}
              />

              <Animated.View
                style={[
                  {
                    backgroundColor: COLORS.surface,
                    width: '100%',
                    maxWidth: isWideWeb ? 420 : undefined,
                    borderRadius: isWideWeb ? 24 : 0,
                    borderTopLeftRadius: 24,
                    borderTopRightRadius: 24,
                    overflow: 'hidden',
                    paddingBottom: isWideWeb
                      ? 20
                      : Math.max(insets.bottom, 14) + 6,
                    ...SHADOWS.floating,
                  },
                  !isWideWeb && weatherSheetDrag.animatedSheetStyle,
                ]}
              >
                {!isWideWeb && (
                  <View
                    {...weatherSheetDrag.panHandlers}
                    style={[
                      { alignItems: 'center', paddingTop: 10, paddingBottom: 6 },
                      weatherSheetDrag.grabberWebStyle,
                    ]}
                    accessibilityRole="adjustable"
                    accessibilityLabel={wCopy.close}
                  >
                    <View style={styles.sheetHandle} />
                  </View>
                )}

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingHorizontal: 20,
                    paddingTop: isWideWeb ? 16 : 6,
                    paddingBottom: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: COLORS.hairline,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 17,
                      fontWeight: '700',
                      color: COLORS.ink,
                      letterSpacing: -0.3,
                    }}
                  >
                    {wCopy.title}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setWeatherSheetVisible(false)}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 16,
                      backgroundColor: COLORS.surfaceMuted,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    accessibilityLabel={wCopy.close}
                  >
                    <X size={16} color={COLORS.inkSecondary} strokeWidth={2.2} />
                  </TouchableOpacity>
                </View>

                <View style={{ paddingHorizontal: 20, paddingTop: 16, gap: 16 }}>
                  {weather ? (
                    <>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'flex-end',
                          justifyContent: 'space-between',
                        }}
                      >
                        <View style={{ gap: 2 }}>
                          <Text
                            style={{
                              fontSize: 38,
                              fontWeight: '800',
                              letterSpacing: -1.2,
                              color: COLORS.ink,
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {Math.round(weather.temperatureC)}°C
                          </Text>
                          <Text
                            style={{
                              fontSize: 13.5,
                              color: COLORS.inkSecondary,
                            }}
                          >
                            {selectedLanguage === 'vi'
                              ? `${weather.conditionLabelVi} · `
                              : ''}
                            {wCopy.feelsLike}{' '}
                            {Math.round(weather.apparentTemperatureC)}°C
                          </Text>
                        </View>
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '600',
                            color: COLORS.inkMuted,
                          }}
                        >
                          {activeCityLabel}
                        </Text>
                      </View>

                      {/* Flat 3-Column Metrics Strip */}
                      <View
                        style={{
                          flexDirection: 'row',
                          backgroundColor: COLORS.bg,
                          borderRadius: 16,
                          paddingVertical: 12,
                        }}
                      >
                        <View
                          style={{
                            flex: 1,
                            alignItems: 'center',
                            gap: 3,
                          }}
                        >
                          <Droplets size={15} color={COLORS.gpsBlue} />
                          <Text
                            style={{
                              fontSize: 14,
                              fontWeight: '700',
                              color: COLORS.ink,
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {weather.humidityPercent}%
                          </Text>
                          <Text style={{ fontSize: 11.5, color: COLORS.inkMuted }}>
                            {wCopy.humidity}
                          </Text>
                        </View>
                        <View
                          style={{
                            width: 1,
                            backgroundColor: COLORS.hairline,
                            marginVertical: 4,
                          }}
                        />
                        <View
                          style={{
                            flex: 1,
                            alignItems: 'center',
                            gap: 3,
                          }}
                        >
                          <Umbrella size={15} color={COLORS.accentDeep} />
                          <Text
                            style={{
                              fontSize: 14,
                              fontWeight: '700',
                              color: COLORS.ink,
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {weather.rainProbabilityPercent}%
                          </Text>
                          <Text style={{ fontSize: 11.5, color: COLORS.inkMuted }}>
                            {wCopy.rain}
                          </Text>
                        </View>
                        <View
                          style={{
                            width: 1,
                            backgroundColor: COLORS.hairline,
                            marginVertical: 4,
                          }}
                        />
                        <View
                          style={{
                            flex: 1,
                            alignItems: 'center',
                            gap: 3,
                          }}
                        >
                          <Wind size={15} color={COLORS.inkSecondary} />
                          <Text
                            style={{
                              fontSize: 14,
                              fontWeight: '700',
                              color: COLORS.ink,
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {weather.windSpeedKmh} km/h
                          </Text>
                          <Text style={{ fontSize: 11.5, color: COLORS.inkMuted }}>
                            {wCopy.wind}
                          </Text>
                        </View>
                      </View>

                      {weather.hourlyPreview.length > 0 && (
                        <View
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            gap: 6,
                          }}
                        >
                          {weather.hourlyPreview.map((slot, idx) => (
                            <View
                              key={`${slot.isoTime}-${idx}`}
                              style={{
                                flex: 1,
                                alignItems: 'center',
                                paddingVertical: 8,
                                borderRadius: 12,
                                backgroundColor: COLORS.bg,
                                gap: 3,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  color: COLORS.inkMuted,
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                {slot.hourLabel}
                              </Text>
                              <Text
                                style={{
                                  fontSize: 13.5,
                                  fontWeight: '700',
                                  color: COLORS.ink,
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                {slot.temperatureC}°
                              </Text>
                              <Text
                                style={{
                                  fontSize: 10.5,
                                  color: COLORS.accentDeep,
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                {slot.rainProbabilityPercent}%
                              </Text>
                            </View>
                          ))}
                        </View>
                      )}

                      {selectedLanguage === 'vi' &&
                        weather.aiTourAdvice?.headlineVi && (
                          <Text
                            style={{
                              fontSize: 13,
                              lineHeight: 19,
                              color: COLORS.inkSecondary,
                            }}
                          >
                            {weather.aiTourAdvice.headlineVi
                              .replace(/\bAI\s+ưu tiên\b/gi, 'Ưu tiên')
                              .replace(/\bAI\s+/gi, '')}
                          </Text>
                        )}

                      <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={() => {
                          setWeatherSheetVisible(false);
                          handleRequestOpenSmartTour();
                        }}
                        style={{
                          height: 46,
                          borderRadius: 14,
                          backgroundColor: COLORS.accent,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 14.5,
                            fontWeight: '700',
                            color: COLORS.onAccent,
                          }}
                        >
                          {wCopy.planCta}
                        </Text>
                      </TouchableOpacity>
                    </>
                  ) : (
                    <Text
                      style={{
                        fontSize: 13.5,
                        color: COLORS.inkMuted,
                        paddingVertical: 16,
                      }}
                    >
                      {wCopy.loading}
                    </Text>
                  )}
                </View>
              </Animated.View>
            </View>
          </Modal>
        );
      })()}

      {/* Step 4: Unified Top-Right Avatar Menu (Account · Journey · Badges · Ranking · Language · Weather · GPS) */}
      <AvatarMenuSheet
        visible={menuPopoverVisible}
        topInset={insets.top}
        isWideWeb={isWideWeb}
        authState={authState}
        isAdminPreviewMode={Boolean(isAdminUser && adminPreviewAsUser)}
        visitedCount={visitedRecords.length}
        savedItinerariesCount={savedItinerariesCount}
        totalSitesCount={catalogSites.length}
        selectedLanguage={selectedLanguage}
        onSelectLanguage={(lang) => {
          setSelectedLanguage(lang);
          triggerHaptic('selection');
        }}
        autoProximityAlert={autoAudioGuide}
        onToggleAutoProximityAlert={(next) => {
          setAutoAudioGuide(next);
          setToastMessage(
            next
              ? 'Đã bật tự mở thẻ di sản khi đến gần (< 150m).'
              : 'Đã tắt tự mở thẻ khi đến gần.'
          );
          triggerHaptic('selection');
        }}
        isLocatingGps={isLocatingGps}
        gpsStatusText={
          activeCityId === 'GPS'
            ? 'Đang hoạt động · Vị trí của bạn'
            : `Khu vực đang xem · ${activeCityLabel}`
        }
        weather={weather}
        onClose={() => setMenuPopoverVisible(false)}
        onOpenAuthModal={() => setAuthModalVisible(true)}
        onReturnToAdminStudio={() => {
          setAdminPreviewAsUser(false);
          triggerHaptic('selection');
        }}
        onOpenItineraryModal={() => {
          setItineraryInitialSubTab(savedItinerariesCount > 0 ? 'saved' : 'create');
          setAvatarSubModal('itinerary');
          triggerHaptic('selection');
        }}
        onOpenJourneyModal={() => {
          setAvatarSubModal('journey');
          triggerHaptic('selection');
        }}
        onOpenRankingModal={() => {
          setAvatarSubModal('ranking');
          triggerHaptic('selection');
        }}
        onOpenWeatherSheet={() => {
          setWeatherSheetVisible(true);
          triggerHaptic('selection');
        }}
        onRefreshGps={() => {
          void handleDetectRealGps();
        }}
      />

      {/* Heritage Detail Modal */}
      {selectedSite && (
        <HeritageDetailModal
          visible={!routeVisible && !focusedRestaurant}
          scrollOffset={detailOffset}
          onBack={goBack}
          onTabChange={tab => { detailOffset.current = 0; setSelectedSiteInitialTab(tab); }}
          site={
            catalogSites.find((s) => s.id === selectedSite.id) || selectedSite
          }
          visitedRecord={visitedMap.get(selectedSite.id)}
          currentUserId={authState.profile?.id ?? null}
          initialTab={selectedSiteInitialTab}
          userLocation={userLocation}
          selectedLanguage={selectedLanguage}
          onLanguageChange={setSelectedLanguage}
          onClose={closeDetail}
          onStartNavigation={handleStartNavigationToSite}
          onPreviewRestaurant={previewRestaurant}
          onNavigateToRestaurant={handleNavigateToRestaurant}
          onOpenPhotoCheckIn={(site) => {
            if (visitedMap.has(site.id)) {
              setToastMessage('Bạn đã đánh giá địa điểm này rồi.');
              return;
            }
            returnDetailAfterPhotoRef.current = site;
            setSelectedSite(null);
            setPhotoCaptureSite(site);
          }}
          onAskAiAboutSite={handleAskAiAboutSite}
        />
      )}

      {/* Photo Capture & Check-in Modal */}
      {photoCaptureSite && (
        <PhotoCaptureModal
          visible={true}
          site={photoCaptureSite}
          userLocation={userLocation}
          selectedLanguage={selectedLanguage}
          walkingDurationSeconds={
            activeWalkSeconds > 30
              ? activeWalkSeconds
              : photoCaptureMetrics?.estimatedWalkingSeconds || 600
          }
          walkingDistanceMeters={
            activeRoute?.totalDistanceMeters ||
            photoCaptureMetrics?.distanceMeters ||
            750
          }
          onClose={() => {
            setPhotoCaptureSite(null);
            if (returnDetailAfterPhotoRef.current) {
              const prevSite = returnDetailAfterPhotoRef.current;
              returnDetailAfterPhotoRef.current = null;
              setSelectedSite(prevSite);
            }
          }}
          onOpenRecognizedSite={handleOpenRecognizedSite}
          onSaveCheckIn={handleSavePhotoCheckIn}
        />
      )}

      {/* Smart AI 2-Opt Walking Tour Modal */}
      <SmartTourModal
        visible={smartTourVisible}
        userLocation={userLocation}
        selectedLanguage={selectedLanguage}
        visitedSiteIds={visitedRecords.map((r) => r.siteId)}
        allSites={catalogSites}
        weather={weather}
        initialTravelMode={travelMode}
        onClose={() => setSmartTourVisible(false)}
        onStartNavigateStop={handleStartNavigationToSite}
        onSelectSite={(site) => setSelectedSite(site)}
      />

      {/* Multilingual RAG AI Chat Modal */}
      <AiChatModal
        sites={catalogSites}
        visible={aiChatVisible}
        selectedLanguage={selectedLanguage}
        onLanguageChange={setSelectedLanguage}
        contextSite={aiChatContextSite}
        userLocation={userLocation}
        onClose={() => {
          setAiChatVisible(false);
          if (returnDetailAfterAiChatRef.current) {
            const prevSite = returnDetailAfterAiChatRef.current;
            returnDetailAfterAiChatRef.current = null;
            setSelectedSite(prevSite);
          }
        }}
        onOpenSiteById={(siteId) => {
          returnDetailAfterAiChatRef.current = null;
          const target = catalogSites.find((s) => s.id === siteId);
          if (target) setSelectedSite(target);
        }}
      />

      {/* Optional Account & Cloud Sync Modal */}
      <AuthModal
        visible={authModalVisible}
        authState={authState}
        selectedLanguage={selectedLanguage}
        localJourneysCount={visitedRecords.length}
        isSyncing={isSyncingCloud}
        onClose={() => setAuthModalVisible(false)}
        onAuthSuccess={handleAuthSuccess}
        onLogout={handleLogout}
        onSyncOfflineJourneys={handleSyncOfflineJourneys}
        onOpenAdminDashboard={() => {
          setAuthModalVisible(false);
          setAdminPreviewAsUser(false);
        }}
      />
    </View>
    </TripContext.Provider>
  );
}

export function App() {
  const [fontsLoaded, fontError] = useFonts(GUEST_FONT_FAMILY);

  if (!fontsLoaded && !fontError) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={COLORS.accent} accessibilityLabel="Đang tải giao diện" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <SmartHeritageAppContent />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  header: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: SPACING.lg,
    paddingBottom: 11,
    alignItems: 'center',
  },
  headerInner: {
    width: '100%',
    maxWidth: 1120,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  brandMark: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontFamily: SERIF_FONT,
    fontSize: 19,
    fontWeight: '700',
    color: COLORS.ink,
    letterSpacing: -0.3,
  },
  gpsDot: {
    width: 7,
    height: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerHomeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  headerHomeBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  headerWeatherBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  headerWeatherBtnRain: {
    backgroundColor: COLORS.gpsBlueSoft,
    borderColor: COLORS.border,
  },
  headerWeatherText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  headerMenuBtn: {
    width: 38,
    height: 38,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    position: 'relative',
  },
  headerMenuBtnWide: {
    width: 'auto',
    paddingHorizontal: 14,
  },
  headerMenuBtnOpen: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accentBorder,
  },
  headerMenuLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  headerMenuLabelOpen: {
    color: COLORS.accentDeep,
  },
  onlineDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 8,
    height: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    borderWidth: 1.5,
    borderColor: COLORS.surface,
  },
  mainBody: {
    flex: 1,
    position: 'relative',
  },
  tabContainer: {
    flex: 1,
    backgroundColor: COLORS.bg,
    zIndex: 2,
  },
  mapTabContainer: {
    flex: 1,
    position: 'relative',
    backgroundColor: COLORS.bg,
  },
  mapTabKeepAlive: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 5,
    backgroundColor: COLORS.bg,
    opacity: 1,
  },
  mapTabKeepAliveHidden: {
    opacity: 0,
    zIndex: -5,
  },
  stickySearchArea: {
    backgroundColor: COLORS.bg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    paddingTop: 10,
    paddingBottom: 10,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
  },
  searchFilterRow: {
    width: '100%',
    maxWidth: 1120,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    paddingHorizontal: 14,
    height: 44,
    ...SHADOWS.card,
  },
  searchPillFocused: {
    borderColor: COLORS.accent,
    borderWidth: 1.5,
    backgroundColor: COLORS.surfaceElevated,
  },
  searchOverlayBackdrop: {
    position: 'absolute',
    top: 64,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 35,
    backgroundColor: COLORS.overlayScrim,
  },
  searchDropdownAnchor: {
    position: 'absolute',
    top: 60,
    left: 0,
    right: 0,
    zIndex: 40,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
  },
  searchDropdownCard: {
    width: '100%',
    maxWidth: 1120,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    overflow: 'hidden',
    ...SHADOWS.floating,
  },
  searchDropdownHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: COLORS.bg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  searchDropdownHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  searchDropdownEyebrow: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  searchDropdownCloseText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkMuted,
  },
  searchDropdownScroll: {
    maxHeight: 340,
  },
  searchEmptyRow: {
    paddingHorizontal: 16,
    paddingVertical: 20,
    alignItems: 'center',
  },
  searchEmptyText: {
    fontSize: 12.5,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  searchGroupSection: {
    paddingVertical: 4,
  },
  searchGroupLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: COLORS.inkMuted,
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 4,
  },
  searchSuggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.surfaceMuted,
  },
  searchSuggestionThumb: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceMuted,
  },
  searchFoodIconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchSuggestionInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  searchSuggestionTitle: {
    fontFamily: SERIF_FONT,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  searchSuggestionSub: {
    fontSize: 11.5,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  searchFoodCtaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  searchFoodCtaText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: COLORS.ink,
    paddingVertical: 0,
  },
  areaChipBtn: {
    height: 44,
    maxWidth: 162,
    paddingHorizontal: 13,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    ...SHADOWS.card,
  },
  areaChipBtnActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accentBorder,
  },
  areaChipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
    flexShrink: 1,
  },
  areaChipTextActive: {
    color: COLORS.accentDeep,
  },
  listHeaderWrap: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 14,
    paddingBottom: 14,
    gap: 12,
  },
  conciergeBanner: {
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    paddingLeft: 20,
    gap: 12,
    ...SHADOWS.card,
  },
  conciergeAccentBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
    backgroundColor: COLORS.accent,
  },
  goldTinyDot: {
    width: 6,
    height: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.amberStar,
  },
  conciergeBannerWide: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingVertical: 16,
  },
  conciergeTextCol: {
    flex: 1,
    gap: 4,
  },
  conciergeEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  conciergeEyebrow: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.0,
    color: COLORS.inkMuted,
  },
  conciergeHeadline: {
    fontFamily: SERIF_FONT,
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 22,
    color: COLORS.ink,
  },
  conciergeActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  conciergeActionsWide: {
    flexShrink: 0,
  },
  conciergePrimaryBtn: {
    flex: 1,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  conciergePrimaryText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  conciergeSecondaryBtn: {
    height: 36,
    paddingHorizontal: 15,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  conciergeSecondaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  exploreControlsBar: {
    gap: 10,
  },
  exploreControlsBarWide: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  segmentedControl: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADII.pill,
    padding: 3.5,
    gap: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  segmentedControlWide: {
    width: 300,
    flexShrink: 0,
  },
  segBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8.5,
    borderRadius: RADII.pill,
  },
  segBtnActive: {
    backgroundColor: COLORS.surface,
    ...SHADOWS.card,
  },
  segBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  segBtnTextActive: {
    color: COLORS.accentDeep,
  },
  categoryPillsRow: {
    gap: 8,
    paddingRight: SPACING.sm,
    alignItems: 'center',
  },
  catPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catPillActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  catPillDot: {
    width: 6,
    height: 6,
    borderRadius: RADII.pill,
    backgroundColor: '#FFE082',
  },
  catPillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  catPillTextActive: {
    color: COLORS.onAccent,
    fontWeight: '700',
  },
  quickResetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: RADII.pill,
  },
  quickResetPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
  },
  gridRow: {
    paddingHorizontal: SPACING.lg,
    gap: 14,
    marginBottom: 14,
  },
  gridCell: {
    flex: 1,
  },
  listContentWide: {
    width: '100%',
    maxWidth: 1152,
    alignSelf: 'center',
  },
  diningFeedCardGrid: {
    flex: 1,
    marginHorizontal: 0,
    marginBottom: 0,
    justifyContent: 'space-between',
  },
  quickAudioInner: {
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
  },
  diningFeedCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginHorizontal: SPACING.lg,
    marginBottom: 12,
    padding: 12,
    gap: 10,
    ...SHADOWS.card,
  },
  diningFeedTop: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  diningFeedThumb: {
    width: 72,
    height: 72,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceMuted,
  },
  diningFeedInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  diningFeedTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  diningFeedName: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  diningFeedRatingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.amberBg,
    borderRadius: RADII.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  diningFeedRatingText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  diningFeedCuisine: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  diningFeedDish: {
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  diningFeedNearSite: {
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  diningFeedFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  diningFeedDistWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
  },
  diningFeedDistText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  diningFeedGoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.accent,
    borderRadius: RADII.pill,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  diningFeedGoText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  aiStripRow: {
    flexDirection: 'row',
    gap: 10,
  },
  aiCardPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 11,
    ...SHADOWS.card,
  },
  aiCardSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 11,
    ...SHADOWS.card,
  },
  aiIconCircleDark: {
    width: 32,
    height: 32,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiIconCircleAccent: {
    width: 32,
    height: 32,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiTextCol: {
    flex: 1,
    minWidth: 0,
  },
  aiCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  aiCardSub: {
    fontSize: 11,
    color: COLORS.inkMuted,
    marginTop: 1,
  },
  proximityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  proximityCardHot: {
    backgroundColor: COLORS.amberBg,
    borderColor: COLORS.amberBorder,
  },
  proximityTextCol: {
    flex: 1,
    minWidth: 0,
  },
  proximityEyebrow: {
    fontFamily: SERIF_FONT,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  proximityTitle: {
    fontFamily: SERIF_FONT,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
    marginTop: 2,
  },
  proximityPlayBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: RADII.pill,
  },
  proximityPlayText: {
    fontFamily: SERIF_FONT,
    color: COLORS.onAccent,
    fontSize: 12,
    fontWeight: '700',
  },
  sectionMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  sectionMetaText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  clearFilterText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  foodShowcaseWrap: {
    gap: 10,
  },
  foodShowcaseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  foodShowcaseTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1,
  },
  foodShowcaseIcon: {
    width: 30,
    height: 30,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  foodShowcaseTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  foodShowcaseSub: {
    fontSize: 11.5,
    color: COLORS.inkMuted,
    marginTop: 1,
  },
  foodShowcaseMapLink: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  foodShowcaseMapLinkText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  foodCarouselContent: {
    gap: 10,
    paddingRight: SPACING.md,
  },
  foodCarouselCard: {
    width: 248,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    gap: 9,
    ...SHADOWS.card,
  },
  foodCarouselTop: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  foodCarouselThumb: {
    width: 58,
    height: 58,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceMuted,
  },
  foodCarouselInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  foodCarouselNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  foodCarouselName: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  foodCarouselRatingLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  foodCarouselRating: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  foodCarouselDot: {
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  foodCarouselPrice: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.accentDeep,
    flexShrink: 1,
  },
  foodCarouselDish: {
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  foodCarouselFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  foodCarouselDistWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
    minWidth: 0,
  },
  foodCarouselDistText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  foodCarouselGoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.accent,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  foodCarouselGoText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.white,
  },
  quickAudioCard: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  mapQuickAudioOverlay: {
    position: 'absolute',
    top: SPACING.md,
    left: SPACING.md,
    right: SPACING.md,
    zIndex: 30,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    ...SHADOWS.floating,
  },
  quickAudioHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  quickAudioTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  quickAudioEyebrow: {
    fontFamily: SERIF_FONT,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: COLORS.accentDeep,
  },
  quickAudioCloseBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  quickAudioCloseText: {
    fontFamily: SERIF_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  listContent: {
    paddingBottom: SPACING.xxl + 8,
  },
  emptyBox: {
    padding: SPACING.xxl,
    alignItems: 'center',
    gap: SPACING.sm,
  },
  emptyTitle: {
    fontFamily: SERIF_FONT,
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.ink,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontFamily: SERIF_FONT,
    fontSize: 13,
    color: COLORS.inkMuted,
    textAlign: 'center',
    lineHeight: 19,
  },
  emptyResetBtn: {
    marginTop: SPACING.sm,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: RADII.pill,
  },
  emptyResetBtnText: {
    fontFamily: SERIF_FONT,
    color: COLORS.onAccent,
    fontSize: 13,
    fontWeight: '700',
  },
  toastWrap: {
    position: 'absolute',
    left: SPACING.lg,
    right: SPACING.lg,
    alignItems: 'center',
    zIndex: 50,
  },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: RADII.pill,
    paddingHorizontal: 16,
    paddingVertical: 10,
    maxWidth: 420,
    ...SHADOWS.floating,
  },
  toastText: {
    fontFamily: SERIF_FONT,
    color: COLORS.ink,
    fontSize: 12.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 10,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    position: 'relative',
  },
  tabActiveBar: {
    position: 'absolute',
    top: -10,
    width: 26,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
    backgroundColor: COLORS.accent,
  },
  tabIconBox: {
    position: 'relative',
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  tabLabelActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  routeActiveDot: {
    position: 'absolute',
    top: -2,
    right: -4,
    width: 8,
    height: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.amberStar,
    borderWidth: 1.5,
    borderColor: COLORS.surface,
  },
  journeyBadge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: COLORS.surface,
  },
  journeyBadgeText: {
    fontFamily: SERIF_FONT,
    color: COLORS.white,
    fontSize: 9,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  // Bottom Sheet Styles
  sheetBackdrop: {
    flex: 1,
    backgroundColor: COLORS.overlayScrim,
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: SPACING.xl,
    paddingTop: 10,
    maxHeight: '82%',
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.borderStrong,
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetTitle: {
    fontFamily: SERIF_FONT,
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.ink,
  },
  sheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: {
    maxHeight: 420,
  },
  sheetGpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.gpsBlueSoft,
    borderRadius: RADII.lg,
    paddingVertical: 12,
    marginBottom: 16,
  },
  sheetGpsBtnText: {
    fontFamily: SERIF_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.gpsBlue,
  },
  sheetSectionLabel: {
    fontFamily: SERIF_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
    marginTop: 4,
  },
  sheetWrapGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  sheetChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sheetChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  sheetChipText: {
    fontFamily: SERIF_FONT,
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  sheetChipTextActive: {
    color: COLORS.onAccent,
  },
  sheetSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    marginBottom: 8,
  },
  sheetSwitchTextCol: {
    flex: 1,
  },
  sheetSwitchTitle: {
    fontFamily: SERIF_FONT,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  sheetSwitchSub: {
    fontFamily: SERIF_FONT,
    fontSize: 12,
    color: COLORS.inkMuted,
    marginTop: 2,
  },
  sheetApplyBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.pill,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 8,
  },
  sheetApplyText: {
    fontFamily: SERIF_FONT,
    color: COLORS.onAccent,
    fontSize: 14,
    fontWeight: '700',
  },
  weatherSheetBody: {
    gap: 12,
  },
  weatherSheetTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  weatherSheetTemp: {
    fontSize: 32,
    fontWeight: '800',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.6,
  },
  weatherSheetCond: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
    marginTop: 2,
  },
  weatherSheetLoc: {
    fontSize: 12,
    color: COLORS.inkMuted,
    marginTop: 2,
  },
  weatherSheetLivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  weatherSheetLiveText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  weatherSheetMetrics: {
    flexDirection: 'row',
    gap: 8,
  },
  weatherSheetMetricBox: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 10,
    gap: 3,
  },
  weatherSheetMetricVal: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  weatherSheetMetricLbl: {
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  weatherSheetHourlyRow: {
    flexDirection: 'row',
    gap: 7,
  },
  weatherSheetHourlyCell: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.surfaceMuted,
    paddingVertical: 7,
    gap: 2,
  },
  weatherSheetHourlyTime: {
    fontSize: 10.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  weatherSheetHourlyTemp: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  weatherSheetHourlyRain: {
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  weatherSheetAdviceCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: COLORS.surfaceTint,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    padding: 11,
  },
  weatherSheetAdviceTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  weatherSheetAdviceDesc: {
    fontSize: 11.5,
    color: COLORS.inkSecondary,
    lineHeight: 16.5,
  },
  langList: {
    gap: 6,
  },
  langOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.bg,
  },
  langOptionRowActive: {
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  langOptionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  langCodeTag: {
    fontFamily: SERIF_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkMuted,
    width: 26,
  },
  langNativeLabel: {
    fontFamily: SERIF_FONT,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
  },
  // Floating ☰ Menu Popover Styles
  menuBackdrop: {
    flex: 1,
    backgroundColor: COLORS.overlayScrim,
    paddingHorizontal: SPACING.md,
    alignItems: 'flex-end',
  },
  menuPopoverCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHADOWS.floating,
  },
  menuPopoverCardWide: {
    marginRight: 12,
  },
  menuProfileBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 14,
    backgroundColor: COLORS.bg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  menuProfileLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  menuAvatarCircle: {
    width: 40,
    height: 40,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuAvatarCircleOnline: {
    backgroundColor: COLORS.visitedBg,
    borderColor: COLORS.visitedBorder,
  },
  menuProfileTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  menuProfileName: {
    fontFamily: SERIF_FONT,
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  menuProfileSub: {
    fontSize: 11.5,
    color: COLORS.inkSecondary,
  },
  menuAuthBtn: {
    height: 34,
    paddingHorizontal: 13,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuAuthBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  menuSettingsGroup: {
    paddingHorizontal: 14,
  },
  menuRowBlock: {
    paddingVertical: 12,
  },
  menuRowTouchable: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  menuRowInline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 12,
  },
  menuRowDivider: {
    height: 1,
    backgroundColor: COLORS.border,
  },
  menuRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  menuRowIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuRowTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  menuRowTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  menuRowSub: {
    fontSize: 11.5,
    color: COLORS.inkMuted,
  },
  menuLangList: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: 4,
  },
  menuLangOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADII.md,
  },
  menuLangOptionActive: {
    backgroundColor: COLORS.accentSoft,
  },
  menuLangOptionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  menuLangNative: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  menuLangNativeActive: {
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  menuLangCode: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  menuGpsRefreshBtn: {
    height: 30,
    paddingHorizontal: 11,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuGpsRefreshText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  menuFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: COLORS.bg,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  menuFooterLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  menuFooterText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  adminShellRoot: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  adminLoadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: COLORS.bg,
  },
  adminLoadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  returnAdminPill: {
    position: 'absolute',
    right: 16,
    zIndex: 35,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    ...SHADOWS.floating,
  },
  returnAdminPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  proactiveAlertWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    top: 84,
    zIndex: 80,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.accent,
    borderRadius: RADII.md,
    padding: 14,
    gap: 10,
    ...SHADOWS.floating,
  },
  proactiveAlertWrapWeb: {
    left: undefined,
    right: 24,
    top: 86,
    width: 400,
    maxWidth: '92%',
    borderRadius: 0,
  },
  proactiveAlertStorm: {
    borderColor: COLORS.danger,
    borderLeftColor: COLORS.danger,
    backgroundColor: COLORS.dangerBg,
  },
  proactiveAlertTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  proactiveAlertTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: COLORS.accentDeep,
  },
  proactiveAlertBody: {
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  proactiveAlertClose: {
    padding: 4,
  },
  proactiveAlertActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  proactiveAlertCta: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: COLORS.accent,
    borderRadius: Platform.OS === 'web' ? 0 : RADII.sm,
  },
  proactiveAlertCtaText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
});

export default App;
