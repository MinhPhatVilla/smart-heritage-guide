import React from 'react';
import {
  Image,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  CalendarDays,
  Compass,
  MapPin,
  Sparkles,
  User,
  Utensils,
  X,
} from 'lucide-react-native';
import { Text, TextInput } from './Typography';
import { BrandLogo } from './BrandLogo';
import {
  HeritageCategory,
  HeritageSite,
  NearbyRestaurant,
  SupportedLanguage,
} from '../types/heritage';
import { AuthSessionState } from '../services/authService';
import { formatDistance } from '../utils/geoUtils';
import { COLORS, RADII, SHADOWS, SPACING } from '../theme';

export interface SiteWithMetrics {
  site: HeritageSite;
  distanceMeters: number;
  estimatedWalkingSeconds: number;
}

export interface MatchedRestaurantSuggestion {
  restaurant: NearbyRestaurant;
  parentSite: HeritageSite;
  parentName: string;
  distanceMeters: number;
  walkingSeconds: number;
}

export interface SmartSearchSuggestionsResult {
  mode: 'nearby' | 'query';
  sites: SiteWithMetrics[];
  restaurants: MatchedRestaurantSuggestion[];
}

export interface MapSearchOverlayProps {
  topInset: number;
  isWideWeb: boolean;
  searchQuery: string;
  searchFocused: boolean;
  onChangeSearchQuery: (q: string) => void;
  onFocusChange: (focused: boolean) => void;
  suggestions: SmartSearchSuggestionsResult;
  selectedLanguage: SupportedLanguage;
  selectedCategory: 'all' | HeritageCategory;
  onSelectCategory: (cat: 'all' | HeritageCategory) => void;
  nearbyOnlyActive: boolean;
  onToggleNearbyOnly: () => void;
  showRestaurantsOnMap: boolean;
  onToggleRestaurantsOnMap: () => void;
  onOpenSmartTour: () => void;
  onOpenMultiDayItinerary?: () => void;
  savedItinerariesCount?: number;
  onSelectSite: (site: HeritageSite) => void;
  onSelectRestaurant: (
    restaurant: NearbyRestaurant,
    parentSite: HeritageSite
  ) => void;
  authState: AuthSessionState;
  visitedCount: number;
  isGpsActive: boolean;
  onOpenAvatarMenu: () => void;
}

interface SearchOverlayCopy {
  placeholder: string;
  nearbyHeader: string;
  resultsHeader: string;
  closeLabel: string;
  emptyResult: (q: string) => string;
  nearPrefix: string;
  aiTourChip: string;
  multiDayChip: string;
  nearbyChip: string;
  foodChip: string;
  categories: Record<HeritageCategory, string>;
  formatMinutes: (seconds: number) => string;
}

