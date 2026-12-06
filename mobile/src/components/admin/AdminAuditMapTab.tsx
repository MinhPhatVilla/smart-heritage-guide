import React, { useEffect, useMemo, useState } from 'react';
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Edit3,
  Image as ImageIcon,
  MapPin,
  Plus,
  Star,
  Utensils,
  X,
} from 'lucide-react-native';
import { HeritageSite } from '../../types/heritage';
import { MapExplorer } from '../MapExplorer';
import { ADMIN_SANS_FONT, COLORS, RADII, SHADOWS, SPACING } from '../../theme';
import {
  AdminRegionFilter,
  classifySiteRegion,
  getCategoryLabel,
} from './adminTypes';

export interface AdminAuditMapTabProps {
  sites: HeritageSite[];
  userLocation: [number, number];
  isVisible: boolean;
  focusedSite: HeritageSite | null;
  onClearFocusedSite: () => void;
  onEditSite: (site: HeritageSite) => void;
  onCreateSite: () => void;
  onCreateRestaurantForSite: (siteId: string) => void;
}

const REGION_JUMPS: Array<{
  id: AdminRegionFilter;
  label: string;
  center: [number, number];
}> = [
  { id: 'all', label: 'Tất cả', center: [10.7769, 106.7009] },
  { id: 'hcm_core', label: 'TP.HCM', center: [10.7769, 106.7009] },
  { id: 'binh_duong', label: 'Bình Dương', center: [10.9804, 106.6519] },
  { id: 'vung_tau', label: 'Vũng Tàu', center: [10.346, 107.0843] },
  { id: 'con_dao', label: 'Côn Đảo', center: [8.683, 106.606] },
];

const NOOP = () => {};

