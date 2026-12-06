import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Utensils,
  X,
} from 'lucide-react-native';
import { HeritageSite } from '../../types/heritage';
import {
  calculateDistanceMeters,
  formatDistance,
  normalizeVietnamese,
} from '../../utils/geoUtils';
import { ADMIN_SANS_FONT, COLORS, RADII, SHADOWS, SPACING } from '../../theme';
import {
  AdminRegionFilter,
  FlattenedRestaurant,
  REGION_OPTIONS,
  classifySiteRegion,
} from './adminTypes';

export interface AdminDiningTabProps {
  sites: HeritageSite[];
  userLocation?: [number, number];
  canDelete?: boolean;
  onCreateRestaurant: () => void;
  onEditRestaurant: (item: FlattenedRestaurant) => void;
  onDeleteRestaurant: (item: FlattenedRestaurant) => void;
}

interface DiningRowProps {
  item: FlattenedRestaurant;
  isGrid: boolean;
  canDelete: boolean;
  onEdit: (item: FlattenedRestaurant) => void;
  onDelete: (item: FlattenedRestaurant) => void;
}

const DEFAULT_HCMC_CENTER: [number, number] = [10.7775, 106.699];

const RATING_OPTIONS = [
  { value: 0, label: 'Mọi mức sao' },
  { value: 4.5, label: 'Từ 4.5 ★ trở lên' },
  { value: 4.7, label: 'Từ 4.7 ★ trở lên' },
  { value: 4.8, label: 'Từ 4.8 ★ trở lên' },
] as const;