const SEARCH_OVERLAY_COPY: Record<SupportedLanguage, SearchOverlayCopy> = {
  vi: {
    placeholder: 'Tìm di sản, bảo tàng, quán ngon...',
    nearbyHeader: 'Gần bạn',
    resultsHeader: 'Gợi ý',
    closeLabel: 'Đóng',
    emptyResult: (q) => `Không tìm thấy "${q}".`,
    nearPrefix: 'Gần',
    aiTourChip: 'Lập lịch trình',
    multiDayChip: 'Lịch trình 1–7 ngày',
    nearbyChip: 'Gần tôi',
    foodChip: 'Quán ngon',
    categories: {
      monument: 'Di tích',
      museum: 'Bảo tàng',
      temple: 'Đền Chùa',
      imperial: 'Dinh thự',
      ancient_town: 'Khu cổ & Chợ',
    },
    formatMinutes: (sec) => `${Math.max(1, Math.round(sec / 60))} phút`,
  },
  en: {
    placeholder: 'Search landmarks, museums, food...',
    nearbyHeader: 'Nearby',
    resultsHeader: 'Suggestions',
    closeLabel: 'Done',
    emptyResult: (q) => `No results for "${q}".`,
    nearPrefix: 'Near',
    aiTourChip: 'Plan Tour',
    multiDayChip: '1–7d Trip',
    nearbyChip: 'Near me',
    foodChip: 'Dining',
    categories: {
      monument: 'Landmarks',
      museum: 'Museums',
      temple: 'Temples',
      imperial: 'Palaces',
      ancient_town: 'Historic Areas',
    },
    formatMinutes: (sec) => `${Math.max(1, Math.round(sec / 60))} min`,
  },
  fr: {
    placeholder: 'Rechercher un site, musée, resto...',
    nearbyHeader: 'À proximité',
    resultsHeader: 'Suggestions',
    closeLabel: 'Fermer',
    emptyResult: (q) => `Aucun résultat pour « ${q} ».`,
    nearPrefix: 'Près de',
    aiTourChip: 'Itinéraire',
    multiDayChip: 'Séjour 1–7j',
    nearbyChip: 'Près de moi',
    foodChip: 'Cuisine',
    categories: {
      monument: 'Monuments',
      museum: 'Musées',
      temple: 'Temples',
      imperial: 'Palais',
      ancient_town: 'Quartiers',
    },
    formatMinutes: (sec) => `${Math.max(1, Math.round(sec / 60))} min`,
  },
  zh: {
    placeholder: '搜索遗迹、博物馆、地道美食...',
    nearbyHeader: '附近遗迹',
    resultsHeader: '快速建议',
    closeLabel: '完成',
    emptyResult: (q) => `未找到"${q}"相关地点。`,
    nearPrefix: '靠近',
    aiTourChip: '规划行程',
    multiDayChip: '多日行程',
    nearbyChip: '附近',
    foodChip: '美食',
    categories: {
      monument: '遗迹',
      museum: '博物馆',
      temple: '寺庙',
      imperial: '宫殿',
      ancient_town: '古街区',
    },
    formatMinutes: (sec) => `${Math.max(1, Math.round(sec / 60))} 分钟`,
  },
  ja: {
    placeholder: '遺産・博物館・グルメを検索...',
    nearbyHeader: '周辺スポット',
    resultsHeader: '候補',
    closeLabel: '完了',
    emptyResult: (q) => `「${q}」は見つかりませんでした。`,
    nearPrefix: '近く：',
    aiTourChip: 'ルート作成',
    multiDayChip: '複数日プラン',
    nearbyChip: '現在地周辺',
    foodChip: 'グルメ',
    categories: {
      monument: '史跡',
      museum: '博物館',
      temple: '寺院',
      imperial: '宮殿',
      ancient_town: '旧市街',
    },
    formatMinutes: (sec) => `${Math.max(1, Math.round(sec / 60))} 分`,
  },
};

const QUICK_CATEGORY_IDS: HeritageCategory[] = [
  'monument',
  'museum',
  'temple',
  'imperial',
  'ancient_town',
];