export const AdminAuditMapTab: React.FC<AdminAuditMapTabProps> = ({
  sites,
  userLocation,
  isVisible,
  focusedSite,
  onClearFocusedSite,
  onEditSite,
  onCreateSite,
  onCreateRestaurantForSite,
}) => {
  const [regionFilter, setRegionFilter] = useState<AdminRegionFilter>('all');
  const [mapFocusCoord, setMapFocusCoord] =
    useState<[number, number]>(userLocation);
  const [inspectedSite, setInspectedSite] = useState<HeritageSite | null>(
    focusedSite
  );

  useEffect(() => {
    if (!focusedSite) return;
    setRegionFilter('all');
    setMapFocusCoord([focusedSite.lat, focusedSite.lng]);
    setInspectedSite(focusedSite);
  }, [focusedSite]);

  useEffect(() => {
    if (!inspectedSite) return;
    const fresh = sites.find((s) => s.id === inspectedSite.id);
    if (!fresh) {
      setInspectedSite(null);
    } else if (fresh !== inspectedSite) {
      setInspectedSite(fresh);
    }
  }, [inspectedSite, sites]);

  const filteredSites = useMemo(() => {
    if (regionFilter === 'all') return sites;
    return sites.filter((s) => classifySiteRegion(s) === regionFilter);
  }, [regionFilter, sites]);

  const handleSelectRegion = (
    regionId: AdminRegionFilter,
    center: [number, number]
  ) => {
    setRegionFilter(regionId);
    setMapFocusCoord(center);
    onClearFocusedSite();
  };

  return (
    <View style={styles.root}>
      {/* Clean Light Soft Jade Map Control Bar */}
      <View style={styles.topStrip}>
        <View style={styles.topMetaRow}>
          <View style={styles.mapCountPill}>
            <MapPin size={13} color={COLORS.accentDeep} strokeWidth={2} />
            <Text style={styles.mapCountText}>
              Bản đồ · {filteredSites.length} điểm
            </Text>
          </View>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={onCreateSite}
            style={styles.quickAddBtn}
          >
            <Plus size={14} color={COLORS.onAccent} strokeWidth={2.3} />
            <Text style={styles.quickAddText}>Thêm điểm</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.regionRow}
        >
          {REGION_JUMPS.map((jump) => {
            const active = regionFilter === jump.id;
            return (
              <TouchableOpacity
                key={jump.id}
                activeOpacity={0.82}
                onPress={() => handleSelectRegion(jump.id, jump.center)}
                style={[styles.regionChip, active && styles.regionChipActive]}
              >
                <Text
                  style={[
                    styles.regionChipText,
                    active && styles.regionChipTextActive,
                  ]}
                >
                  {jump.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Interactive Map Stage */}
      <View style={styles.mapStage}>
        <MapExplorer
          isVisible={isVisible}
          userLocation={mapFocusCoord}
          sites={filteredSites}
          selectedSiteId={inspectedSite?.id || null}
          visitedRecords={[]}
          selectedLanguage="vi"
          activeRoute={null}
          activeWalkSeconds={0}
          isSimulatingWalk={false}
          searchRadiusMeters={0}
          focusHcmcOnly={false}
          onSelectSite={(site) => setInspectedSite(site)}
          onStartRouteToSite={(site) => setInspectedSite(site)}
          onSimulateWalkAlongRoute={NOOP}
          onFinishWalkAndCheckIn={NOOP}
          onCancelRoute={NOOP}
          onMoveUserLocation={(lat, lng) => setMapFocusCoord([lat, lng])}
        />

        {/* Clean Light Site Inspector Card */}
        {inspectedSite && (
          <View style={styles.inspectorWrap} pointerEvents="box-none">
            <View style={styles.inspectorCard}>
              <View style={styles.inspectorTop}>
                <Image
                  source={{ uri: inspectedSite.coverImage }}
                  style={styles.inspectorThumb}
                  resizeMode="cover"
                />
                <View style={styles.inspectorInfo}>
                  <Text style={styles.inspectorCat} numberOfLines={1}>
                    {getCategoryLabel(inspectedSite.category)} ·{' '}
                    {inspectedSite.city}
                  </Text>
                  <Text style={styles.inspectorTitle} numberOfLines={1}>
                    {inspectedSite.translations.vi.name}
                  </Text>
                  <Text style={styles.inspectorAddress} numberOfLines={1}>
                    {inspectedSite.address || inspectedSite.city}
                  </Text>
                </View>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => {
                    setInspectedSite(null);
                    onClearFocusedSite();
                  }}
                  style={styles.closeBtn}
                  accessibilityLabel="Đóng thẻ xem nhanh"
                >
                  <X size={16} color={COLORS.inkSecondary} />
                </TouchableOpacity>
              </View>

              <View style={styles.inspectorStatsRow}>
                <View style={styles.statPill}>
                  <ImageIcon size={12} color={COLORS.accentDeep} />
                  <Text style={styles.statPillText}>
                    {inspectedSite.mediaGallery?.length || 1} ảnh
                  </Text>
                </View>
                <View style={styles.statPill}>
                  <Utensils size={12} color={COLORS.accentDeep} />
                  <Text style={styles.statPillText}>
                    {inspectedSite.nearbyRestaurants.length} quán ăn
                  </Text>
                </View>
                <View style={styles.statPill}>
                  <Star
                    size={12}
                    color={COLORS.amberStar}
                    fill={COLORS.amberStar}
                  />
                  <Text style={styles.statPillText}>
                    {inspectedSite.rating.toFixed(1)}
                  </Text>
                </View>
              </View>

              <View style={styles.inspectorActions}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => onEditSite(inspectedSite)}
                  style={styles.editSiteBtn}
                >
                  <Edit3 size={14} color={COLORS.onAccent} />
                  <Text style={styles.editSiteBtnText}>Chỉnh sửa điểm</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => onCreateRestaurantForSite(inspectedSite.id)}
                  style={styles.addDiningBtn}
                >
                  <Plus size={14} color={COLORS.accentDeep} />
                  <Text style={styles.addDiningBtnText}>Thêm quán</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  topStrip: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.lg,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  topMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  mapCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  mapCountText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
    fontVariant: ['tabular-nums'],
  },
  quickAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    height: 34,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  quickAddText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  regionRow: {
    gap: 6,
  },
  regionChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  regionChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  regionChipText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  regionChipTextActive: {
    color: COLORS.onAccent,
    fontWeight: '700',
  },
  mapStage: {
    flex: 1,
    position: 'relative',
  },
  inspectorWrap: {
    position: 'absolute',
    left: SPACING.md,
    right: SPACING.md,
    bottom: SPACING.md,
    alignItems: 'center',
    zIndex: 20,
  },
  inspectorCard: {
    width: '100%',
    maxWidth: 520,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 11,
    ...SHADOWS.floating,
  },
  inspectorTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  inspectorThumb: {
    width: 54,
    height: 54,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceMuted,
  },
  inspectorInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  inspectorCat: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  inspectorTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  inspectorAddress: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inspectorStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statPillText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  inspectorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editSiteBtn: {
    flex: 1,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  editSiteBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  addDiningBtn: {
    height: 40,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  addDiningBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
});

export default AdminAuditMapTab;