const AdminDiningRow = memo<DiningRowProps>(
  ({ item, isGrid, canDelete, onEdit, onDelete }) => {
    return (
      <View style={[styles.card, isGrid && styles.cardGrid]}>
        <View style={styles.cardBody}>
          <Text style={styles.title} numberOfLines={1}>
            {item.restaurant.name}
          </Text>
          <Text style={styles.cuisineLine} numberOfLines={1}>
            {item.restaurant.cuisine}
            {item.restaurant.priceRange
              ? ` · ${item.restaurant.priceRange}`
              : ''}
          </Text>

          <View style={styles.infoLine}>
            <Star size={11.5} color={COLORS.amberStar} fill={COLORS.amberStar} />
            <Text style={styles.ratingText}>
              {item.restaurant.rating.toFixed(1)}
            </Text>
            <Text style={styles.metaDot}>·</Text>
            <Text style={styles.subMeta} numberOfLines={1}>
              Gần {item.siteName}
            </Text>
          </View>
        </View>

        <View style={styles.actionsCol}>
          <TouchableOpacity
            onPress={() => onEdit(item)}
            style={styles.iconBtn}
            activeOpacity={0.8}
            accessibilityLabel="Chỉnh sửa quán ăn"
          >
            <Edit3 size={15} color={COLORS.ink} strokeWidth={2} />
          </TouchableOpacity>
          {canDelete && (
            <TouchableOpacity
              onPress={() => onDelete(item)}
              style={[styles.iconBtn, styles.iconBtnDanger]}
              activeOpacity={0.8}
              accessibilityLabel="Xóa quán ăn"
            >
              <Trash2 size={15} color={COLORS.danger} strokeWidth={2} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }
);

AdminDiningRow.displayName = 'AdminDiningRow';

export const AdminDiningTab: React.FC<AdminDiningTabProps> = ({
  sites,
  userLocation = DEFAULT_HCMC_CENTER,
  canDelete = true,
  onCreateRestaurant,
  onEditRestaurant,
  onDeleteRestaurant,
}) => {
  const { width: windowWidth } = useWindowDimensions();
  const numColumns = windowWidth >= 900 ? 2 : 1;

  const [rawSearch, setRawSearch] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [searchFocused, setSearchFocused] = useState<boolean>(false);
  const [regionFilter, setRegionFilter] = useState<AdminRegionFilter>('all');
  const [minRating, setMinRating] = useState<number>(0);
  const [openFilterMenu, setOpenFilterMenu] = useState<
    'region' | 'rating' | null
  >(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(normalizeVietnamese(rawSearch));
    }, 150);
    return () => clearTimeout(t);
  }, [rawSearch]);

  // Đóng dropdown khi nhấn Escape trên Web
  useEffect(() => {
    if (Platform.OS !== 'web' || (!searchFocused && !openFilterMenu)) return;
    const win = globalThis as unknown as {
      addEventListener?: (ev: string, fn: (e: { key?: string }) => void) => void;
      removeEventListener?: (ev: string, fn: (e: { key?: string }) => void) => void;
    };
    if (!win.addEventListener || !win.removeEventListener) return;
    const onKeyDown = (e: { key?: string }) => {
      if (e.key === 'Escape') {
        setSearchFocused(false);
        setOpenFilterMenu(null);
      }
    };
    win.addEventListener('keydown', onKeyDown);
    return () => win.removeEventListener?.('keydown', onKeyDown);
  }, [searchFocused, openFilterMenu]);

  const allRestaurants = useMemo<
    Array<FlattenedRestaurant & { distanceMeters: number }>
  >(() => {
    const items: Array<FlattenedRestaurant & { distanceMeters: number }> = [];
    for (let i = 0; i < sites.length; i++) {
      const site = sites[i];
      const siteName = site.translations.vi.name;
      const siteRegion = classifySiteRegion(site);
      const list = site.nearbyRestaurants || [];
      for (let j = 0; j < list.length; j++) {
        const rest = list[j];
        const dist = calculateDistanceMeters(
          userLocation[0],
          userLocation[1],
          Number.isFinite(rest.lat) ? rest.lat : site.lat,
          Number.isFinite(rest.lng) ? rest.lng : site.lng
        );
        items.push({
          siteId: site.id,
          siteName,
          siteRegion,
          restaurant: rest,
          distanceMeters: dist,
        });
      }
    }
    return items;
  }, [sites, userLocation]);

  // Gợi ý thông minh khi chạm thanh tìm kiếm (5 quán gần nhất khi rỗng, Top 6 khớp khi nhập)
  const searchSuggestions = useMemo(() => {
    const q = normalizeVietnamese(rawSearch);
    if (!q) {
      return [...allRestaurants]
        .sort((a, b) => a.distanceMeters - b.distanceMeters)
        .slice(0, 5);
    }

    const scored: Array<
      FlattenedRestaurant & { distanceMeters: number; score: number }
    > = [];
    for (const item of allRestaurants) {
      const nameNorm = normalizeVietnamese(item.restaurant.name);
      const cuisineNorm = normalizeVietnamese(item.restaurant.cuisine);
      const siteNorm = normalizeVietnamese(
        `${item.siteName} ${item.restaurant.address || ''}`
      );
      if (nameNorm.startsWith(q)) {
        scored.push({ ...item, score: 3 });
      } else if (nameNorm.includes(q)) {
        scored.push({ ...item, score: 2 });
      } else if (cuisineNorm.includes(q) || siteNorm.includes(q)) {
        scored.push({ ...item, score: 1 });
      }
    }

    return scored
      .sort((a, b) => b.score - a.score || a.distanceMeters - b.distanceMeters)
      .slice(0, 6);
  }, [rawSearch, allRestaurants]);

  const filtered = useMemo(() => {
    return allRestaurants.filter((item) => {
      if (regionFilter !== 'all' && item.siteRegion !== regionFilter) {
        return false;
      }
      if (minRating > 0 && (item.restaurant.rating || 0) < minRating) {
        return false;
      }
      if (!debouncedSearch) return true;
      const haystack = normalizeVietnamese(
        `${item.restaurant.name} ${item.restaurant.cuisine} ${item.siteName} ${item.restaurant.address || ''}`
      );
      return haystack.includes(debouncedSearch);
    });
  }, [allRestaurants, regionFilter, minRating, debouncedSearch]);

  const renderItem = useCallback(
    ({ item }: { item: FlattenedRestaurant }) => (
      <AdminDiningRow
        item={item}
        isGrid={numColumns > 1}
        canDelete={canDelete}
        onEdit={onEditRestaurant}
        onDelete={onDeleteRestaurant}
      />
    ),
    [canDelete, numColumns, onDeleteRestaurant, onEditRestaurant]
  );

  const keyExtractor = useCallback(
    (item: FlattenedRestaurant) => `${item.siteId}-${item.restaurant.id}`,
    []
  );

  const hasAnyFilter =
    regionFilter !== 'all' || minRating > 0 || rawSearch.trim().length > 0;
  const activeRegionLabel =
    regionFilter === 'all'
      ? `Tất cả khu vực (${filtered.length})`
      : `${REGION_OPTIONS.find((r) => r.id === regionFilter)?.shortLabel || 'Khu vực'} (${filtered.length})`;
  const activeRatingLabel =
    minRating === 0 ? 'Mọi mức sao' : `≥ ${minRating.toFixed(1)} ★`;

  const closeAllOverlays = () => {
    setSearchFocused(false);
    setOpenFilterMenu(null);
    Keyboard.dismiss();
  };

  const handleSelectSuggestion = (item: FlattenedRestaurant) => {
    setRawSearch(item.restaurant.name);
    setDebouncedSearch(normalizeVietnamese(item.restaurant.name));
    setSearchFocused(false);
    Keyboard.dismiss();
  };

  return (
    <View style={styles.root}>
      <View style={styles.stickyControlsOuter}>
        <View style={styles.stickyControlsInner}>
          <View style={styles.toolbarRow}>
            <View
              style={[
                styles.searchPill,
                searchFocused && styles.searchPillFocused,
              ]}
            >
              <Search
                size={15}
                color={searchFocused ? COLORS.accentDeep : COLORS.inkMuted}
              />
              <TextInput
                value={rawSearch}
                onChangeText={setRawSearch}
                onFocus={() => {
                  setOpenFilterMenu(null);
                  setSearchFocused(true);
                }}
                placeholder="Tìm tên quán, món ăn, di tích gần (có hoặc không dấu)…"
                placeholderTextColor={COLORS.inkMuted}
                style={styles.searchInput}
                returnKeyType="search"
                onSubmitEditing={() => setSearchFocused(false)}
              />
              {rawSearch.length > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    setRawSearch('');
                    setDebouncedSearch('');
                  }}
                  hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
                >
                  <X size={15} color={COLORS.inkMuted} />
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                closeAllOverlays();
                onCreateRestaurant();
              }}
              style={styles.addBtn}
            >
              <Plus size={15} color={COLORS.onAccent} strokeWidth={2.3} />
              <Text style={styles.addBtnText}>Thêm</Text>
            </TouchableOpacity>
          </View>

          {/* Compact 1-Row Dropdown Filter Bar */}
          <View style={styles.filterBarRow}>
            <TouchableOpacity
              activeOpacity={0.82}
              onPress={() => {
                setSearchFocused(false);
                Keyboard.dismiss();
                setOpenFilterMenu((prev) =>
                  prev === 'region' ? null : 'region'
                );
              }}
              style={[
                styles.dropdownTrigger,
                (openFilterMenu === 'region' || regionFilter !== 'all') &&
                  styles.dropdownTriggerActive,
              ]}
            >
              <Text
                style={[
                  styles.dropdownTriggerText,
                  (openFilterMenu === 'region' || regionFilter !== 'all') &&
                    styles.dropdownTriggerTextActive,
                ]}
                numberOfLines={1}
              >
                {activeRegionLabel}
              </Text>
              {openFilterMenu === 'region' ? (
                <ChevronUp size={15} color={COLORS.accentDeep} />
              ) : (
                <ChevronDown
                  size={15}
                  color={
                    regionFilter !== 'all'
                      ? COLORS.accentDeep
                      : COLORS.inkSecondary
                  }
                />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.82}
              onPress={() => {
                setSearchFocused(false);
                Keyboard.dismiss();
                setOpenFilterMenu((prev) =>
                  prev === 'rating' ? null : 'rating'
                );
              }}
              style={[
                styles.dropdownTrigger,
                (openFilterMenu === 'rating' || minRating > 0) &&
                  styles.dropdownTriggerActive,
              ]}
            >
              <Text
                style={[
                  styles.dropdownTriggerText,
                  (openFilterMenu === 'rating' || minRating > 0) &&
                    styles.dropdownTriggerTextActive,
                ]}
                numberOfLines={1}
              >
                {activeRatingLabel}
              </Text>
              {openFilterMenu === 'rating' ? (
                <ChevronUp size={15} color={COLORS.accentDeep} />
              ) : (
                <ChevronDown
                  size={15}
                  color={
                    minRating > 0 ? COLORS.accentDeep : COLORS.inkSecondary
                  }
                />
              )}
            </TouchableOpacity>

            {hasAnyFilter && (
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  setRawSearch('');
                  setDebouncedSearch('');
                  setRegionFilter('all');
                  setMinRating(0);
                  closeAllOverlays();
                }}
                style={styles.resetIconBtn}
                accessibilityLabel="Đặt lại bộ lọc"
              >
                <RotateCcw size={14} color={COLORS.accentDeep} />
              </TouchableOpacity>
            )}
          </View>

          {/* Floating Smart Search Autocomplete Panel */}
          {searchFocused && (
            <View style={styles.floatingPanel}>
              <View style={styles.floatingHeader}>
                <Text style={styles.floatingEyebrow}>
                  {rawSearch.trim()
                    ? `Gợi ý khớp (${searchSuggestions.length})`
                    : 'Quán ăn gần vị trí hiện tại'}
                </Text>
                <TouchableOpacity
                  onPress={() => setSearchFocused(false)}
                  hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
                >
                  <Text style={styles.floatingCloseText}>Đóng</Text>
                </TouchableOpacity>
              </View>

              {searchSuggestions.length === 0 ? (
                <Text style={styles.floatingEmptyText}>
                  Không tìm thấy quán ăn khớp “{rawSearch.trim()}”
                </Text>
              ) : (
                searchSuggestions.map((item, idx) => (
                  <View
                    key={`${item.siteId}-${item.restaurant.id}`}
                    style={[
                      styles.suggestionRow,
                      idx > 0 && styles.dropdownItemBorder,
                    ]}
                  >
                    <TouchableOpacity
                      style={styles.suggestionMainBtn}
                      activeOpacity={0.8}
                      onPress={() => handleSelectSuggestion(item)}
                    >
                      <View style={styles.suggestionIconBox}>
                        <Utensils size={15} color={COLORS.accentDeep} />
                      </View>
                      <View style={styles.suggestionTextCol}>
                        <Text style={styles.suggestionTitle} numberOfLines={1}>
                          {item.restaurant.name}
                        </Text>
                        <View style={styles.suggestionMetaRow}>
                          <Text style={styles.suggestionMeta} numberOfLines={1}>
                            {item.restaurant.cuisine} ·{' '}
                            {formatDistance(item.distanceMeters)}
                          </Text>
                          <Star
                            size={10.5}
                            color={COLORS.amberStar}
                            fill={COLORS.amberStar}
                          />
                          <Text style={styles.suggestionRating}>
                            {item.restaurant.rating.toFixed(1)}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => {
                        setSearchFocused(false);
                        Keyboard.dismiss();
                        onEditRestaurant(item);
                      }}
                      style={styles.suggestionEditBtn}
                      activeOpacity={0.8}
                    >
                      <Edit3 size={13} color={COLORS.accentDeep} />
                      <Text style={styles.suggestionEditText}>Sửa</Text>
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </View>
          )}

          {/* Region Dropdown Menu */}
          {openFilterMenu === 'region' && (
            <View style={styles.floatingPanel}>
              {REGION_OPTIONS.map((reg, idx) => {
                const active = regionFilter === reg.id;
                return (
                  <TouchableOpacity
                    key={reg.id}
                    activeOpacity={0.82}
                    onPress={() => {
                      setRegionFilter(reg.id);
                      setOpenFilterMenu(null);
                    }}
                    style={[
                      styles.dropdownItem,
                      idx > 0 && styles.dropdownItemBorder,
                      active && styles.dropdownItemActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dropdownItemText,
                        active && styles.dropdownItemTextActive,
                      ]}
                    >
                      {reg.id === 'all' ? 'Tất cả khu vực' : reg.label}
                    </Text>
                    {active && (
                      <Check
                        size={15}
                        color={COLORS.accentDeep}
                        strokeWidth={2.4}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Rating Dropdown Menu */}
          {openFilterMenu === 'rating' && (
            <View style={styles.floatingPanel}>
              {RATING_OPTIONS.map((opt, idx) => {
                const active = minRating === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    activeOpacity={0.82}
                    onPress={() => {
                      setMinRating(opt.value);
                      setOpenFilterMenu(null);
                    }}
                    style={[
                      styles.dropdownItem,
                      idx > 0 && styles.dropdownItemBorder,
                      active && styles.dropdownItemActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dropdownItemText,
                        active && styles.dropdownItemTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                    {active && (
                      <Check
                        size={15}
                        color={COLORS.accentDeep}
                        strokeWidth={2.4}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>
      </View>

      <View style={styles.listStage}>
        {(searchFocused || openFilterMenu !== null) && (
          <Pressable
            style={styles.dismissBackdrop}
            onPress={closeAllOverlays}
            accessibilityLabel="Đóng bảng gợi ý"
          />
        )}

        <FlatList
          key={`admin-dining-cols-${numColumns}`}
          data={filtered}
          numColumns={numColumns}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          columnWrapperStyle={numColumns > 1 ? styles.gridRow : undefined}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          updateCellsBatchingPeriod={40}
          windowSize={5}
          removeClippedSubviews={Platform.OS !== 'web'}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>
                Không tìm thấy quán ăn phù hợp
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setRawSearch('');
                  setDebouncedSearch('');
                  setRegionFilter('all');
                  setMinRating(0);
                }}
                style={styles.resetBtn}
                activeOpacity={0.8}
              >
                <Text style={styles.resetBtnText}>Đặt lại bộ lọc</Text>
              </TouchableOpacity>
            </View>
          }
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  stickyControlsOuter: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm + 4,
    alignItems: 'center',
    zIndex: 40,
  },
  stickyControlsInner: {
    width: '100%',
    maxWidth: 1120,
    gap: 9,
    position: 'relative',
  },
  toolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  searchPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    paddingHorizontal: 12,
    height: 42,
  },
  searchPillFocused: {
    borderColor: COLORS.accent,
    backgroundColor: COLORS.surface,
  },
  searchInput: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    color: COLORS.ink,
    paddingVertical: 0,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.accent,
    borderRadius: RADII.lg,
    paddingHorizontal: 14,
    height: 42,
    justifyContent: 'center',
  },
  addBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  filterBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dropdownTrigger: {
    flex: 1,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: RADII.md,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  dropdownTriggerActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accentBorder,
  },
  dropdownTriggerText: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  dropdownTriggerTextActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  resetIconBtn: {
    width: 38,
    height: 38,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingPanel: {
    position: 'absolute',
    top: 94,
    left: 0,
    right: 0,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    overflow: 'hidden',
    zIndex: 60,
    ...SHADOWS.floating,
  },
  floatingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 13,
    paddingVertical: 9,
    backgroundColor: COLORS.bg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  floatingEyebrow: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  floatingCloseText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  floatingEmptyText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    color: COLORS.inkMuted,
    padding: 14,
    textAlign: 'center',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  suggestionMainBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  suggestionIconBox: {
    width: 38,
    height: 38,
    borderRadius: RADII.sm + 2,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  suggestionTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  suggestionMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  suggestionMeta: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkMuted,
    flexShrink: 1,
  },
  suggestionRating: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  suggestionEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    height: 32,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  suggestionEditText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  dropdownItemBorder: {
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  dropdownItemActive: {
    backgroundColor: COLORS.accentSoft,
  },
  dropdownItemText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  dropdownItemTextActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  listStage: {
    flex: 1,
    position: 'relative',
  },
  dismissBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 20,
    backgroundColor: COLORS.hairline,
  },
  listContent: {
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
    padding: SPACING.lg,
    gap: 10,
    paddingBottom: SPACING.xxl + 12,
  },
  gridRow: {
    gap: 12,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 13,
    ...SHADOWS.card,
  },
  cardGrid: {
    flex: 1,
  },
  cardBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  title: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  cuisineLine: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  infoLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  ratingText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  metaDot: {
    fontSize: 11,
    color: COLORS.borderStrong,
  },
  subMeta: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkMuted,
  },
  actionsCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: RADII.md,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnDanger: {
    backgroundColor: COLORS.dangerBg,
    borderColor: COLORS.dangerBorder,
  },
  emptyBox: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 28,
    alignItems: 'center',
    gap: 10,
  },
  emptyTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  resetBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  resetBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
});

export default AdminDiningTab;
