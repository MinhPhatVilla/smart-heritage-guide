import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Image,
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
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react-native';
import { HeritageCategory, HeritageSite } from '../../types/heritage';
import {
  calculateDistanceMeters,
  formatDistance,
  normalizeVietnamese,
} from '../../utils/geoUtils';
import { getOptimizedThumbUrl } from '../../utils/imageUtils';
import { ADMIN_SANS_FONT, COLORS, RADII, SHADOWS, SPACING } from '../../theme';
import {
  AdminRegionFilter,
  CATEGORY_OPTIONS,
  REGION_OPTIONS,
  classifySiteRegion,
  getCategoryLabel,
} from './adminTypes';

export interface AdminSitesTabProps {
  sites: HeritageSite[];
  userLocation?: [number, number];
  initialRegionFilter?: AdminRegionFilter;
  canDelete?: boolean;
  onCreateSite: () => void;
  onEditSite: (site: HeritageSite) => void;
  onDeleteSite: (site: HeritageSite) => void;
  onInspectOnMap: (site: HeritageSite) => void;
}

interface SiteRowProps {
  site: HeritageSite;
  isGrid: boolean;
  canDelete: boolean;
  onEdit: (site: HeritageSite) => void;
  onDelete: (site: HeritageSite) => void;
  onInspect: (site: HeritageSite) => void;
}

const DEFAULT_HCMC_CENTER: [number, number] = [10.7775, 106.699];

const LANG_CODES: Array<'vi' | 'en' | 'fr' | 'zh' | 'ja'> = [
  'vi',
  'en',
  'fr',
  'zh',
  'ja',
];