export const MapSearchOverlay: React.FC<MapSearchOverlayProps> = ({
  topInset,
  isWideWeb,
  searchQuery,
  searchFocused,
  onChangeSearchQuery,
  onFocusChange,
  suggestions,
  selectedLanguage,
  selectedCategory,
  onSelectCategory,
  nearbyOnlyActive,
  onToggleNearbyOnly,
  showRestaurantsOnMap,
  onToggleRestaurantsOnMap,
  onOpenSmartTour,
  onOpenMultiDayItinerary,
  savedItinerariesCount = 0,
  onSelectSite,
  onSelectRestaurant,
  authState,
  onOpenAvatarMenu,
}) => {
  const copy = SEARCH_OVERLAY_COPY[selectedLanguage] || SEARCH_OVERLAY_COPY.vi;

  const avatarInitial = authState.isAuthenticated
    ? (authState.profile?.display_name || authState.profile?.email || 'D')
        .trim()
        .charAt(0)
        .toUpperCase()
    : null;

  const hasSuggestions =
    suggestions.sites.length > 0 || suggestions.restaurants.length > 0;

  const dismissSearch = () => {
    onFocusChange(false);
    Keyboard.dismiss();
  };

  return (
    <>
      {searchFocused && (
        <Pressable
          style={styles.dismissScrim}
          onPress={dismissSearch}
          accessibilityLabel={copy.closeLabel}
        />
      )}

      <View
        pointerEvents="box-none"
        style={[
          styles.container,
          { top: Math.max(topInset, 8) + 6 },
          isWideWeb ? styles.containerWide : styles.containerMobile,
        ]}
      >
        {/* Minimalist Floating Search Pill (Logo Mark Left · Clean Input · Spotless Avatar Right) */}
        <View
          style={[
            styles.searchPill,
            searchFocused && styles.searchPillFocused,
          ]}
        >
          <View style={styles.brandMarkWrap}>
            <BrandLogo variant="mark" size={50} />
          </View>

          <TextInput
            value={searchQuery}
            onChangeText={onChangeSearchQuery}
            onFocus={() => onFocusChange(true)}
            placeholder={copy.placeholder}
            placeholderTextColor={COLORS.inkMuted}
            returnKeyType="search"
            onSubmitEditing={() => {
              if (suggestions.sites.length > 0) {
                onSelectSite(suggestions.sites[0].site);
                dismissSearch();
              }
            }}
            style={[
              styles.searchInput,
              Platform.OS === 'web'
                ? ({ outlineStyle: 'none' } as object)
                : null,
            ]}
            accessibilityLabel={copy.placeholder}
          />

          {searchQuery.length > 0 && (
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => onChangeSearchQuery('')}
              hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
              style={styles.clearBtn}
              accessibilityLabel={copy.closeLabel}
            >
              <X size={14} color={COLORS.inkSecondary} strokeWidth={2.2} />
            </TouchableOpacity>
          )}

          {/* Clean Circular Avatar Button (Zero Clutter Dots) */}
          <TouchableOpacity
            activeOpacity={0.82}
            onPress={() => {
              dismissSearch();
              onOpenAvatarMenu();
            }}
            style={[
              styles.avatarBtn,
              authState.isAuthenticated && styles.avatarBtnAuthenticated,
            ]}
            accessibilityLabel="Account & Settings"
          >
            {avatarInitial ? (
              <Text style={styles.avatarInitialText}>{avatarInitial}</Text>
            ) : (
              <User size={16} color={COLORS.inkSecondary} strokeWidth={1.95} />
            )}
          </TouchableOpacity>
        </View>

        {/* Flat Apple-Style Autocomplete Dropdown (Real Photo Thumbnails · No Gray Header Strip · No Distance Pills) */}
        {searchFocused && (
          <View style={styles.dropdownCard}>
            <View style={styles.dropdownHeader}>
              <Text style={styles.dropdownHeaderText}>
                {suggestions.mode === 'nearby'
                  ? copy.nearbyHeader
                  : copy.resultsHeader}
              </Text>
              <TouchableOpacity
                onPress={dismissSearch}
                hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
                activeOpacity={0.75}
              >
                <Text style={styles.dropdownCloseText}>{copy.closeLabel}</Text>
              </TouchableOpacity>
            </View>

            {hasSuggestions ? (
              <ScrollView
                keyboardShouldPersistTaps="handled"
                style={styles.dropdownScroll}
                showsVerticalScrollIndicator={false}
              >
                {suggestions.sites.map((item, idx) => {
                  const localized =
                    item.site.translations[selectedLanguage] ||
                    item.site.translations.vi;
                  const shortArea =
                    item.site.district ||
                    item.site.city.split('·')[0].trim();
                  const showDivider =
                    idx < suggestions.sites.length - 1 ||
                    suggestions.restaurants.length > 0;

                  return (
                    <View key={item.site.id}>
                      <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={() => {
                          onSelectSite(item.site);
                          dismissSearch();
                        }}
                        style={styles.suggestionRow}
                      >
                        <Image
                          source={{ uri: item.site.coverImage }}
                          style={styles.suggestionThumb}
                          resizeMode="cover"
                        />
                        <View style={styles.suggestionBody}>
                          <Text
                            style={styles.suggestionTitle}
                            numberOfLines={1}
                          >
                            {localized.name}
                          </Text>
                          <Text style={styles.suggestionSub} numberOfLines={1}>
                            {shortArea} ·{' '}
                            {copy.formatMinutes(item.estimatedWalkingSeconds)}
                          </Text>
                        </View>
                        <Text style={styles.distanceText}>
                          {formatDistance(item.distanceMeters)}
                        </Text>
                      </TouchableOpacity>
                      {showDivider && <View style={styles.insetHairline} />}
                    </View>
                  );
                })}

                {suggestions.restaurants.map((food, idx) => {
                  const showDivider = idx < suggestions.restaurants.length - 1;
                  return (
                    <View key={`${food.parentSite.id}-${food.restaurant.id}`}>
                      <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={() => {
                          onSelectRestaurant(food.restaurant, food.parentSite);
                          dismissSearch();
                        }}
                        style={styles.suggestionRow}
                      >
                        {food.restaurant.imageUrl ? (
                          <Image
                            source={{ uri: food.restaurant.imageUrl }}
                            style={styles.suggestionThumb}
                            resizeMode="cover"
                          />
                        ) : (
                          <View style={styles.suggestionThumbFoodFallback}>
                            <Utensils
                              size={16}
                              color={COLORS.amber}
                              strokeWidth={1.85}
                            />
                          </View>
                        )}
                        <View style={styles.suggestionBody}>
                          <Text
                            style={styles.suggestionTitle}
                            numberOfLines={1}
                          >
                            {food.restaurant.name}
                          </Text>
                          <Text style={styles.suggestionSub} numberOfLines={1}>
                            {food.restaurant.cuisine} · {copy.nearPrefix}{' '}
                            {food.parentName}
                          </Text>
                        </View>
                        <Text style={styles.distanceText}>
                          {formatDistance(food.distanceMeters)}
                        </Text>
                      </TouchableOpacity>
                      {showDivider && <View style={styles.insetHairline} />}
                    </View>
                  );
                })}
              </ScrollView>
            ) : (
              <View style={styles.emptyBox}>
                <MapPin size={15} color={COLORS.inkMuted} strokeWidth={1.9} />
                <Text style={styles.emptyText}>
                  {copy.emptyResult(searchQuery.trim())}
                </Text>
              </View>
            )}
          </View>
        )}

        {/* Streamlined Quick Filter Chips (Single Primary Accent: AI Tour · Tap Active Category to Clear) */}
        {(!searchFocused || isWideWeb) && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.chipsRow}
            style={styles.chipsScroll}
          >
            {/* Single Highlighted CTA Chip: AI Smart Tour */}
            <TouchableOpacity
              activeOpacity={0.84}
              onPress={onOpenSmartTour}
              style={[styles.chip, styles.chipTourAi]}
            >
              <Sparkles
                size={12.5}
                color={COLORS.onAccent}
                strokeWidth={2.2}
              />
              <Text style={styles.chipTourAiText}>{copy.aiTourChip}</Text>
            </TouchableOpacity>

            {/* Multi-Day Saved & TOPTW+ILS Itinerary Hub */}
            {onOpenMultiDayItinerary && (
              <TouchableOpacity
                activeOpacity={0.84}
                onPress={onOpenMultiDayItinerary}
                style={styles.chip}
              >
                <CalendarDays
                  size={12.5}
                  color={COLORS.accent}
                  strokeWidth={2}
                />
                <Text style={styles.chipText}>
                  {copy.multiDayChip}
                  {savedItinerariesCount > 0 ? ` (${savedItinerariesCount})` : ''}
                </Text>
              </TouchableOpacity>
            )}

            {/* Nearby < 3km Toggle */}
            <TouchableOpacity
              activeOpacity={0.82}
              onPress={onToggleNearbyOnly}
              style={[styles.chip, nearbyOnlyActive && styles.chipActive]}
            >
              <Compass
                size={12.5}
                color={nearbyOnlyActive ? COLORS.onAccent : COLORS.inkSecondary}
                strokeWidth={2}
              />
              <Text
                style={[
                  styles.chipText,
                  nearbyOnlyActive && styles.chipTextActive,
                ]}
              >
                {copy.nearbyChip}
              </Text>
            </TouchableOpacity>

            {/* Toggleable Category Chips (no redundant "All" chip) */}
            {QUICK_CATEGORY_IDS.map((catId) => {
              const active = selectedCategory === catId;
              return (
                <TouchableOpacity
                  key={catId}
                  activeOpacity={0.82}
                  onPress={() => onSelectCategory(active ? 'all' : catId)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text
                    style={[styles.chipText, active && styles.chipTextActive]}
                  >
                    {copy.categories[catId]}
                  </Text>
                </TouchableOpacity>
              );
            })}

            {/* Restaurants Pin Toggle */}
            <TouchableOpacity
              activeOpacity={0.82}
              onPress={onToggleRestaurantsOnMap}
              style={[
                styles.chip,
                showRestaurantsOnMap && styles.chipFoodActive,
              ]}
            >
              <Utensils
                size={12}
                color={showRestaurantsOnMap ? COLORS.amber : COLORS.inkSecondary}
                strokeWidth={2}
              />
              <Text
                style={[
                  styles.chipText,
                  showRestaurantsOnMap && styles.chipFoodTextActive,
                ]}
              >
                {copy.foodChip}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        )}
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  dismissScrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 24,
    backgroundColor: 'rgba(20, 46, 38, 0.10)',
  },
  container: {
    position: 'absolute',
    zIndex: 30,
    gap: 8,
  },
  containerMobile: {
    left: SPACING.md,
    right: SPACING.md,
  },
  containerWide: {
    left: SPACING.lg,
    width: 404,
  },
  searchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    paddingLeft: 8,
    paddingRight: 7,
    gap: 10,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.97)',
    borderWidth: 1,
    borderColor: COLORS.border,
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
        } as object)
      : {}),
    ...SHADOWS.floating,
  },
  searchPillFocused: {
    borderColor: COLORS.accent,
    backgroundColor: COLORS.surface,
  },
  brandMarkWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F5F5F0',
    borderWidth: 1,
    borderColor: COLORS.hairline,
    overflow: 'hidden',
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '500',
    color: COLORS.ink,
    paddingVertical: 6,
  },
  clearBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceMuted,
  },
  avatarBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceTint,
  },
  avatarBtnAuthenticated: {
    backgroundColor: COLORS.accent,
  },
  avatarInitialText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  dropdownCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    maxHeight: 356,
    ...SHADOWS.floating,
  },
  dropdownHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 6,
  },
  dropdownHeaderText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  dropdownCloseText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.accent,
  },
  dropdownScroll: {
    maxHeight: 312,
    paddingBottom: 4,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  insetHairline: {
    height: 1,
    backgroundColor: COLORS.hairline,
    marginLeft: 68,
    marginRight: 14,
  },
  suggestionThumb: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceMuted,
  },
  suggestionThumbFoodFallback: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.amberBg,
  },
  suggestionBody: {
    flex: 1,
    gap: 2,
  },
  suggestionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
    letterSpacing: -0.1,
  },
  suggestionSub: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  distanceText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  emptyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  emptyText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.inkMuted,
  },
  chipsScroll: {
    flexGrow: 0,
  },
  chipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderWidth: 1,
    borderColor: COLORS.border,
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
        } as object)
      : {}),
    ...SHADOWS.card,
  },
  chipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  chipTextActive: {
    color: COLORS.onAccent,
  },
  chipTourAi: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  chipTourAiText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  chipFoodActive: {
    backgroundColor: COLORS.amberBg,
    borderColor: COLORS.amberBorder,
  },
  chipFoodTextActive: {
    color: COLORS.amber,
  },
});
