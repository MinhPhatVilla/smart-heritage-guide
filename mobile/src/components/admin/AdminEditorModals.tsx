import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Globe2,
  ImagePlus,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Plus,
  Search,
  Square,
  Star,
  Trash2,
  Volume2,
  X,
} from 'lucide-react-native';
import {
  BestTimeSlot,
  BudgetTier,
  ExperienceTag,
  HeritageSite,
  MealSlot,
  NearbyRestaurant,
  OpeningPreset,
  SUPPORTED_LANGUAGES,
  SiteTourMeta,
  SpaceType,
  SupportedLanguage,
} from '../../types/heritage';
import {
  BEST_TIME_SLOT_OPTIONS,
  BUDGET_TIER_OPTIONS,
  EXPERIENCE_TAG_OPTIONS,
  GEO_ZONES,
  LEAF_GEO_ZONES,
  MEAL_SLOT_OPTIONS,
  OPENING_PRESET_OPTIONS,
  SPACE_TYPE_OPTIONS,
  VISIT_DURATION_PRESETS,
  inferRestaurantMealSlots,
  inferSiteTourMeta,
  resolveGeoZoneFromCoords,
} from '../../constants/tourTaxonomy';
import {
  AdminLocalizedTextDraft,
  AdminRestaurantFormInput,
  AdminSiteFormInput,
  GeocodedAddressResult,
  adminCreateRestaurant,
  adminCreateSite,
  adminDeleteRestaurant,
  adminDeleteSite,
  adminTranslateSiteContent,
  adminUpdateRestaurant,
  adminUpdateSite,
  buildHeritageSiteFromForm,
  buildLocalFallbackTranslations,
  buildRestaurantFromForm,
  countCompleteLanguages,
  createEmptyLocalizedDrafts,
  extractLocalizedDraftsFromSite,
  geocodeAddressVietnam,
  getLanguageCompleteness,
  slugifyVietnamese,
} from '../../services/adminService';
import { speechService } from '../../services/speechService';
import {
  AdminMapPickerModal,
  ExistingMapPoint,
  MapPickedLocation,
} from '../AdminMapPickerModal';
import {
  ADMIN_SANS_FONT,
  COLORS,
  RADII,
  SHADOWS,
  SPACING,
} from '../../theme';
import {
  AdminActivityItem,
  CATEGORY_OPTIONS,
  FlattenedRestaurant,
} from './adminTypes';

export type PendingAdminDelete =
  | { kind: 'site'; siteId: string; title: string }
  | { kind: 'restaurant'; siteId: string; restaurantId: string; title: string };

export interface AdminEditorModalsProps {
  siteModalOpen: boolean;
  editingSite: HeritageSite | null;
  restModalOpen: boolean;
  editingRestaurant: FlattenedRestaurant | null;
  presetRestaurantSiteId?: string | null;
  pendingDelete: PendingAdminDelete | null;
  sites: HeritageSite[];
  userLocation: [number, number];
  onCloseSiteModal: () => void;
  onCloseRestModal: () => void;
  onCloseDelete: () => void;
  onUpsertSite: (site: HeritageSite) => void;
  onDeleteSite: (siteId: string) => void;
  onUpsertRestaurant: (siteId: string, restaurant: NearbyRestaurant) => void;
  onDeleteRestaurant: (siteId: string, restaurantId: string) => void;
  onNotify: (message: string) => void;
  onRecordActivity: (
    item: Omit<AdminActivityItem, 'id' | 'timestamp'>
  ) => void;
}

const DEFAULT_SITE_COVER =
  'https://images.unsplash.com/photo-1583417319070-4a69db38a482?auto=format&fit=crop&w=1200&q=80';
const DEFAULT_DINING_COVER =
  'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80';
const NEW_SITE_DRAFT_STORAGE_KEY = 'shg_admin_new_site_draft_v1';

interface SavedNewSiteDraft {
  siteForm: AdminSiteFormInput;
  addressLookupQuery: string;
  sitePinnedAddress: string;
  activeLang: SupportedLanguage;
}

let inMemoryNewSiteDraft: SavedNewSiteDraft | null = null;

function hasMeaningfulSiteDraft(form: AdminSiteFormInput): boolean {
  const hasAnyTranslationText = SUPPORTED_LANGUAGES.some((m) => {
    const t = form.translations?.[m.code];
    return Boolean(
      t?.name?.trim() ||
        t?.shortSummary?.trim() ||
        t?.architecturalHighlightsText?.trim() ||
        t?.audioScriptText?.trim()
    );
  });
  return Boolean(
    hasAnyTranslationText ||
      form.address?.trim() ||
      (form.imageUrls && form.imageUrls.length > 0)
  );
}

const LANG_PLACEHOLDERS: Record<
  SupportedLanguage,
  {
    name: string;
    era: string;
    hours: string;
    summary: string;
    highlights: string;
    script: string;
  }
> = {
  vi: {
    name: 'VD: Bảo tàng Áo Dài TP.HCM',
    era: 'VD: Thế kỷ XIX – XX',
    hours: '07:30 – 17:30 Hàng ngày',
    summary: 'Mô tả ngắn gọn giá trị lịch sử và kiến trúc...',
    highlights: 'VD: Mái vòm gạch đỏ kiểu Roman\nHai tháp chuông cao 57,6 mét',
    script: 'Nhập nội dung thuyết minh âm thanh...',
  },
  en: {
    name: 'e.g. Ao Dai Museum Ho Chi Minh City',
    era: 'e.g. 19th – 20th Century',
    hours: '07:30 – 17:30 Daily',
    summary: 'Concise historical and architectural overview...',
    highlights: 'e.g. Neo-Romanesque red brick facade\nTwin 57.6m bell towers',
    script: 'Enter audio guide narration...',
  },
  fr: {
    name: "ex. Musée de l'Áo Dài de Hô Chi Minh-Ville",
    era: 'ex. XIXe – XXe siècle',
    hours: '07h30 – 17h30 Tous les jours',
    summary: 'Présentation historique et architecturale...',
    highlights: 'ex. Façade néo-romane en briques rouges\nClochers jumeaux de 57,6 m',
    script: 'Saisissez le texte de narration audio...',
  },
  zh: {
    name: '例如：胡志明市奥黛博物馆',
    era: '例如：19世纪 – 20世纪',
    hours: '07:30 – 17:30 每日开放',
    summary: '简明历史与建筑价值介绍...',
    highlights: '例如：红砖罗马风格穹顶\n57.6米双钟楼',
    script: '输入语音导览解说内容...',
  },
  ja: {
    name: '例：ホーチミン市アオザイ博物館',
    era: '例：19世紀〜20世紀',
    hours: '07:30 – 17:30 毎日',
    summary: '歴史と建築の特徴を簡潔に入力...',
    highlights: '例：赤レンガ造りのネオ・ロマネスク様式\n高さ57.6mの双塔',
    script: '音声ガイドの原稿を入力...',
  },
};