const AdminSiteRow = memo<SiteRowProps>(
  ({ site, isGrid, canDelete, onEdit, onDelete, onInspect }) => {
    const readyLangs = LANG_CODES.filter((code) => {
      const loc = site.translations?.[code];
      return Boolean(
        loc?.name?.trim() &&
          loc?.shortSummary?.trim() &&
          Array.isArray(loc?.audioScript) &&
          loc.audioScript.length > 0
      );
    }).length;

    return (
      <View style={[styles.card, isGrid && styles.cardGrid]}>
        <Image
          source={{ uri: getOptimizedThumbUrl(site.coverImage, 240) }}
          style={styles.thumb}
          resizeMode="cover"
        />
        <View style={styles.cardBody}>
          <Text style={styles.title} numberOfLines={2}>
            {site.translations.vi.name}
          </Text>
          <Text style={styles.metaLine} numberOfLines={1}>
            {site.city} · {getCategoryLabel(site.category)}
          </Text>
          <View style={styles.statsRow}>
            <Star size={11.5} color={COLORS.amberStar} fill={COLORS.amberStar} />
            <Text style={styles.ratingText}>{site.rating.toFixed(1)}</Text>
            <Text style={styles.metaDot}>·</Text>
            <Text style={styles.subMeta} numberOfLines={1}>
              {readyLangs}/5 ngôn ngữ · {site.nearbyRestaurants.length} quán
            </Text>
          </View>
        </View>

        <View style={styles.actionsCol}>
          <TouchableOpacity
            onPress={() => onInspect(site)}
            style={[styles.iconBtn, styles.iconBtnMap]}
            activeOpacity={0.8}
            accessibilityLabel="Xem trên bản đồ"
          >
            <MapPin size={15} color={COLORS.accentDeep} strokeWidth={2} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => onEdit(site)}
            style={styles.iconBtn}
            activeOpacity={0.8}
            accessibilityLabel="Chỉnh sửa di tích"
          >
            <Edit3 size={15} color={COLORS.ink} strokeWidth={2} />
          </TouchableOpacity>
          {canDelete && (
            <TouchableOpacity
              onPress={() => onDelete(site)}
              style={[styles.iconBtn, styles.iconBtnDanger]}
              activeOpacity={0.8}
              accessibilityLabel="Xóa di tích"
            >
              <Trash2 size={15} color={COLORS.danger} strokeWidth={2} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }
);

AdminSiteRow.displayName = 'AdminSiteRow';

export const AdminSitesTab: React.FC<AdminSitesTabProps> = ({
  sites,
  userLocation = DEFAULT_HCMC_CENTER,
  initialRegionFilter = 'all',
  canDelete = true,
  onCreateSite,
  onEditSite,
  onDeleteSite,
  onInspectOnMap,
}) => {
  const { width: windowWidth } = useWindowDimensions();
  const numColumns = windowWidth >= 900 ? 2 : 1;

  const [rawSearch, setRawSearch] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [searchFocused, setSearchFocused] = useState<boolean>(false);
  const [regionFilter, setRegionFilter] =
    useState<AdminRegionFilter>(initialRegionFilter);
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | HeritageCategory
  >('all');
  const [openFilterMenu, setOpenFilterMenu] = useState<
    'region' | 'category' | null
  >(null);

  useEffect(() => {
    setRegionFilter(initialRegionFilter);
  }, [initialRegionFilter]);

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

  const sitesWithDistance = useMemo(() => {
    return sites.map((site) => ({
      site,
      distanceMeters: calculateDistanceMeters(
        userLocation[0],
        userLocation[1],
        site.lat,
        site.lng
      ),
    }));
  }, [sites, userLocation]);

  // Gợi ý thông minh khi chạm thanh tìm kiếm (5 điểm gần nhất khi rỗng, Top 6 khớp khi nhập)
  const searchSuggestions = useMemo(() => {
    const q = normalizeVietnamese(rawSearch);
    if (!q) {
      return [...sitesWithDistance]
        .sort((a, b) => a.distanceMeters - b.distanceMeters)
        .slice(0, 5);
    }

    const scored: Array<{
      site: HeritageSite;
      distanceMeters: number;
      score: number;
    }> = [];
    for (const item of sitesWithDistance) {
      const nameNorm = normalizeVietnamese(item.site.translations.vi.name);
      const enNorm = normalizeVietnamese(item.site.translations.en?.name || '');
      const cityNorm = normalizeVietnamese(
        `${item.site.city} ${item.site.address || ''}`
      );
      if (nameNorm.startsWith(q) || enNorm.startsWith(q)) {
        scored.push({ ...item, score: 3 });
      } else if (nameNorm.includes(q) || enNorm.includes(q)) {
        scored.push({ ...item, score: 2 });
      } else if (cityNorm.includes(q) || item.site.id.toLowerCase().includes(q)) {
        scored.push({ ...item, score: 1 });
      }
    }

    return scored
      .sort((a, b) => b.score - a.score || a.distanceMeters - b.distanceMeters)
      .slice(0, 6);
  }, [rawSearch, sitesWithDistance]);

  const filteredSites = useMemo(() => {
    return sites.filter((site) => {
      if (regionFilter !== 'all' && classifySiteRegion(site) !== regionFilter) {
        return false;
      }
      if (categoryFilter !== 'all' && site.category !== categoryFilter) {
        return false;
      }
      if (!debouncedSearch) return true;
      const haystack = normalizeVietnamese(
        `${site.translations.vi.name} ${site.translations.en?.name || ''} ${site.city} ${site.address || ''} ${site.id}`
      );
      return haystack.includes(debouncedSearch);
    });
  }, [sites, regionFilter, categoryFilter, debouncedSearch]);

  const renderItem = useCallback(
    ({ item }: { item: HeritageSite }) => (
      <AdminSiteRow
        site={item}
        isGrid={numColumns > 1}
        canDelete={canDelete}
        onEdit={onEditSite}
        onDelete={onDeleteSite}
        onInspect={onInspectOnMap}
      />
    ),
    [canDelete, numColumns, onDeleteSite, onEditSite, onInspectOnMap]
  );

  const keyExtractor = useCallback((item: HeritageSite) => item.id, []);

  const hasAnyFilter =
    regionFilter !== 'all' || categoryFilter !== 'all' || rawSearch.trim().length > 0;
  const activeRegionLabel =
    regionFilter === 'all'
      ? 'Tất cả khu vực'
      : REGION_OPTIONS.find((r) => r.id === regionFilter)?.shortLabel || 'Khu vực';
  const activeCategoryLabel =
    categoryFilter === 'all'
      ? `Tất cả (${filteredSites.length})`
      : `${getCategoryLabel(categoryFilter)} (${filteredSites.length})`;

  const closeAllOverlays = () => {
    setSearchFocused(false);
    setOpenFilterMenu(null);
    Keyboard.dismiss();
  };

  const handleSelectSuggestion = (site: HeritageSite) => {
    setRawSearch(site.translations.vi.name);
    setDebouncedSearch(normalizeVietnamese(site.translations.vi.name));
    setSearchFocused(false);
    Keyboard.dismiss();
  };

  return (
    <View style={styles.root}>
      {/* Sticky Smart Search & Compact Dropdown Filters */}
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
                placeholder="Tìm di tích, quận, địa chỉ (có hoặc không dấu)…"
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
                onCreateSite();
              }}
              style={styles.addBtn}
            >
              <Plus size={15} color={COLORS.onAccent} strokeWidth={2.3} />
              <Text style={styles.addBtnText}>Thêm</Text>
            </TouchableOpacity>
          </View>

          {/* Compact 1-Row Dropdown Filter Bar (replaces overflowing horizontal chips) */}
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
                  prev === 'category' ? null : 'category'
                );
              }}
              style={[
                styles.dropdownTrigger,
                (openFilterMenu === 'category' || categoryFilter !== 'all') &&
                  styles.dropdownTriggerActive,
              ]}
            >
              <Text
                style={[
                  styles.dropdownTriggerText,
                  (openFilterMenu === 'category' ||
                    categoryFilter !== 'all') &&
                    styles.dropdownTriggerTextActive,
                ]}
                numberOfLines={1}
              >
                {activeCategoryLabel}
              </Text>
              {openFilterMenu === 'category' ? (
                <ChevronUp size={15} color={COLORS.accentDeep} />
              ) : (
                <ChevronDown
                  size={15}
                  color={
                    categoryFilter !== 'all'
                      ? COLORS.accentDeep
                      : COLORS.inkSecondary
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
                  setCategoryFilter('all');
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
                    : 'Gần vị trí hiện tại'}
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
                  Không tìm thấy di tích khớp “{rawSearch.trim()}”
                </Text>
              ) : (
                searchSuggestions.map(({ site, distanceMeters }, idx) => (
                  <View
                    key={site.id}
                    style={[
                      styles.suggestionRow,
                      idx > 0 && styles.dropdownItemBorder,
                    ]}
                  >
                    <TouchableOpacity
                      style={styles.suggestionMainBtn}
                      activeOpacity={0.8}
                      onPress={() => handleSelectSuggestion(site)}
                    >
                      <Image
                        source={{ uri: site.coverImage }}
                        style={styles.suggestionThumb}
                        resizeMode="cover"
                      />
                      <View style={styles.suggestionTextCol}>
                        <Text style={styles.suggestionTitle} numberOfLines={1}>
                          {site.translations.vi.name}
                        </Text>
                        <View style={styles.suggestionMetaRow}>
                          <Text style={styles.suggestionMeta} numberOfLines={1}>
                            {site.city} · {formatDistance(distanceMeters)}
                          </Text>
                          <Star
                            size={10.5}
                            color={COLORS.amberStar}
                            fill={COLORS.amberStar}
                          />
                          <Text style={styles.suggestionRating}>
                            {site.rating.toFixed(1)}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => {
                        setSearchFocused(false);
                        Keyboard.dismiss();
                        onEditSite(site);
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

          {/* Category Dropdown Menu */}
          {openFilterMenu === 'category' && (
            <View style={styles.floatingPanel}>
              <TouchableOpacity
                activeOpacity={0.82}
                onPress={() => {
                  setCategoryFilter('all');
                  setOpenFilterMenu(null);
                }}
                style={[
                  styles.dropdownItem,
                  categoryFilter === 'all' && styles.dropdownItemActive,
                ]}
              >
                <Text
                  style={[
                    styles.dropdownItemText,
                    categoryFilter === 'all' && styles.dropdownItemTextActive,
                  ]}
                >
                  Tất cả danh mục
                </Text>
                {categoryFilter === 'all' && (
                  <Check
                    size={15}
                    color={COLORS.accentDeep}
                    strokeWidth={2.4}
                  />
                )}
              </TouchableOpacity>

              {CATEGORY_OPTIONS.map((cat) => {
                const active = categoryFilter === cat.id;
                return (
                  <TouchableOpacity
                    key={cat.id}
                    activeOpacity={0.82}
                    onPress={() => {
                      setCategoryFilter(cat.id);
                      setOpenFilterMenu(null);
                    }}
                    style={[
                      styles.dropdownItem,
                      styles.dropdownItemBorder,
                      active && styles.dropdownItemActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dropdownItemText,
                        active && styles.dropdownItemTextActive,
                      ]}
                    >
                      {cat.label}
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

      {/* Tap-outside backdrop when any dropdown/search suggestion is open */}
      <View style={styles.listStage}>
        {(searchFocused || openFilterMenu !== null) && (
          <Pressable
            style={styles.dismissBackdrop}
            onPress={closeAllOverlays}
            accessibilityLabel="Đóng bảng gợi ý"
          />
        )}

        <FlatList
          key={`admin-sites-cols-${numColumns}`}
          data={filteredSites}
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
                Không có di tích khớp bộ lọc
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setRawSearch('');
                  setDebouncedSearch('');
                  setRegionFilter('all');
                  setCategoryFilter('all');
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
  suggestionThumb: {
    width: 40,
    height: 40,
    borderRadius: RADII.sm + 2,
    backgroundColor: COLORS.surfaceMuted,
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
    padding: 12,
    ...SHADOWS.card,
  },
  cardGrid: {
    flex: 1,
  },
  thumb: {
    width: 60,
    height: 60,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceMuted,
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
    lineHeight: 19,
  },
  metaLine: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  statsRow: {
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
    fontVariant: ['tabular-nums'],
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
  iconBtnMap: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accentBorder,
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

export default AdminSitesTab;