export const AdminEditorModals: React.FC<AdminEditorModalsProps> = ({
  siteModalOpen,
  editingSite,
  restModalOpen,
  editingRestaurant,
  presetRestaurantSiteId,
  pendingDelete,
  sites,
  userLocation,
  onCloseSiteModal,
  onCloseRestModal,
  onCloseDelete,
  onUpsertSite,
  onDeleteSite,
  onUpsertRestaurant,
  onDeleteRestaurant,
  onNotify,
  onRecordActivity,
}) => {
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [activeLang, setActiveLang] = useState<SupportedLanguage>('vi');
  const [langDropdownOpen, setLangDropdownOpen] = useState<boolean>(false);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [translateNotice, setTranslateNotice] = useState<string | null>(null);
  const [isPreviewSpeaking, setIsPreviewSpeaking] = useState<boolean>(false);
  const [mapPickerTarget, setMapPickerTarget] = useState<
    'site' | 'restaurant' | null
  >(null);
  const [parentSiteQuery, setParentSiteQuery] = useState<string>('');
  const [addressLookupQuery, setAddressLookupQuery] = useState<string>('');
  const [sitePinnedAddress, setSitePinnedAddress] = useState<string>('');
  const [isGeocodingSite, setIsGeocodingSite] = useState<boolean>(false);
  const [geocodeCandidates, setGeocodeCandidates] = useState<
    GeocodedAddressResult[]
  >([]);
  const [geocodeNotice, setGeocodeNotice] = useState<string | null>(null);
  const [restAddressQuery, setRestAddressQuery] = useState<string>('');
  const [restPinnedAddress, setRestPinnedAddress] = useState<string>('');
  const [isGeocodingRest, setIsGeocodingRest] = useState<boolean>(false);
  const [restGeocodeCandidates, setRestGeocodeCandidates] = useState<
    GeocodedAddressResult[]
  >([]);
  const [restGeocodeNotice, setRestGeocodeNotice] = useState<string | null>(
    null
  );
  const [newPhotoUrlInput, setNewPhotoUrlInput] = useState<string>('');

  const siteGeoAbortRef = useRef<AbortController | null>(null);
  const restGeoAbortRef = useRef<AbortController | null>(null);
  const latestUserLocationRef = useRef<[number, number]>(userLocation);
  const latestSitesRef = useRef<HeritageSite[]>(sites);
  const siteHydratedKeyRef = useRef<string | null>(null);
  const restHydratedKeyRef = useRef<string | null>(null);

  latestUserLocationRef.current = userLocation;
  latestSitesRef.current = sites;

  const [siteForm, setSiteForm] = useState<AdminSiteFormInput>({
    id: '',
    city: 'Quận 1 · TP.HCM',
    district: 'Quận 1',
    address: '',
    lat: Number(userLocation[0].toFixed(5)),
    lng: Number(userLocation[1].toFixed(5)),
    category: 'monument',
    ticketPrice: 'Miễn phí tham quan',
    coverImage: '',
    imageUrls: [],
    rating: 4.7,
    nationalSpecialMonument: false,
    unescoRecognized: false,
    translations: createEmptyLocalizedDrafts(),
  });

  const [restForm, setRestForm] = useState<AdminRestaurantFormInput>({
    siteId: sites[0]?.id || '',
    name: '',
    cuisine: 'Ẩm thực Việt Nam',
    specialtyDishesText: '',
    rating: 4.6,
    priceRange: '45.000đ – 120.000đ',
    lat: Number(userLocation[0].toFixed(5)),
    lng: Number(userLocation[1].toFixed(5)),
    address: '',
    openHours: '07:00 – 21:30',
    imageUrl: DEFAULT_DINING_COVER,
  });

  // Stop any TTS preview whenever modal closes or unmounts
  useEffect(() => {
    if (!siteModalOpen) {
      speechService.stop();
      setIsPreviewSpeaking(false);
      setTranslateNotice(null);
    }
    return () => {
      speechService.stop();
    };
  }, [siteModalOpen]);

  // Hydrate Site form ONLY when modal genuinely opens or editing target changes
  // (NEVER reset on background GPS userLocation ticks or browser tab switches!)
  useEffect(() => {
    if (!siteModalOpen) {
      siteHydratedKeyRef.current = null;
      return;
    }
    const targetKey = editingSite ? `edit:${editingSite.id}` : 'create';
    if (siteHydratedKeyRef.current === targetKey) return;
    siteHydratedKeyRef.current = targetKey;

    setLangDropdownOpen(false);
    setTranslateNotice(null);
    setGeocodeCandidates([]);
    setGeocodeNotice(null);
    setNewPhotoUrlInput('');

    if (editingSite) {
      setActiveLang('vi');
      const collectedImages: string[] = [];
      if (editingSite.coverImage?.trim()) {
        collectedImages.push(editingSite.coverImage.trim());
      }
      (editingSite.mediaGallery || []).forEach((m) => {
        if (
          m.type === 'image' &&
          m.url?.trim() &&
          !collectedImages.includes(m.url.trim())
        ) {
          collectedImages.push(m.url.trim());
        }
      });
      setAddressLookupQuery(editingSite.address || '');
      setSitePinnedAddress(editingSite.address || '');
      setSiteForm({
        id: editingSite.id,
        city: editingSite.city,
        district:
          editingSite.district ||
          editingSite.city.split('·')[0]?.trim() ||
          'Quận 1',
        address: editingSite.address || '',
        lat: editingSite.lat,
        lng: editingSite.lng,
        category: editingSite.category,
        ticketPrice: editingSite.ticketPrice,
        coverImage: editingSite.coverImage || collectedImages[0] || '',
        imageUrls: collectedImages,
        rating: editingSite.rating,
        nationalSpecialMonument: Boolean(editingSite.nationalSpecialMonument),
        unescoRecognized: Boolean(editingSite.unescoRecognized),
        translations: extractLocalizedDraftsFromSite(editingSite),
        tourMeta: editingSite.tourMeta
          ? { ...editingSite.tourMeta }
          : inferSiteTourMeta({
              siteId: editingSite.id,
              nameVi: editingSite.translations.vi.name,
              category: editingSite.category,
              city: editingSite.city,
              district:
                editingSite.district ||
                editingSite.city.split('·')[0]?.trim() ||
                'Quận 1',
              lat: editingSite.lat,
              lng: editingSite.lng,
              openingHours: editingSite.translations.vi.openingHours,
              ticketPrice: editingSite.ticketPrice,
            }),
      });
      return;
    }

    // Creating a new site: restore unsaved draft if present so switching tabs never loses work
    if (inMemoryNewSiteDraft && hasMeaningfulSiteDraft(inMemoryNewSiteDraft.siteForm)) {
      setSiteForm(inMemoryNewSiteDraft.siteForm);
      setAddressLookupQuery(inMemoryNewSiteDraft.addressLookupQuery);
      setSitePinnedAddress(inMemoryNewSiteDraft.sitePinnedAddress);
      setActiveLang(inMemoryNewSiteDraft.activeLang || 'vi');
      return;
    }

    const loc = latestUserLocationRef.current;
    const initLat = Number(loc[0].toFixed(5));
    const initLng = Number(loc[1].toFixed(5));
    setActiveLang('vi');
    setAddressLookupQuery('');
    setSitePinnedAddress('');
    setSiteForm({
      id: '',
      city: 'Quận 1 · TP.HCM',
      district: 'Quận 1',
      address: '',
      lat: initLat,
      lng: initLng,
      category: 'monument',
      ticketPrice: 'Miễn phí tham quan',
      coverImage: '',
      imageUrls: [],
      rating: 4.7,
      nationalSpecialMonument: false,
      unescoRecognized: false,
      translations: createEmptyLocalizedDrafts(),
      tourMeta: inferSiteTourMeta({
        siteId: 'new-site',
        nameVi: '',
        category: 'monument',
        city: 'Quận 1 · TP.HCM',
        district: 'Quận 1',
        lat: initLat,
        lng: initLng,
        openingHours: '07:30 – 17:00',
        ticketPrice: 'Miễn phí tham quan',
      }),
    });

    // Also hydrate persisted draft from AsyncStorage if memory was cleared (e.g. reload)
    let cancelled = false;
    void AsyncStorage.getItem(NEW_SITE_DRAFT_STORAGE_KEY)
      .then((raw) => {
        if (cancelled || !raw) return;
        const parsed = JSON.parse(raw) as SavedNewSiteDraft;
        if (parsed?.siteForm && hasMeaningfulSiteDraft(parsed.siteForm)) {
          inMemoryNewSiteDraft = parsed;
          setSiteForm(parsed.siteForm);
          setAddressLookupQuery(parsed.addressLookupQuery || '');
          setSitePinnedAddress(parsed.sitePinnedAddress || '');
          setActiveLang(parsed.activeLang || 'vi');
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [editingSite, siteModalOpen]);

  // Auto-persist in-progress "Thêm di tích mới" draft so switching tabs or reloading keeps input safe
  useEffect(() => {
    if (!siteModalOpen || editingSite) return;
    if (!hasMeaningfulSiteDraft(siteForm)) {
      inMemoryNewSiteDraft = null;
      return;
    }
    const payload: SavedNewSiteDraft = {
      siteForm,
      addressLookupQuery,
      sitePinnedAddress,
      activeLang,
    };
    inMemoryNewSiteDraft = payload;
    const timer = setTimeout(() => {
      void AsyncStorage.setItem(
        NEW_SITE_DRAFT_STORAGE_KEY,
        JSON.stringify(payload)
      ).catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [
    siteModalOpen,
    editingSite,
    siteForm,
    addressLookupQuery,
    sitePinnedAddress,
    activeLang,
  ]);

  const activeDraft = siteForm.translations[activeLang];
  const activeLangMeta = useMemo(
    () =>
      SUPPORTED_LANGUAGES.find((m) => m.code === activeLang) ||
      SUPPORTED_LANGUAGES[0],
    [activeLang]
  );
  const completeLangCount = useMemo(
    () => countCompleteLanguages(siteForm.translations),
    [siteForm.translations]
  );

  const updateActiveDraftField = (
    field: keyof AdminLocalizedTextDraft,
    value: string
  ) => {
    setSiteForm((prev) => {
      const nextTranslations = {
        ...prev.translations,
        [activeLang]: {
          ...prev.translations[activeLang],
          [field]: value,
        },
      };
      return {
        ...prev,
        id:
          !editingSite && activeLang === 'vi' && field === 'name'
            ? slugifyVietnamese(value)
            : prev.id,
        translations: nextTranslations,
      };
    });
  };

  const handleSelectLang = (lang: SupportedLanguage) => {
    setLangDropdownOpen(false);
    if (lang === activeLang) return;
    if (isPreviewSpeaking) {
      speechService.stop();
      setIsPreviewSpeaking(false);
    }
    setActiveLang(lang);
  };

  // Live Debounced Autocomplete cho địa chỉ Di tích (CHỈ ghim khi chọn!)
  useEffect(() => {
    if (!siteModalOpen) return;
    const q = addressLookupQuery.trim();
    if (q.length < 3 || (sitePinnedAddress && q === sitePinnedAddress)) {
      siteGeoAbortRef.current?.abort();
      setIsGeocodingSite(false);
      if (q.length < 3) {
        setGeocodeCandidates([]);
      }
      return;
    }

    const controller = new AbortController();
    siteGeoAbortRef.current?.abort();
    siteGeoAbortRef.current = controller;

    const timer = setTimeout(async () => {
      setIsGeocodingSite(true);
      setGeocodeNotice(null);
      const results = await geocodeAddressVietnam(
        q,
        controller.signal,
        latestUserLocationRef.current
      );
      if (controller.signal.aborted) return;
      setIsGeocodingSite(false);
      if (results.length === 0) {
        setGeocodeCandidates([]);
        setGeocodeNotice(
          'Chưa có gợi ý phù hợp. Thử nhập rõ số nhà, tên đường và quận.'
        );
      } else {
        setGeocodeCandidates(results.slice(0, 5));
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [addressLookupQuery, sitePinnedAddress, siteModalOpen]);

  // Live Debounced Autocomplete cho địa chỉ Quán ăn (CHỈ ghim khi chọn!)
  useEffect(() => {
    if (!restModalOpen) return;
    const q = restAddressQuery.trim();
    if (q.length < 3 || (restPinnedAddress && q === restPinnedAddress)) {
      restGeoAbortRef.current?.abort();
      setIsGeocodingRest(false);
      if (q.length < 3) {
        setRestGeocodeCandidates([]);
      }
      return;
    }

    const controller = new AbortController();
    restGeoAbortRef.current?.abort();
    restGeoAbortRef.current = controller;

    const timer = setTimeout(async () => {
      setIsGeocodingRest(true);
      setRestGeocodeNotice(null);
      const results = await geocodeAddressVietnam(
        q,
        controller.signal,
        latestUserLocationRef.current
      );
      if (controller.signal.aborted) return;
      setIsGeocodingRest(false);
      if (results.length === 0) {
        setRestGeocodeCandidates([]);
        setRestGeocodeNotice(
          'Chưa có gợi ý phù hợp. Thử nhập rõ số nhà, tên đường và quận.'
        );
      } else {
        setRestGeocodeCandidates(results.slice(0, 5));
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [restAddressQuery, restPinnedAddress, restModalOpen]);

  const resolveCurrentTourMeta = (form: AdminSiteFormInput): SiteTourMeta => {
    if (form.tourMeta) return form.tourMeta;
    return inferSiteTourMeta({
      siteId: form.id || 'new-site',
      nameVi: form.translations.vi.name || '',
      category: form.category,
      city: form.city,
      district: form.district,
      lat: Number(form.lat) || 10.7769,
      lng: Number(form.lng) || 106.6953,
      openingHours: form.translations.vi.openingHours,
      ticketPrice: form.ticketPrice,
    });
  };

  const activeTourMeta = useMemo(
    () => resolveCurrentTourMeta(siteForm),
    [siteForm]
  );

  const activeDestinationLabel = useMemo(() => {
    const dest = GEO_ZONES.find((z) => z.id === activeTourMeta.destinationId);
    return dest?.labelVi || 'TP. Hồ Chí Minh';
  }, [activeTourMeta.destinationId]);

  const updateTourMeta = (updater: (cur: SiteTourMeta) => SiteTourMeta) => {
    setSiteForm((prev) => ({
      ...prev,
      tourMeta: updater(resolveCurrentTourMeta(prev)),
    }));
  };

  const applyAutoGeoZone = (
    prev: AdminSiteFormInput,
    lat: number,
    lng: number,
    city: string,
    district: string
  ): SiteTourMeta => {
    const cur = resolveCurrentTourMeta(prev);
    const geo = resolveGeoZoneFromCoords(lat, lng, city, district);
    return {
      ...cur,
      destinationId: geo.destinationId,
      zoneId: geo.zoneId,
      zonePath: geo.zonePath,
      zoneLabelVi: geo.zoneLabelVi,
      accessType: geo.accessType,
    };
  };

  const handleSelectGeoZone = (zonePath: string) => {
    const node = GEO_ZONES.find((z) => z.path === zonePath || z.id === zonePath);
    if (!node) return;
    const destId =
      node.parentId || (node.level === 'destination' ? node.id : 'hcm');
    updateTourMeta((cur) => ({
      ...cur,
      destinationId: destId,
      zoneId: node.id,
      zonePath: node.path,
      zoneLabelVi: node.labelVi,
      accessType: node.accessType,
    }));
  };

  const handleToggleBestTimeSlot = (slot: BestTimeSlot) => {
    updateTourMeta((cur) => {
      const exists = cur.bestTimeSlots.includes(slot);
      const next = exists
        ? cur.bestTimeSlots.filter((s) => s !== slot)
        : [...cur.bestTimeSlots, slot];
      return {
        ...cur,
        bestTimeSlots: next.length > 0 ? next : [slot],
      };
    });
  };

  const handleToggleExperienceTag = (tag: ExperienceTag) => {
    updateTourMeta((cur) => {
      const exists = cur.experienceTags.includes(tag);
      const next = exists
        ? cur.experienceTags.filter((t) => t !== tag)
        : [...cur.experienceTags, tag];
      return {
        ...cur,
        experienceTags: next.length > 0 ? next : [tag],
      };
    });
  };

  const handleSelectOpeningPreset = (preset: OpeningPreset) => {
    const presetObj =
      OPENING_PRESET_OPTIONS.find((p) => p.id === preset) ||
      OPENING_PRESET_OPTIONS[0];
    updateTourMeta((cur) => ({
      ...cur,
      openingPreset: preset,
      openingWindows: presetObj.windows,
    }));
  };

  const handleToggleRestMealSlot = (slot: MealSlot) => {
    setRestForm((prev) => {
      const current = prev.mealSlots || ['lunch', 'dinner'];
      const exists = current.includes(slot);
      const next = exists
        ? current.filter((s) => s !== slot)
        : [...current, slot];
      return {
        ...prev,
        mealSlots: next.length > 0 ? next : [slot],
      };
    });
  };

  const applyGeocodedLocationToSite = (item: GeocodedAddressResult) => {
    Keyboard.dismiss();
    setSiteForm((prev) => {
      const nextCity = item.districtCity || prev.city;
      const nextDistrict = item.districtCity
        ? item.districtCity.split('·')[0].trim()
        : prev.district;
      return {
        ...prev,
        lat: item.lat,
        lng: item.lng,
        address: item.shortAddress || prev.address,
        city: nextCity,
        district: nextDistrict,
        tourMeta: applyAutoGeoZone(
          prev,
          item.lat,
          item.lng,
          nextCity,
          nextDistrict
        ),
      };
    });
    setSitePinnedAddress(item.shortAddress);
    setAddressLookupQuery(item.shortAddress);
    setGeocodeCandidates([]);
    setGeocodeNotice(null);
  };

  // Nhấn Enter hoặc nút Tìm chỉ làm mới danh sách gợi ý để Admin chọn (không tự ghim trước)
  const handleGeocodeSiteAddress = async () => {
    const q = addressLookupQuery.trim();
    if (q.length < 2) return;
    Keyboard.dismiss();
    siteGeoAbortRef.current?.abort();
    const controller = new AbortController();
    siteGeoAbortRef.current = controller;
    setIsGeocodingSite(true);
    setGeocodeNotice(null);
    const results = await geocodeAddressVietnam(
      q,
      controller.signal,
      latestUserLocationRef.current
    );
    if (controller.signal.aborted) return;
    setIsGeocodingSite(false);

    if (results.length === 0) {
      setGeocodeCandidates([]);
      setGeocodeNotice(
        'Chưa tìm thấy địa chỉ này. Hãy nhập rõ số nhà, tên đường và quận.'
      );
      return;
    }
    setGeocodeCandidates(results.slice(0, 5));
  };

  const applyGeocodedLocationToRest = (item: GeocodedAddressResult) => {
    Keyboard.dismiss();
    setRestForm((prev) => ({
      ...prev,
      lat: item.lat,
      lng: item.lng,
      address: item.shortAddress || prev.address,
    }));
    setRestPinnedAddress(item.shortAddress);
    setRestAddressQuery(item.shortAddress);
    setRestGeocodeCandidates([]);
    setRestGeocodeNotice(null);
  };

  const handleGeocodeRestAddress = async () => {
    const q = restAddressQuery.trim();
    if (q.length < 2) return;
    Keyboard.dismiss();
    restGeoAbortRef.current?.abort();
    const controller = new AbortController();
    restGeoAbortRef.current = controller;
    setIsGeocodingRest(true);
    setRestGeocodeNotice(null);
    const results = await geocodeAddressVietnam(
      q,
      controller.signal,
      latestUserLocationRef.current
    );
    if (controller.signal.aborted) return;
    setIsGeocodingRest(false);

    if (results.length === 0) {
      setRestGeocodeCandidates([]);
      setRestGeocodeNotice(
        'Chưa tìm thấy địa chỉ này. Hãy nhập rõ số nhà, tên đường và quận.'
      );
      return;
    }
    setRestGeocodeCandidates(results.slice(0, 5));
  };

  const handleAddSiteImageUrl = () => {
    const trimmed = newPhotoUrlInput.trim();
    if (!trimmed) return;
    setSiteForm((prev) => {
      const current = prev.imageUrls || [];
      if (current.includes(trimmed)) return prev;
      const nextUrls = [...current, trimmed];
      return {
        ...prev,
        imageUrls: nextUrls,
        coverImage: prev.coverImage.trim() ? prev.coverImage : trimmed,
      };
    });
    setNewPhotoUrlInput('');
  };

  const handlePickSiteImagesFromDevice = async () => {
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(
            'Chưa có quyền thư viện ảnh',
            'Vui lòng cấp quyền truy cập Thư viện ảnh trong Cài đặt.'
          );
          return;
        }
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        quality: 0.78,
        base64: Platform.OS === 'web',
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const addedUrls: string[] = [];
      for (const asset of result.assets) {
        const mime = asset.mimeType || 'image/jpeg';
        if (Platform.OS === 'web' && asset.base64) {
          addedUrls.push(`data:${mime};base64,${asset.base64}`);
        } else if (asset.uri) {
          addedUrls.push(asset.uri);
        }
      }

      if (addedUrls.length === 0) return;

      setSiteForm((prev) => {
        const merged = [...(prev.imageUrls || [])];
        for (const u of addedUrls) {
          if (!merged.includes(u)) merged.push(u);
        }
        return {
          ...prev,
          imageUrls: merged,
          coverImage: prev.coverImage.trim() ? prev.coverImage : merged[0] || '',
        };
      });
    } catch {
      Alert.alert('Lỗi chọn ảnh', 'Không thể mở thư viện ảnh. Vui lòng thử lại.');
    }
  };

  const handleSetPrimarySitePhoto = (url: string) => {
    setSiteForm((prev) => ({
      ...prev,
      coverImage: url,
    }));
  };

  const handleRemoveSitePhoto = (url: string) => {
    setSiteForm((prev) => {
      const nextUrls = (prev.imageUrls || []).filter((item) => item !== url);
      const nextCover =
        prev.coverImage === url ? nextUrls[0] || '' : prev.coverImage;
      return {
        ...prev,
        imageUrls: nextUrls,
        coverImage: nextCover,
      };
    });
  };

  const handleTogglePreviewTts = () => {
    if (isPreviewSpeaking) {
      speechService.stop();
      setIsPreviewSpeaking(false);
      return;
    }
    const scriptLines = activeDraft.audioScriptText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const segments =
      scriptLines.length > 0
        ? scriptLines
        : [activeDraft.shortSummary.trim(), activeDraft.name.trim()].filter(
            Boolean
          );

    if (segments.length === 0) {
      Alert.alert(
        'Chưa có nội dung để đọc',
        `Vui lòng nhập kịch bản thuyết minh hoặc mô tả cho ngôn ngữ ${activeLangMeta.nativeLabel}.`
      );
      return;
    }

    setIsPreviewSpeaking(true);
    speechService.speakScript(segments, activeLang, 1.0, 0, {
      onStateChange: (st) => {
        if (st === 'idle') setIsPreviewSpeaking(false);
      },
      onEnd: () => setIsPreviewSpeaking(false),
      onError: () => setIsPreviewSpeaking(false),
    });
  };

  const handleAutoTranslateAll = async () => {
    const srcDraft = siteForm.translations[activeLang];
    if (!srcDraft.name.trim()) {
      Alert.alert(
        'Thiếu văn bản gốc',
        `Vui lòng nhập ít nhất Tên di tích cho ngôn ngữ ${activeLangMeta.nativeLabel} trước khi dịch tự động.`
      );
      return;
    }

    setIsTranslating(true);
    setTranslateNotice(null);

    const targetLangs = SUPPORTED_LANGUAGES.map((m) => m.code).filter(
      (code) => code !== activeLang
    );

    const apiRes = await adminTranslateSiteContent({
      sourceLanguage: activeLang,
      sourceDraft: srcDraft,
      targetLanguages: targetLangs,
      city: siteForm.city,
      address: siteForm.address,
    });

    if (apiRes.ok && apiRes.data?.translations) {
      const incoming = apiRes.data.translations;
      setSiteForm((prev) => {
        const merged = { ...prev.translations };
        for (const lang of targetLangs) {
          const loc = incoming[lang];
          if (!loc) continue;
          merged[lang] = {
            name: loc.name || prev.translations[lang].name,
            shortSummary: loc.shortSummary || prev.translations[lang].shortSummary,
            historicalEra:
              loc.historicalEra || prev.translations[lang].historicalEra,
            openingHours:
              loc.openingHours || prev.translations[lang].openingHours,
            architecturalHighlightsText: (
              loc.architecturalHighlights || []
            ).join('\n'),
            audioScriptText: (loc.audioScript || []).join('\n'),
          };
        }
        return { ...prev, translations: merged };
      });
      setTranslateNotice(
        apiRes.data.mode === 'gemini'
          ? `Đã dịch tự động bằng Gemini AI từ ${activeLang.toUpperCase()} sang 4 ngôn ngữ còn lại.`
          : apiRes.data.note ||
              'Đã tạo bản nháp đa ngôn ngữ chuẩn hóa — hãy chuyển tab ngôn ngữ để rà soát.'
      );
    } else {
      // Offline / Local Demo fallback so Admin always gets 5-language drafts immediately
      const localDrafts = buildLocalFallbackTranslations(
        activeLang,
        srcDraft,
        siteForm.city,
        siteForm.address,
        targetLangs
      );
      setSiteForm((prev) => {
        const merged = { ...prev.translations };
        for (const lang of targetLangs) {
          const item = localDrafts[lang];
          if (item) {
            merged[lang] = item;
          }
        }
        return { ...prev, translations: merged };
      });
      setTranslateNotice(
        'Backend AI chưa sẵn sàng — đã khởi tạo bản nháp 4 ngôn ngữ cục bộ để bạn chỉnh sửa nhanh.'
      );
    }

    setIsTranslating(false);
  };

  const handleCopyFromVietnamese = () => {
    if (activeLang === 'vi') return;
    const vi = siteForm.translations.vi;
    if (!vi.name.trim() && !vi.shortSummary.trim()) {
      Alert.alert(
        'Chưa có nội dung Tiếng Việt',
        'Vui lòng nhập nội dung Tiếng Việt trước để sao chép khung sang ngôn ngữ này.'
      );
      return;
    }
    const localDraft = buildLocalFallbackTranslations(
      'vi',
      vi,
      siteForm.city,
      siteForm.address,
      [activeLang]
    )[activeLang];
    if (!localDraft) return;
    setSiteForm((prev) => ({
      ...prev,
      translations: {
        ...prev.translations,
        [activeLang]: localDraft,
      },
    }));
    setTranslateNotice(
      `Đã sao chép khung dữ liệu từ Tiếng Việt sang ${activeLangMeta.nativeLabel}.`
    );
  };

  // Hydrate Restaurant form ONLY when modal genuinely opens or editing target changes
  useEffect(() => {
    if (!restModalOpen) {
      restHydratedKeyRef.current = null;
      return;
    }
    const targetKey = editingRestaurant
      ? `edit:${editingRestaurant.restaurant.id}`
      : `create:${presetRestaurantSiteId || ''}`;
    if (restHydratedKeyRef.current === targetKey) return;
    restHydratedKeyRef.current = targetKey;

    setParentSiteQuery('');
    if (editingRestaurant) {
      const inferredSlots =
        editingRestaurant.restaurant.mealSlots &&
        editingRestaurant.restaurant.mealSlots.length > 0
          ? editingRestaurant.restaurant.mealSlots
          : inferRestaurantMealSlots(
              editingRestaurant.restaurant.name,
              editingRestaurant.restaurant.cuisine
            );
      setRestForm({
        id: editingRestaurant.restaurant.id,
        siteId: editingRestaurant.siteId,
        name: editingRestaurant.restaurant.name,
        cuisine: editingRestaurant.restaurant.cuisine,
        specialtyDishesText:
          editingRestaurant.restaurant.specialtyDishes.join(', '),
        rating: editingRestaurant.restaurant.rating,
        priceRange: editingRestaurant.restaurant.priceRange,
        lat: editingRestaurant.restaurant.lat,
        lng: editingRestaurant.restaurant.lng,
        address: editingRestaurant.restaurant.address,
        openHours: editingRestaurant.restaurant.openHours,
        imageUrl: editingRestaurant.restaurant.imageUrl,
        mealSlots: inferredSlots,
      });
      setRestAddressQuery(editingRestaurant.restaurant.address || '');
      setRestPinnedAddress(editingRestaurant.restaurant.address || '');
      setRestGeocodeCandidates([]);
      setRestGeocodeNotice(null);
    } else {
      const currentSites = latestSitesRef.current;
      const loc = latestUserLocationRef.current;
      const targetSite =
        (presetRestaurantSiteId
          ? currentSites.find((s) => s.id === presetRestaurantSiteId)
          : null) || currentSites[0];
      const defaultRestAddress = targetSite?.city || 'Quận 1, TP.HCM';
      setRestForm({
        siteId: targetSite?.id || '',
        name: '',
        cuisine: 'Ẩm thực Việt Nam',
        specialtyDishesText: 'Phở bò, Cơm tấm, Cà phê sữa đá',
        rating: 4.6,
        priceRange: '45.000đ – 120.000đ',
        lat: Number((targetSite?.lat ?? loc[0]).toFixed(5)),
        lng: Number((targetSite?.lng ?? loc[1]).toFixed(5)),
        address: defaultRestAddress,
        openHours: '07:00 – 21:30',
        imageUrl: DEFAULT_DINING_COVER,
        mealSlots: ['breakfast', 'lunch', 'dinner'],
      });
      setRestAddressQuery('');
      setRestPinnedAddress('');
      setRestGeocodeCandidates([]);
      setRestGeocodeNotice(null);
    }
  }, [editingRestaurant, presetRestaurantSiteId, restModalOpen]);

  const existingMapPoints = useMemo<ExistingMapPoint[]>(
    () =>
      mapPickerTarget
        ? sites.map((s) => ({
            id: s.id,
            name: s.translations.vi.name,
            lat: s.lat,
            lng: s.lng,
          }))
        : [],
    [mapPickerTarget, sites]
  );

  const filteredParentSites = useMemo(() => {
    const q = parentSiteQuery.trim().toLowerCase();
    if (!q) {
      // Đưa site đang chọn lên đầu để dễ thấy, giới hạn 18 mục để render tức thì
      const selected = sites.find((s) => s.id === restForm.siteId);
      const others = sites.filter((s) => s.id !== restForm.siteId).slice(0, 17);
      return selected ? [selected, ...others] : others;
    }
    return sites
      .filter(
        (s) =>
          s.translations.vi.name.toLowerCase().includes(q) ||
          s.city.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [parentSiteQuery, restForm.siteId, sites]);

  const handleConfirmMapPick = (picked: MapPickedLocation) => {
    const lat = Number(picked.lat.toFixed(6));
    const lng = Number(picked.lng.toFixed(6));
    if (mapPickerTarget === 'site') {
      setSiteForm((prev) => {
        const nextCity = picked.suggestedCity || prev.city;
        const nextDistrict = picked.suggestedCity
          ? picked.suggestedCity.split('·')[0].trim()
          : prev.district;
        return {
          ...prev,
          lat,
          lng,
          address: picked.suggestedPlaceName || prev.address,
          city: nextCity,
          district: nextDistrict,
          tourMeta: applyAutoGeoZone(prev, lat, lng, nextCity, nextDistrict),
        };
      });
      if (picked.suggestedPlaceName) {
        setSitePinnedAddress(picked.suggestedPlaceName);
        setAddressLookupQuery(picked.suggestedPlaceName);
        setGeocodeCandidates([]);
        setGeocodeNotice(null);
      }
    } else if (mapPickerTarget === 'restaurant') {
      setRestForm((prev) => ({
        ...prev,
        lat,
        lng,
        address: picked.suggestedPlaceName || prev.address,
      }));
      if (picked.suggestedPlaceName) {
        setRestPinnedAddress(picked.suggestedPlaceName);
        setRestAddressQuery(picked.suggestedPlaceName);
        setRestGeocodeCandidates([]);
        setRestGeocodeNotice(null);
      }
    }
    setMapPickerTarget(null);
  };

  const handleSaveSite = async () => {
    if (!siteForm.translations.vi.name.trim()) {
      setActiveLang('vi');
      Alert.alert('Thiếu thông tin', 'Vui lòng nhập tên di tích tiếng Việt.');
      return;
    }
    const latNum = Number(siteForm.lat);
    const lngNum = Number(siteForm.lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      Alert.alert(
        'Tọa độ không hợp lệ',
        'Vui lòng nhập vĩ độ (lat) và kinh độ (lng) hợp lệ.'
      );
      return;
    }

    speechService.stop();
    setIsPreviewSpeaking(false);

    const builtSite = buildHeritageSiteFromForm(
      { ...siteForm, lat: latNum, lng: lngNum },
      editingSite
    );

    setIsSaving(true);
    const apiRes = editingSite
      ? await adminUpdateSite(editingSite.id, builtSite)
      : await adminCreateSite(builtSite);
    setIsSaving(false);

    if (!editingSite) {
      inMemoryNewSiteDraft = null;
      void AsyncStorage.removeItem(NEW_SITE_DRAFT_STORAGE_KEY).catch(() => {});
    }
    onUpsertSite(builtSite);
    onRecordActivity({
      action: editingSite ? 'update' : 'create',
      entityType: 'site',
      title: `${editingSite ? 'Cập nhật' : 'Thêm mới'} di tích "${builtSite.translations.vi.name}"`,
      syncedCloud: apiRes.ok,
    });
    onCloseSiteModal();

    if (apiRes.ok) {
      onNotify(
        editingSite
          ? `Đã cập nhật "${builtSite.translations.vi.name}" lên Cloud & re-index RAG!`
          : `Đã thêm mới "${builtSite.translations.vi.name}" lên Cloud & lập chỉ mục RAG!`
      );
    } else if (apiRes.isOffline) {
      onNotify(
        editingSite
          ? `Đã cập nhật "${builtSite.translations.vi.name}" (chế độ Local Demo).`
          : `Đã thêm "${builtSite.translations.vi.name}" lên bản đồ (chế độ Local Demo).`
      );
    } else {
      onNotify(
        `Đã cập nhật cục bộ (${apiRes.error}). Đăng nhập Admin Backend để đồng bộ Cloud.`
      );
    }
  };

  const handleSaveRestaurant = async () => {
    if (!restForm.name.trim() || !restForm.siteId) {
      Alert.alert(
        'Thiếu thông tin',
        'Vui lòng nhập tên quán ăn và chọn di tích lân cận.'
      );
      return;
    }

    const builtRes = buildRestaurantFromForm(
      restForm,
      editingRestaurant?.restaurant
    );

    setIsSaving(true);
    const apiRes = editingRestaurant
      ? await adminUpdateRestaurant(restForm.siteId, builtRes)
      : await adminCreateRestaurant(restForm.siteId, builtRes);
    setIsSaving(false);

    if (editingRestaurant && editingRestaurant.siteId !== restForm.siteId) {
      onDeleteRestaurant(
        editingRestaurant.siteId,
        editingRestaurant.restaurant.id
      );
    }
    onUpsertRestaurant(restForm.siteId, builtRes);
    onRecordActivity({
      action: editingRestaurant ? 'update' : 'create',
      entityType: 'restaurant',
      title: `${editingRestaurant ? 'Cập nhật' : 'Thêm mới'} quán "${builtRes.name}"`,
      syncedCloud: apiRes.ok,
    });
    onCloseRestModal();

    if (apiRes.ok) {
      onNotify(`Đã lưu quán "${builtRes.name}" lên Cloud & cập nhật RAG!`);
    } else if (apiRes.isOffline) {
      onNotify(`Đã lưu quán "${builtRes.name}" lên bản đồ (chế độ Local Demo).`);
    } else {
      onNotify(`Đã cập nhật cục bộ (${apiRes.error}).`);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setIsSaving(true);
    if (pendingDelete.kind === 'site') {
      const res = await adminDeleteSite(pendingDelete.siteId);
      onDeleteSite(pendingDelete.siteId);
      onRecordActivity({
        action: 'delete',
        entityType: 'site',
        title: `Xóa di tích "${pendingDelete.title}"`,
        syncedCloud: res.ok,
      });
      onNotify(
        res.ok
          ? `Đã xóa di tích "${pendingDelete.title}" trên Cloud.`
          : `Đã xóa di tích "${pendingDelete.title}" khỏi danh sách.`
      );
    } else {
      const res = await adminDeleteRestaurant(pendingDelete.restaurantId);
      onDeleteRestaurant(pendingDelete.siteId, pendingDelete.restaurantId);
      onRecordActivity({
        action: 'delete',
        entityType: 'restaurant',
        title: `Xóa quán "${pendingDelete.title}"`,
        syncedCloud: res.ok,
      });
      onNotify(
        res.ok
          ? `Đã xóa quán "${pendingDelete.title}" trên Cloud.`
          : `Đã xóa quán "${pendingDelete.title}" khỏi bản đồ.`
      );
    }
    setIsSaving(false);
    onCloseDelete();
  };

  return (
    <>
      {/* SITE CREATE / EDIT MODAL */}
      <Modal
        visible={siteModalOpen && mapPickerTarget !== 'site'}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={onCloseSiteModal}
      >
        <SafeAreaView style={styles.modalSafe} edges={['top', 'bottom']}>
          <KeyboardAvoidingView
            style={styles.flex}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingSite ? 'Chỉnh sửa Di tích' : 'Thêm mới Di tích'}
              </Text>
              <TouchableOpacity
                onPress={onCloseSiteModal}
                style={styles.modalCloseBtn}
              >
                <X size={20} color={COLORS.ink} />
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalBody}
              keyboardShouldPersistTaps="handled"
            >
              {/* MULTILINGUAL TEXT STUDIO CARD (VI · EN · FR · ZH · JA) */}
              <View style={styles.langStudioCard}>
                <View style={styles.langStudioHeader}>
                  <View style={styles.langStudioTitleRow}>
                    <Globe2 size={15} color={COLORS.accent} />
                    <Text style={styles.langStudioTitle}>
                      Nội dung Đa ngôn ngữ (5 thứ tiếng)
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.langProgressBadge,
                      completeLangCount === 5 && styles.langProgressBadgeFull,
                    ]}
                  >
                    <Text
                      style={[
                        styles.langProgressText,
                        completeLangCount === 5 && styles.langProgressTextFull,
                      ]}
                    >
                      {completeLangCount}/5 đủ
                    </Text>
                  </View>
                </View>

                {/* Compact Language Dropdown Selector */}
                <View style={styles.langDropdownWrap}>
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={() => setLangDropdownOpen((prev) => !prev)}
                    style={styles.langDropdownTrigger}
                    accessibilityRole="button"
                    accessibilityLabel="Chọn ngôn ngữ nhập nội dung"
                  >
                    <View style={styles.langDropdownLeft}>
                      <Globe2 size={15} color={COLORS.accentDeep} />
                      <Text style={styles.langDropdownLabel}>
                        {activeLangMeta.nativeLabel}
                      </Text>
                      <View
                        style={[
                          styles.langStatusDot,
                          {
                            backgroundColor:
                              getLanguageCompleteness(
                                siteForm.translations[activeLang]
                              ) === 'complete'
                                ? COLORS.visitedDot
                                : getLanguageCompleteness(
                                      siteForm.translations[activeLang]
                                    ) === 'partial'
                                  ? COLORS.amber
                                  : '#CBD5E1',
                          },
                        ]}
                      />
                    </View>
                    {langDropdownOpen ? (
                      <ChevronUp size={16} color={COLORS.accentDeep} />
                    ) : (
                      <ChevronDown size={16} color={COLORS.accentDeep} />
                    )}
                  </TouchableOpacity>

                  {langDropdownOpen && (
                    <View style={styles.langDropdownMenu}>
                      {SUPPORTED_LANGUAGES.map((meta, idx) => {
                        const isActive = activeLang === meta.code;
                        const status = getLanguageCompleteness(
                          siteForm.translations[meta.code]
                        );
                        const statusLabel =
                          status === 'complete'
                            ? 'Đầy đủ'
                            : status === 'partial'
                              ? 'Đang nhập'
                              : 'Chưa nhập';
                        const dotColor =
                          status === 'complete'
                            ? COLORS.visitedDot
                            : status === 'partial'
                              ? COLORS.amber
                              : '#CBD5E1';
                        return (
                          <TouchableOpacity
                            key={meta.code}
                            activeOpacity={0.82}
                            onPress={() => handleSelectLang(meta.code)}
                            style={[
                              styles.langDropdownItem,
                              idx > 0 && styles.langDropdownItemBorder,
                              isActive && styles.langDropdownItemActive,
                            ]}
                          >
                            <View style={styles.langDropdownItemLeft}>
                              <View
                                style={[
                                  styles.langStatusDot,
                                  { backgroundColor: dotColor },
                                ]}
                              />
                              <Text
                                style={[
                                  styles.langDropdownItemText,
                                  isActive && styles.langDropdownItemTextActive,
                                ]}
                              >
                                {meta.nativeLabel}
                              </Text>
                            </View>
                            <View style={styles.langDropdownItemRight}>
                              <Text style={styles.langDropdownStatusText}>
                                {statusLabel}
                              </Text>
                              {isActive && (
                                <Check
                                  size={14}
                                  color={COLORS.accentDeep}
                                  strokeWidth={2.4}
                                />
                              )}
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>

                <View style={styles.langActionBar}>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={handleAutoTranslateAll}
                    disabled={isTranslating}
                    style={styles.aiTranslateBtn}
                  >
                    {isTranslating ? (
                      <ActivityIndicator size="small" color={COLORS.white} />
                    ) : (
                      <Globe2 size={13} color={COLORS.white} />
                    )}
                    <Text style={styles.aiTranslateBtnText}>
                      {isTranslating
                        ? 'Đang dịch sang 4 ngôn ngữ...'
                        : `Dịch tự động từ ${activeLangMeta.nativeLabel}`}
                    </Text>
                  </TouchableOpacity>

                  {activeLang !== 'vi' && (
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={handleCopyFromVietnamese}
                      style={styles.copyViBtn}
                    >
                      <Copy size={12} color={COLORS.ink} />
                      <Text style={styles.copyViBtnText}>Chép từ Tiếng Việt</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {Boolean(translateNotice) && (
                  <Text style={styles.translateNoticeText}>
                    {translateNotice}
                  </Text>
                )}

                {/* ACTIVE LANGUAGE TEXT FIELDS (clean labels, zero dev notes) */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    Tên di tích{activeLang === 'vi' ? ' *' : ''}
                  </Text>
                  <TextInput
                    value={activeDraft.name}
                    onChangeText={(txt) => updateActiveDraftField('name', txt)}
                    placeholder={LANG_PLACEHOLDERS[activeLang].name}
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.input}
                  />
                </View>

                <View style={styles.twoColRow}>
                  <View style={[styles.fieldGroup, styles.flex]}>
                    <Text style={styles.fieldLabel}>Niên đại</Text>
                    <TextInput
                      value={activeDraft.historicalEra}
                      onChangeText={(txt) =>
                        updateActiveDraftField('historicalEra', txt)
                      }
                      placeholder={LANG_PLACEHOLDERS[activeLang].era}
                      placeholderTextColor={COLORS.inkMuted}
                      style={styles.input}
                    />
                  </View>
                  <View style={[styles.fieldGroup, styles.flex]}>
                    <Text style={styles.fieldLabel}>Giờ mở cửa</Text>
                    <TextInput
                      value={activeDraft.openingHours}
                      onChangeText={(txt) =>
                        updateActiveDraftField('openingHours', txt)
                      }
                      placeholder={LANG_PLACEHOLDERS[activeLang].hours}
                      placeholderTextColor={COLORS.inkMuted}
                      style={styles.input}
                    />
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>Giới thiệu ngắn</Text>
                  <TextInput
                    value={activeDraft.shortSummary}
                    onChangeText={(txt) =>
                      updateActiveDraftField('shortSummary', txt)
                    }
                    placeholder={LANG_PLACEHOLDERS[activeLang].summary}
                    placeholderTextColor={COLORS.inkMuted}
                    multiline
                    numberOfLines={3}
                    style={[styles.input, styles.textArea]}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>Điểm nhấn kiến trúc</Text>
                  <TextInput
                    value={activeDraft.architecturalHighlightsText}
                    onChangeText={(txt) =>
                      updateActiveDraftField('architecturalHighlightsText', txt)
                    }
                    placeholder={LANG_PLACEHOLDERS[activeLang].highlights}
                    placeholderTextColor={COLORS.inkMuted}
                    multiline
                    numberOfLines={3}
                    style={[styles.input, styles.textArea]}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <View style={styles.fieldLabelRow}>
                    <Text style={styles.fieldLabel}>Nội dung thuyết minh</Text>
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={handleTogglePreviewTts}
                      style={[
                        styles.ttsPreviewBtn,
                        isPreviewSpeaking && styles.ttsPreviewBtnActive,
                      ]}
                    >
                      {isPreviewSpeaking ? (
                        <Square size={11} color={COLORS.white} />
                      ) : (
                        <Volume2 size={12} color={COLORS.accentDeep} />
                      )}
                      <Text
                        style={[
                          styles.ttsPreviewBtnText,
                          isPreviewSpeaking && styles.ttsPreviewBtnTextActive,
                        ]}
                      >
                        {isPreviewSpeaking ? 'Dừng đọc' : 'Nghe thử'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <TextInput
                    value={activeDraft.audioScriptText}
                    onChangeText={(txt) =>
                      updateActiveDraftField('audioScriptText', txt)
                    }
                    placeholder={LANG_PLACEHOLDERS[activeLang].script}
                    placeholderTextColor={COLORS.inkMuted}
                    multiline
                    numberOfLines={4}
                    style={[styles.input, styles.textAreaTall]}
                  />
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Mã địa điểm</Text>
                <TextInput
                  value={siteForm.id}
                  editable={!editingSite}
                  onChangeText={(txt) =>
                    setSiteForm((prev) => ({ ...prev, id: txt }))
                  }
                  placeholder="bao-tang-ao-dai"
                  placeholderTextColor={COLORS.inkMuted}
                  autoCapitalize="none"
                  style={[styles.input, editingSite && styles.inputDisabled]}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Danh mục di sản</Text>
                <View style={styles.chipWrap}>
                  {CATEGORY_OPTIONS.map((cat) => (
                    <TouchableOpacity
                      key={cat.id}
                      onPress={() =>
                        setSiteForm((prev) => ({ ...prev, category: cat.id }))
                      }
                      style={[
                        styles.filterChip,
                        siteForm.category === cat.id && styles.filterChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          siteForm.category === cat.id &&
                            styles.filterChipTextActive,
                        ]}
                      >
                        {cat.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={styles.twoColRow}>
                <View style={[styles.fieldGroup, styles.flex]}>
                  <Text style={styles.fieldLabel}>Khu vực</Text>
                  <TextInput
                    value={siteForm.city}
                    onChangeText={(txt) =>
                      setSiteForm((prev) => ({ ...prev, city: txt }))
                    }
                    placeholder="Quận 1 · TP.HCM"
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.input}
                  />
                </View>
                <View style={[styles.fieldGroup, styles.flex]}>
                  <Text style={styles.fieldLabel}>Giá vé</Text>
                  <TextInput
                    value={siteForm.ticketPrice}
                    onChangeText={(txt) =>
                      setSiteForm((prev) => ({ ...prev, ticketPrice: txt }))
                    }
                    placeholder="40.000đ"
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.input}
                  />
                </View>
              </View>

              {/* Address Search + Auto-Pin on Enter + Map Picker */}
              <View style={styles.fieldGroup}>
                <View style={styles.fieldLabelRow}>
                  <Text style={styles.fieldLabel}>Địa chỉ &amp; Vị trí</Text>
                  <TouchableOpacity
                    onPress={() => {
                      const gpsLat = Number(userLocation[0].toFixed(5));
                      const gpsLng = Number(userLocation[1].toFixed(5));
                      setSiteForm((prev) => ({
                        ...prev,
                        lat: gpsLat,
                        lng: gpsLng,
                        tourMeta: applyAutoGeoZone(
                          prev,
                          gpsLat,
                          gpsLng,
                          prev.city,
                          prev.district
                        ),
                      }));
                      setGeocodeNotice('Đã lấy theo vị trí hiện tại của bạn.');
                    }}
                    style={styles.gpsFillBtn}
                  >
                    <LocateFixed size={12} color={COLORS.accentDeep} />
                    <Text style={styles.gpsFillBtnText}>Vị trí hiện tại</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.addressSearchRow}>
                  <Search size={15} color={COLORS.inkMuted} />
                  <TextInput
                    value={addressLookupQuery}
                    onChangeText={(txt) => {
                      setAddressLookupQuery(txt);
                      setSiteForm((prev) => ({ ...prev, address: txt }));
                      if (geocodeNotice) setGeocodeNotice(null);
                    }}
                    onSubmitEditing={handleGeocodeSiteAddress}
                    returnKeyType="search"
                    placeholder="Nhập số nhà, tên đường hoặc dán link Google Maps…"
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.addressSearchInput}
                  />
                  {isGeocodingSite && (
                    <ActivityIndicator size="small" color={COLORS.accent} />
                  )}
                  {addressLookupQuery.length > 0 && !isGeocodingSite && (
                    <TouchableOpacity
                      onPress={() => {
                        setAddressLookupQuery('');
                        setSitePinnedAddress('');
                        setGeocodeCandidates([]);
                        setGeocodeNotice(null);
                      }}
                      hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
                    >
                      <X size={14} color={COLORS.inkMuted} />
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    onPress={handleGeocodeSiteAddress}
                    disabled={isGeocodingSite}
                    style={styles.addressSearchBtn}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.addressSearchBtnText}>Tìm</Text>
                  </TouchableOpacity>
                </View>

                {sitePinnedAddress &&
                addressLookupQuery.trim() === sitePinnedAddress ? (
                  <View style={styles.pinnedConfirmPill}>
                    <Check
                      size={13}
                      color={COLORS.accentDeep}
                      strokeWidth={2.4}
                    />
                    <Text style={styles.pinnedConfirmText} numberOfLines={2}>
                      Đã ghim vị trí: {sitePinnedAddress}
                    </Text>
                  </View>
                ) : addressLookupQuery.trim().length >= 3 &&
                  sitePinnedAddress &&
                  addressLookupQuery.trim() !== sitePinnedAddress ? (
                  <Text style={styles.pendingPinHint}>
                    Chọn một địa chỉ gợi ý bên dưới để cập nhật ghim mới
                  </Text>
                ) : null}

                {geocodeNotice ? (
                  <Text style={styles.geocodeNoticeText}>{geocodeNotice}</Text>
                ) : null}

                {geocodeCandidates.length > 0 && (
                  <View style={styles.geocodeList}>
                    <Text style={styles.geocodeListHeader}>
                      Chọn địa chỉ để ghim vị trí
                    </Text>
                    {geocodeCandidates.map((cand, idx) => (
                      <TouchableOpacity
                        key={`${cand.lat}-${cand.lng}-${idx}`}
                        onPress={() => applyGeocodedLocationToSite(cand)}
                        style={[
                          styles.geocodeRow,
                          styles.geocodeRowBorder,
                        ]}
                        activeOpacity={0.8}
                      >
                        <MapPin size={13} color={COLORS.accentDeep} />
                        <Text style={styles.geocodeRowText} numberOfLines={2}>
                          {cand.shortAddress}
                        </Text>
                        {cand.matchQuality === 'exact' ? (
                          <View style={styles.geoQualityExact}>
                            <Text style={styles.geoQualityExactText}>
                              Chính xác
                            </Text>
                          </View>
                        ) : cand.matchQuality === 'street' ? (
                          <View style={styles.geoQualityStreet}>
                            <Text style={styles.geoQualityStreetText}>
                              Theo đường
                            </Text>
                          </View>
                        ) : null}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setMapPickerTarget('site')}
                  style={styles.mapPickerCardBtn}
                >
                  <View style={styles.mapPickerIconCircle}>
                    <MapIcon size={16} color={COLORS.white} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.mapPickerTitle}>
                      Điều chỉnh vị trí trên bản đồ
                    </Text>
                    <Text style={styles.mapPickerSub} numberOfLines={1}>
                      {siteForm.address
                        ? siteForm.address
                        : `${Number(siteForm.lat).toFixed(5)}, ${Number(siteForm.lng).toFixed(5)}`}
                    </Text>
                  </View>
                  <MapPin size={16} color={COLORS.accent} />
                </TouchableOpacity>
              </View>

              {/* STANDARDIZED AI ITINERARY TAXONOMY & HIERARCHICAL GEO-ZONE CARD */}
              <View style={styles.tourMetaCard}>
                <View style={styles.tourMetaHeader}>
                  <View style={styles.langStudioTitleRow}>
                    <Compass size={15} color={COLORS.accent} />
                    <Text style={styles.langStudioTitle}>
                      Nhãn Lập Lộ Trình AI (Chuẩn hóa)
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.tourMetaZoneBadge,
                      activeTourMeta.accessType === 'island' &&
                        styles.tourMetaZoneBadgeIsland,
                    ]}
                  >
                    <Text
                      style={[
                        styles.tourMetaZoneBadgeText,
                        activeTourMeta.accessType === 'island' &&
                          styles.tourMetaZoneBadgeTextIsland,
                      ]}
                      numberOfLines={1}
                    >
                      {activeDestinationLabel} →{' '}
                      {activeTourMeta.zoneLabelVi}
                      {activeTourMeta.accessType === 'island' ? ' (Đảo)' : ''}
                    </Text>
                  </View>
                </View>

                <Text style={styles.tourMetaSubtitle}>
                  Chọn sẵn nhãn chuẩn để Biên tập viên không nhập sai tên và thuật
                  toán AI tự gộp vùng cha (TP.HCM) hoặc lọc vùng con chính xác.
                </Text>

                {/* 1. Hierarchical Geo-Zone (Auto-detected from coords, manual override supported) */}
                <View style={styles.tourMetaBlock}>
                  <View style={styles.fieldLabelRow}>
                    <Text style={styles.tourMetaSectionLabel}>
                      Vùng địa lý phân cấp ({activeTourMeta.zonePath})
                    </Text>
                    <TouchableOpacity
                      onPress={() =>
                        setSiteForm((prev) => ({
                          ...prev,
                          tourMeta: applyAutoGeoZone(
                            prev,
                            Number(prev.lat) || 10.7769,
                            Number(prev.lng) || 106.6953,
                            prev.city,
                            prev.district
                          ),
                        }))
                      }
                      style={styles.gpsFillBtn}
                    >
                      <LocateFixed size={11} color={COLORS.accentDeep} />
                      <Text style={styles.gpsFillBtnText}>
                        Tự nhận từ tọa độ
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.chipWrap}>
                    {LEAF_GEO_ZONES.map((z) => {
                      const active = activeTourMeta.zonePath === z.path;
                      return (
                        <TouchableOpacity
                          key={z.path}
                          onPress={() => handleSelectGeoZone(z.path)}
                          style={[
                            styles.filterChip,
                            active && styles.filterChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.filterChipText,
                              active && styles.filterChipTextActive,
                            ]}
                          >
                            {z.labelVi}
                            {z.accessType === 'island' ? ' · Đảo' : ''}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* 2. Space Type */}
                <View style={styles.tourMetaBlock}>
                  <Text style={styles.tourMetaSectionLabel}>
                    Không gian tham quan
                  </Text>
                  <View style={styles.chipWrap}>
                    {SPACE_TYPE_OPTIONS.map((opt) => {
                      const active = activeTourMeta.spaceType === opt.id;
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          onPress={() =>
                            updateTourMeta((cur) => ({
                              ...cur,
                              spaceType: opt.id as SpaceType,
                            }))
                          }
                          style={[
                            styles.filterChip,
                            active && styles.filterChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.filterChipText,
                              active && styles.filterChipTextActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* 3. Best Time Slots (multi-select) */}
                <View style={styles.tourMetaBlock}>
                  <Text style={styles.tourMetaSectionLabel}>
                    Khung giờ trải nghiệm đẹp nhất (chọn nhiều)
                  </Text>
                  <View style={styles.chipWrap}>
                    {BEST_TIME_SLOT_OPTIONS.map((opt) => {
                      const active = activeTourMeta.bestTimeSlots.includes(
                        opt.id
                      );
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          onPress={() => handleToggleBestTimeSlot(opt.id)}
                          style={[
                            styles.filterChip,
                            active && styles.filterChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.filterChipText,
                              active && styles.filterChipTextActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* 4. Experience Tags (multi-select) */}
                <View style={styles.tourMetaBlock}>
                  <Text style={styles.tourMetaSectionLabel}>
                    Chủ đề trải nghiệm (chọn nhiều)
                  </Text>
                  <View style={styles.chipWrap}>
                    {EXPERIENCE_TAG_OPTIONS.map((opt) => {
                      const active = activeTourMeta.experienceTags.includes(
                        opt.id
                      );
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          onPress={() => handleToggleExperienceTag(opt.id)}
                          style={[
                            styles.filterChip,
                            active && styles.filterChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.filterChipText,
                              active && styles.filterChipTextActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* 5. Opening Hours Preset */}
                <View style={styles.tourMetaBlock}>
                  <Text style={styles.tourMetaSectionLabel}>
                    Mẫu giờ mở cửa chuẩn hóa
                  </Text>
                  <View style={styles.chipWrap}>
                    {OPENING_PRESET_OPTIONS.map((opt) => {
                      const active = activeTourMeta.openingPreset === opt.id;
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          onPress={() => handleSelectOpeningPreset(opt.id)}
                          style={[
                            styles.filterChip,
                            active && styles.filterChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.filterChipText,
                              active && styles.filterChipTextActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* 6. Recommended Visit Duration & Budget Tier */}
                <View style={styles.tourMetaBlock}>
                  <Text style={styles.tourMetaSectionLabel}>
                    Thời lượng tham quan gợi ý
                  </Text>
                  <View style={styles.chipWrap}>
                    {VISIT_DURATION_PRESETS.map((mins) => {
                      const active =
                        activeTourMeta.recommendedVisitMinutes === mins;
                      return (
                        <TouchableOpacity
                          key={mins}
                          onPress={() =>
                            updateTourMeta((cur) => ({
                              ...cur,
                              recommendedVisitMinutes: mins,
                            }))
                          }
                          style={[
                            styles.filterChip,
                            active && styles.filterChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.filterChipText,
                              active && styles.filterChipTextActive,
                            ]}
                          >
                            {mins} phút
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.tourMetaBlock}>
                  <Text style={styles.tourMetaSectionLabel}>
                    Mức vé chuẩn hóa
                  </Text>
                  <View style={styles.chipWrap}>
                    {BUDGET_TIER_OPTIONS.map((opt) => {
                      const active = activeTourMeta.budgetTier === opt.id;
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          onPress={() =>
                            updateTourMeta((cur) => ({
                              ...cur,
                              budgetTier: opt.id as BudgetTier,
                            }))
                          }
                          style={[
                            styles.filterChip,
                            active && styles.filterChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.filterChipText,
                              active && styles.filterChipTextActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>

              {/* Multi-Photo Gallery & Primary Cover Picker */}
              <View style={styles.fieldGroup}>
                <View style={styles.fieldLabelRow}>
                  <Text style={styles.fieldLabel}>
                    Hình ảnh địa điểm ({(siteForm.imageUrls || []).length})
                  </Text>
                  <TouchableOpacity
                    onPress={handlePickSiteImagesFromDevice}
                    style={styles.pickPhotoBtn}
                    activeOpacity={0.82}
                  >
                    <ImagePlus size={13} color={COLORS.accentDeep} />
                    <Text style={styles.pickPhotoBtnText}>Chọn từ máy</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.photoUrlRow}>
                  <TextInput
                    value={newPhotoUrlInput}
                    onChangeText={setNewPhotoUrlInput}
                    onSubmitEditing={handleAddSiteImageUrl}
                    returnKeyType="done"
                    placeholder="Dán đường dẫn ảnh (https://...) rồi nhấn Enter"
                    placeholderTextColor={COLORS.inkMuted}
                    autoCapitalize="none"
                    style={styles.photoUrlInput}
                  />
                  <TouchableOpacity
                    onPress={handleAddSiteImageUrl}
                    style={styles.photoAddBtn}
                    activeOpacity={0.85}
                  >
                    <Plus size={14} color={COLORS.white} />
                    <Text style={styles.photoAddBtnText}>Thêm</Text>
                  </TouchableOpacity>
                </View>

                {(siteForm.imageUrls || []).length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.galleryRow}
                  >
                    {(siteForm.imageUrls || []).map((url, idx) => {
                      const isPrimary =
                        url === siteForm.coverImage ||
                        (!siteForm.coverImage && idx === 0);
                      return (
                        <View
                          key={`${url.slice(0, 48)}-${idx}`}
                          style={[
                            styles.galleryCard,
                            isPrimary && styles.galleryCardPrimary,
                          ]}
                        >
                          <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={() => handleSetPrimarySitePhoto(url)}
                          >
                            <Image
                              source={{ uri: url }}
                              style={styles.galleryThumb}
                              resizeMode="cover"
                            />
                          </TouchableOpacity>

                          <TouchableOpacity
                            onPress={() => handleRemoveSitePhoto(url)}
                            style={styles.galleryRemoveBtn}
                            hitSlop={{ top: 6, right: 6, bottom: 6, left: 6 }}
                            accessibilityLabel="Xóa ảnh này"
                          >
                            <X size={12} color={COLORS.white} />
                          </TouchableOpacity>

                          <TouchableOpacity
                            activeOpacity={0.82}
                            onPress={() => handleSetPrimarySitePhoto(url)}
                            style={[
                              styles.galleryPrimaryBtn,
                              isPrimary && styles.galleryPrimaryBtnActive,
                            ]}
                          >
                            <Star
                              size={11}
                              color={
                                isPrimary ? COLORS.white : COLORS.accentDeep
                              }
                              fill={isPrimary ? COLORS.white : 'transparent'}
                            />
                            <Text
                              style={[
                                styles.galleryPrimaryText,
                                isPrimary && styles.galleryPrimaryTextActive,
                              ]}
                              numberOfLines={1}
                            >
                              {isPrimary ? 'Ảnh chính' : 'Đặt ảnh chính'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })}
                  </ScrollView>
                ) : (
                  <View style={styles.emptyGalleryBox}>
                    <Text style={styles.emptyGalleryText}>
                      Chưa có ảnh nào. Bạn có thể chọn nhiều ảnh từ máy hoặc dán
                      đường dẫn ảnh ở trên, rồi chọn 1 ảnh làm ảnh chính.
                    </Text>
                  </View>
                )}
              </View>

              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  Di tích Quốc gia Đặc biệt
                </Text>
                <Switch
                  value={siteForm.nationalSpecialMonument}
                  onValueChange={(v) =>
                    setSiteForm((prev) => ({
                      ...prev,
                      nationalSpecialMonument: v,
                    }))
                  }
                  trackColor={{ false: COLORS.border, true: COLORS.accent }}
                  thumbColor={COLORS.white}
                />
              </View>

              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  Di sản / Khu Dự trữ Sinh quyển UNESCO
                </Text>
                <Switch
                  value={siteForm.unescoRecognized}
                  onValueChange={(v) =>
                    setSiteForm((prev) => ({ ...prev, unescoRecognized: v }))
                  }
                  trackColor={{ false: COLORS.border, true: COLORS.accent }}
                  thumbColor={COLORS.white}
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                onPress={onCloseSiteModal}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveSite}
                disabled={isSaving}
                style={styles.saveBtn}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={COLORS.white} />
                ) : (
                  <Check size={15} color={COLORS.white} />
                )}
                <Text style={styles.saveBtnText}>
                  {editingSite ? 'Lưu cập nhật' : 'Tạo di tích'}
                </Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* RESTAURANT CREATE / EDIT MODAL */}
      <Modal
        visible={restModalOpen && mapPickerTarget !== 'restaurant'}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={onCloseRestModal}
      >
        <SafeAreaView style={styles.modalSafe} edges={['top', 'bottom']}>
          <KeyboardAvoidingView
            style={styles.flex}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingRestaurant ? 'Chỉnh sửa Quán ăn' : 'Thêm Quán ăn mới'}
              </Text>
              <TouchableOpacity
                onPress={onCloseRestModal}
                style={styles.modalCloseBtn}
              >
                <X size={20} color={COLORS.ink} />
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalBody}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Gắn với Di tích lân cận *</Text>
                <View style={styles.miniSearchBox}>
                  <Search size={13} color={COLORS.inkMuted} />
                  <TextInput
                    value={parentSiteQuery}
                    onChangeText={setParentSiteQuery}
                    placeholder="Lọc nhanh di tích cha (VD: Vũng Tàu, Chợ Bến Thành...)"
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.miniSearchInput}
                  />
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filterRow}
                >
                  {filteredParentSites.map((s) => (
                    <TouchableOpacity
                      key={s.id}
                      onPress={() =>
                        setRestForm((prev) => ({
                          ...prev,
                          siteId: s.id,
                          lat: editingRestaurant ? prev.lat : s.lat,
                          lng: editingRestaurant ? prev.lng : s.lng,
                        }))
                      }
                      style={[
                        styles.filterChip,
                        restForm.siteId === s.id && styles.filterChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          restForm.siteId === s.id &&
                            styles.filterChipTextActive,
                        ]}
                      >
                        {s.translations.vi.name.slice(0, 28)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Tên quán ăn / cà phê *</Text>
                <TextInput
                  value={restForm.name}
                  onChangeText={(txt) =>
                    setRestForm((prev) => ({ ...prev, name: txt }))
                  }
                  placeholder="VD: Phở Hòa Pasteur"
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.input}
                />
              </View>

              <View style={styles.twoColRow}>
                <View style={[styles.fieldGroup, styles.flex]}>
                  <Text style={styles.fieldLabel}>Loại ẩm thực</Text>
                  <TextInput
                    value={restForm.cuisine}
                    onChangeText={(txt) =>
                      setRestForm((prev) => ({ ...prev, cuisine: txt }))
                    }
                    placeholder="Phở, Bún & Mì"
                    style={styles.input}
                  />
                </View>
                <View style={[styles.fieldGroup, styles.flex]}>
                  <Text style={styles.fieldLabel}>Khoảng giá</Text>
                  <TextInput
                    value={restForm.priceRange}
                    onChangeText={(txt) =>
                      setRestForm((prev) => ({ ...prev, priceRange: txt }))
                    }
                    placeholder="50.000đ – 120.000đ"
                    style={styles.input}
                  />
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  Món đặc sản (phân cách bằng dấu phẩy)
                </Text>
                <TextInput
                  value={restForm.specialtyDishesText}
                  onChangeText={(txt) =>
                    setRestForm((prev) => ({
                      ...prev,
                      specialtyDishesText: txt,
                    }))
                  }
                  placeholder="Phở bò tái nạm, Quẩy giòn, Trà đá"
                  style={styles.input}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  Khung bữa ăn phục vụ (chuẩn hóa cho lịch trình AI)
                </Text>
                <View style={styles.chipWrap}>
                  {MEAL_SLOT_OPTIONS.map((opt) => {
                    const active = (restForm.mealSlots || []).includes(opt.id);
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        onPress={() => handleToggleRestMealSlot(opt.id)}
                        style={[
                          styles.filterChip,
                          active && styles.filterChipActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            active && styles.filterChipTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Địa chỉ &amp; Vị trí</Text>
                <View style={styles.addressSearchRow}>
                  <Search size={15} color={COLORS.inkMuted} />
                  <TextInput
                    value={restAddressQuery}
                    onChangeText={(txt) => {
                      setRestAddressQuery(txt);
                      setRestForm((prev) => ({ ...prev, address: txt }));
                      if (restGeocodeNotice) setRestGeocodeNotice(null);
                    }}
                    onSubmitEditing={handleGeocodeRestAddress}
                    returnKeyType="search"
                    placeholder="Nhập số nhà, tên đường hoặc dán link Google Maps…"
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.addressSearchInput}
                  />
                  {isGeocodingRest && (
                    <ActivityIndicator size="small" color={COLORS.accent} />
                  )}
                  {restAddressQuery.length > 0 && !isGeocodingRest && (
                    <TouchableOpacity
                      onPress={() => {
                        setRestAddressQuery('');
                        setRestPinnedAddress('');
                        setRestGeocodeCandidates([]);
                        setRestGeocodeNotice(null);
                      }}
                      hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
                    >
                      <X size={14} color={COLORS.inkMuted} />
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    onPress={handleGeocodeRestAddress}
                    disabled={isGeocodingRest}
                    style={styles.addressSearchBtn}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.addressSearchBtnText}>Tìm</Text>
                  </TouchableOpacity>
                </View>

                {restPinnedAddress &&
                restAddressQuery.trim() === restPinnedAddress ? (
                  <View style={styles.pinnedConfirmPill}>
                    <Check
                      size={13}
                      color={COLORS.accentDeep}
                      strokeWidth={2.4}
                    />
                    <Text style={styles.pinnedConfirmText} numberOfLines={2}>
                      Đã ghim vị trí: {restPinnedAddress}
                    </Text>
                  </View>
                ) : restAddressQuery.trim().length >= 3 &&
                  restPinnedAddress &&
                  restAddressQuery.trim() !== restPinnedAddress ? (
                  <Text style={styles.pendingPinHint}>
                    Chọn một địa chỉ gợi ý bên dưới để cập nhật ghim mới
                  </Text>
                ) : null}

                {restGeocodeNotice ? (
                  <Text style={styles.geocodeNoticeText}>
                    {restGeocodeNotice}
                  </Text>
                ) : null}

                {restGeocodeCandidates.length > 0 && (
                  <View style={styles.geocodeList}>
                    <Text style={styles.geocodeListHeader}>
                      Chọn địa chỉ để ghim vị trí
                    </Text>
                    {restGeocodeCandidates.map((cand, idx) => (
                      <TouchableOpacity
                        key={`${cand.lat}-${cand.lng}-${idx}`}
                        onPress={() => applyGeocodedLocationToRest(cand)}
                        style={[styles.geocodeRow, styles.geocodeRowBorder]}
                        activeOpacity={0.8}
                      >
                        <MapPin size={13} color={COLORS.accentDeep} />
                        <Text style={styles.geocodeRowText} numberOfLines={2}>
                          {cand.shortAddress}
                        </Text>
                        {cand.matchQuality === 'exact' ? (
                          <View style={styles.geoQualityExact}>
                            <Text style={styles.geoQualityExactText}>
                              Chính xác
                            </Text>
                          </View>
                        ) : cand.matchQuality === 'street' ? (
                          <View style={styles.geoQualityStreet}>
                            <Text style={styles.geoQualityStreetText}>
                              Theo đường
                            </Text>
                          </View>
                        ) : null}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setMapPickerTarget('restaurant')}
                  style={styles.mapPickerCardBtn}
                >
                  <View style={styles.mapPickerIconCircle}>
                    <MapIcon size={16} color={COLORS.white} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.mapPickerTitle}>
                      Điều chỉnh vị trí quán ăn trên bản đồ
                    </Text>
                    <Text style={styles.mapPickerSub} numberOfLines={1}>
                      {restForm.address
                        ? restForm.address
                        : `${Number(restForm.lat).toFixed(5)}, ${Number(restForm.lng).toFixed(5)}`}
                    </Text>
                  </View>
                  <MapPin size={16} color={COLORS.accent} />
                </TouchableOpacity>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                onPress={onCloseRestModal}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveRestaurant}
                disabled={isSaving}
                style={styles.saveBtn}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={COLORS.white} />
                ) : (
                  <Check size={15} color={COLORS.white} />
                )}
                <Text style={styles.saveBtnText}>
                  {editingRestaurant ? 'Lưu quán ăn' : 'Thêm quán ăn'}
                </Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* INTERACTIVE MAP PICKER (Mounted strictly on demand!) */}
      {mapPickerTarget !== null && (
        <AdminMapPickerModal
          visible={true}
          title={
            mapPickerTarget === 'site'
              ? 'Thả ghim vị trí Di tích'
              : 'Thả ghim vị trí Quán ăn'
          }
          initialLat={
            mapPickerTarget === 'site'
              ? Number(siteForm.lat) || userLocation[0]
              : Number(restForm.lat) || userLocation[0]
          }
          initialLng={
            mapPickerTarget === 'site'
              ? Number(siteForm.lng) || userLocation[1]
              : Number(restForm.lng) || userLocation[1]
          }
          userLocation={userLocation}
          existingPoints={existingMapPoints}
          onConfirm={handleConfirmMapPick}
          onClose={() => setMapPickerTarget(null)}
        />
      )}

      {/* DELETE CONFIRMATION MODAL */}
      <Modal
        visible={Boolean(pendingDelete)}
        transparent
        animationType="fade"
        onRequestClose={onCloseDelete}
      >
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIconWrap}>
              <Trash2 size={20} color="#B91C1C" />
            </View>
            <Text style={styles.confirmTitle}>
              Xác nhận xóa{' '}
              {pendingDelete?.kind === 'site' ? 'Di tích' : 'Quán ăn'}?
            </Text>
            <Text style={styles.confirmDesc}>
              Bạn sắp xóa &ldquo;{pendingDelete?.title}&rdquo; khỏi hệ thống.
              Thao tác này sẽ cập nhật ngay trên bản đồ & danh sách.
            </Text>
            <View style={styles.confirmActions}>
              <TouchableOpacity
                onPress={onCloseDelete}
                disabled={isSaving}
                style={styles.confirmCancelBtn}
              >
                <Text style={styles.confirmCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmDelete}
                disabled={isSaving}
                style={styles.confirmDeleteBtn}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={COLORS.white} />
                ) : (
                  <Text style={styles.confirmDeleteText}>Xóa ngay</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  modalSafe: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  modalTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.ink,
  },
  modalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    padding: SPACING.lg,
    gap: 14,
    paddingBottom: 36,
  },
  langStudioCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 12,
    ...SHADOWS.card,
  },
  tourMetaCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    padding: 14,
    gap: 12,
    ...SHADOWS.card,
  },
  tourMetaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  tourMetaZoneBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    maxWidth: '100%',
  },
  tourMetaZoneBadgeIsland: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  tourMetaZoneBadgeText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  tourMetaZoneBadgeTextIsland: {
    color: '#92400E',
  },
  tourMetaSubtitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.inkSecondary,
  },
  tourMetaBlock: {
    gap: 6,
  },
  tourMetaSectionLabel: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
  },
  langStudioHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  langStudioTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  langStudioTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  langProgressBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.amberBg,
  },
  langProgressBadgeFull: {
    backgroundColor: COLORS.visitedBg,
  },
  langProgressText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.amber,
  },
  langProgressTextFull: {
    color: COLORS.visited,
  },
  langDropdownWrap: {
    gap: 6,
  },
  langDropdownTrigger: {
    height: 42,
    paddingHorizontal: 13,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  langDropdownLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  langDropdownLabel: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  langDropdownMenu: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHADOWS.card,
  },
  langDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  langDropdownItemBorder: {
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  langDropdownItemActive: {
    backgroundColor: COLORS.accentSoft,
  },
  langDropdownItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  langDropdownItemText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  langDropdownItemTextActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  langDropdownItemRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  langDropdownStatusText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  langStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  addressSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingLeft: 12,
    paddingRight: 5,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  addressSearchInput: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    color: COLORS.ink,
    paddingVertical: 0,
  },
  addressSearchBtn: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: RADII.sm + 2,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addressSearchBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.white,
  },
  geocodeNoticeText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    color: COLORS.amber,
    backgroundColor: COLORS.amberBg,
    borderRadius: RADII.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  pinnedConfirmPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: RADII.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  pinnedConfirmText: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accentDeep,
    lineHeight: 17,
  },
  pendingPinHint: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.amber,
  },
  geocodeList: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    overflow: 'hidden',
    ...SHADOWS.card,
  },
  geocodeListHeader: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
    backgroundColor: COLORS.bg,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  geocodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  geocodeRowBorder: {
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  geocodeRowText: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    color: COLORS.ink,
    lineHeight: 17,
  },
  geoQualityExact: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  geoQualityExactText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  geoQualityStreet: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
  },
  geoQualityStreetText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.amber,
  },
  pickPhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  pickPhotoBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  photoUrlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  photoUrlInput: {
    flex: 1,
    height: 40,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 12,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    color: COLORS.ink,
  },
  photoAddBtn: {
    height: 40,
    paddingHorizontal: 13,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  photoAddBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.white,
  },
  galleryRow: {
    gap: 10,
    paddingVertical: 4,
  },
  galleryCard: {
    width: 126,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    overflow: 'hidden',
    position: 'relative',
  },
  galleryCardPrimary: {
    borderColor: COLORS.accent,
  },
  galleryThumb: {
    width: '100%',
    height: 88,
    backgroundColor: COLORS.surfaceMuted,
  },
  galleryRemoveBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(19, 36, 34, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 7,
    paddingHorizontal: 6,
    backgroundColor: COLORS.bg,
  },
  galleryPrimaryBtnActive: {
    backgroundColor: COLORS.accent,
  },
  galleryPrimaryText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  galleryPrimaryTextActive: {
    color: COLORS.white,
  },
  emptyGalleryBox: {
    padding: 14,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
  },
  emptyGalleryText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  langActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  aiTranslateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accent,
    flexGrow: 1,
  },
  aiTranslateBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.white,
  },
  copyViBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  copyViBtnText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  translateNoticeText: {
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.visited,
    backgroundColor: COLORS.visitedBg,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADII.md,
  },
  ttsPreviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  ttsPreviewBtnActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  ttsPreviewBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accent,
  },
  ttsPreviewBtnTextActive: {
    color: COLORS.white,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  fieldLabel: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  input: {
    height: 42,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 12,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    color: COLORS.ink,
  },
  inputDisabled: {
    backgroundColor: COLORS.surfaceMuted,
    color: COLORS.inkMuted,
  },
  textArea: {
    height: 82,
    paddingTop: 10,
    textAlignVertical: 'top',
  },
  textAreaTall: {
    height: 112,
    paddingTop: 10,
    textAlignVertical: 'top',
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  filterRow: {
    gap: 7,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  filterChipTextActive: {
    color: COLORS.white,
    fontWeight: '700',
  },
  miniSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 36,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    marginBottom: 4,
  },
  miniSearchInput: {
    flex: 1,
    fontSize: 12.5,
    color: COLORS.ink,
    paddingVertical: 0,
  },
  gpsFillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
  },
  gpsFillBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  mapPickerCardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    marginBottom: 6,
  },
  mapPickerIconCircle: {
    width: 34,
    height: 34,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapPickerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  mapPickerSub: {
    fontSize: 11.5,
    color: COLORS.inkSecondary,
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  coverPreview: {
    width: '100%',
    height: 150,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surfaceMuted,
    marginTop: 6,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  switchLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
    flex: 1,
    marginRight: 10,
  },
  modalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  cancelBtn: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  saveBtn: {
    flex: 1,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  saveBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.white,
  },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: COLORS.overlayScrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    padding: 20,
    alignItems: 'center',
    gap: 10,
    ...SHADOWS.floating,
  },
  confirmIconWrap: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.ink,
    textAlign: 'center',
  },
  confirmDesc: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.inkSecondary,
    textAlign: 'center',
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 6,
  },
  confirmCancelBtn: {
    flex: 1,
    height: 42,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  confirmDeleteBtn: {
    flex: 1,
    height: 42,
    borderRadius: RADII.md,
    backgroundColor: '#B91C1C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmDeleteText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.white,
  },
});

export default AdminEditorModals;
