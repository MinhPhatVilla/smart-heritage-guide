import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  AlertTriangle,
  Check,
  Edit3,
  Image as ImageIcon,
  MapPin,
  Plus,
  Star,
  Trash2,
  Utensils,
  X,
} from 'lucide-react-native';
import { HeritageSite } from '../../types/heritage';
import { siteEntrance } from '../../utils/siteCoordinates';
import {
  HAZARD_SEVERITY_META,
  HAZARD_TYPE_META,
  HazardSeverity,
  HazardType,
  MapHazardItem,
} from '../../types/hazards';
import {
  adminCreateHazard,
  adminDeleteHazard,
  fetchActiveHazards,
} from '../../services/hazardsService';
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
  const [hazardModalOpen, setHazardModalOpen] = useState<boolean>(false);
  const [activeHazards, setActiveHazards] = useState<MapHazardItem[]>([]);
  const [hazardRefreshNonce, setHazardRefreshNonce] = useState<number>(0);
  const [hazType, setHazType] = useState<HazardType>('flood');
  const [hazSeverity, setHazSeverity] = useState<HazardSeverity>('high');
  const [hazTitle, setHazTitle] = useState<string>('');
  const [hazDesc, setHazDesc] = useState<string>('');
  const [hazRadius, setHazRadius] = useState<number>(400);
  const [hazTtl, setHazTtl] = useState<number>(240);
  const [isSavingHazard, setIsSavingHazard] = useState<boolean>(false);

  const loadHazards = useCallback(async () => {
    const items = await fetchActiveHazards({ includeRiskPreview: false });
    setActiveHazards(items.filter((h) => h.source === 'admin'));
  }, []);

  useEffect(() => {
    if (isVisible || hazardModalOpen) {
      void loadHazards();
    }
  }, [isVisible, hazardModalOpen, loadHazards]);

  const handleCreateAdminHazard = async () => {
    const cleanTitle =
      hazTitle.trim() ||
      `${HAZARD_TYPE_META[hazType].label} (${mapFocusCoord[0].toFixed(4)}, ${mapFocusCoord[1].toFixed(4)})`;
    setIsSavingHazard(true);
    try {
      await adminCreateHazard({
        hazardType: hazType,
        severity: hazSeverity,
        title: cleanTitle,
        description: hazDesc.trim(),
        centerLat: mapFocusCoord[0],
        centerLng: mapFocusCoord[1],
        radiusMeters: hazRadius,
        ttlMinutes: hazTtl,
      });
      setHazTitle('');
      setHazDesc('');
      await loadHazards();
      setHazardRefreshNonce((n) => n + 1);
    } finally {
      setIsSavingHazard(false);
    }
  };

  const entrance = inspectedSite && siteEntrance(inspectedSite);

  const handleDeleteHazard = async (hazardId: string) => {
    setIsSavingHazard(true);
    try {
      await adminDeleteHazard(hazardId);
      await loadHazards();
      setHazardRefreshNonce((n) => n + 1);
    } finally {
      setIsSavingHazard(false);
    }
  };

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
          <View style={styles.topActionGroup}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setHazardModalOpen(true)}
              style={styles.hazardPinBtn}
            >
              <AlertTriangle size={13} color="#B91C1C" strokeWidth={2.2} />
              <Text style={styles.hazardPinBtnText}>
                Cảnh báo ({activeHazards.length})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={onCreateSite}
              style={styles.quickAddBtn}
            >
              <Plus size={14} color={COLORS.onAccent} strokeWidth={2.3} />
              <Text style={styles.quickAddText}>Thêm điểm</Text>
            </TouchableOpacity>
          </View>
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
          hazardRefreshNonce={hazardRefreshNonce}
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

              <Text selectable style={styles.inspectorAddress}>
                Ghim di tích · {inspectedSite.lat.toFixed(6)}, {inspectedSite.lng.toFixed(6)}
                {entrance && `\nLối vào · ${entrance[0].toFixed(6)}, ${entrance[1].toFixed(6)}`}
              </Text>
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

      {/* Tier-2 Admin / Editor Official Hazard Pinning Modal */}
      <Modal
        visible={hazardModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setHazardModalOpen(false)}
      >
        <View style={styles.hazModalBackdrop}>
          <View style={styles.hazModalCard}>
            <View style={styles.hazModalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.hazModalTitle}>
                  Ghim cảnh báo ngập lụt / kẹt xe (Admin)
                </Text>
                <Text style={styles.hazModalSub}>
                  Tọa độ đang chấm trên bản đồ: {mapFocusCoord[0].toFixed(5)},{' '}
                  {mapFocusCoord[1].toFixed(5)}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setHazardModalOpen(false)}
                style={styles.closeBtn}
              >
                <X size={16} color={COLORS.inkSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={{ maxHeight: 420 }}
              contentContainerStyle={{ gap: 10 }}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.hazChipRow}>
                {(
                  ['flood', 'heavy_traffic', 'storm', 'road_closure'] as HazardType[]
                ).map((ht) => {
                  const active = hazType === ht;
                  return (
                    <TouchableOpacity
                      key={ht}
                      onPress={() => setHazType(ht)}
                      style={[
                        styles.hazChip,
                        active && {
                          backgroundColor: HAZARD_TYPE_META[ht].color,
                          borderColor: HAZARD_TYPE_META[ht].color,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.hazChipText,
                          active && styles.hazChipTextActive,
                        ]}
                      >
                        {HAZARD_TYPE_META[ht].shortLabel}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.hazChipRow}>
                {(['medium', 'high', 'critical'] as HazardSeverity[]).map(
                  (sev) => {
                    const active = hazSeverity === sev;
                    return (
                      <TouchableOpacity
                        key={sev}
                        onPress={() => setHazSeverity(sev)}
                        style={[
                          styles.hazChip,
                          active && styles.hazChipDarkActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.hazChipText,
                            active && styles.hazChipTextActive,
                          ]}
                        >
                          {HAZARD_SEVERITY_META[sev].label}
                        </Text>
                      </TouchableOpacity>
                    );
                  }
                )}
              </View>

              <TextInput
                value={hazTitle}
                onChangeText={setHazTitle}
                placeholder="Tiêu đề cảnh báo (VD: Ngập sâu Nguyễn Hữu Cảnh)"
                placeholderTextColor={COLORS.inkMuted}
                style={styles.hazInput}
              />

              <TextInput
                value={hazDesc}
                onChangeText={setHazDesc}
                placeholder="Mô tả / hướng tránh khuyến nghị…"
                placeholderTextColor={COLORS.inkMuted}
                style={styles.hazInput}
              />

              <View style={styles.hazChipRow}>
                {[250, 400, 700, 1200].map((r) => (
                  <TouchableOpacity
                    key={r}
                    onPress={() => setHazRadius(r)}
                    style={[
                      styles.hazChip,
                      hazRadius === r && styles.hazChipDarkActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.hazChipText,
                        hazRadius === r && styles.hazChipTextActive,
                      ]}
                    >
                      Bán kính {r >= 1000 ? `${r / 1000}km` : `${r}m`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.hazChipRow}>
                {[120, 240, 720].map((ttl) => (
                  <TouchableOpacity
                    key={ttl}
                    onPress={() => setHazTtl(ttl)}
                    style={[
                      styles.hazChip,
                      hazTtl === ttl && styles.hazChipDarkActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.hazChipText,
                        hazTtl === ttl && styles.hazChipTextActive,
                      ]}
                    >
                      Tự gỡ sau {ttl / 60}h
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TouchableOpacity
                activeOpacity={0.85}
                disabled={isSavingHazard}
                onPress={() => void handleCreateAdminHazard()}
                style={styles.hazSubmitBtn}
              >
                {isSavingHazard ? (
                  <ActivityIndicator size="small" color={COLORS.white} />
                ) : (
                  <Check size={14} color={COLORS.white} />
                )}
                <Text style={styles.hazSubmitBtnText}>
                  Ghim vùng cảnh báo lên bản đồ
                </Text>
              </TouchableOpacity>

              {activeHazards.length > 0 && (
                <View style={styles.hazActiveList}>
                  <Text style={styles.hazActiveListTitle}>
                    Đang hiển thị ({activeHazards.length})
                  </Text>
                  {activeHazards.map((h) => (
                    <View key={h.id} style={styles.hazActiveRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.hazActiveRowTitle} numberOfLines={1}>
                          {h.title}
                        </Text>
                        <Text style={styles.hazActiveRowMeta}>
                          {HAZARD_TYPE_META[h.hazardType].shortLabel} ·{' '}
                          {h.radiusMeters}m · Admin xác nhận
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => void handleDeleteHazard(h.id)}
                        style={styles.hazDeleteBtn}
                        accessibilityLabel="Gỡ cảnh báo này"
                      >
                        <Trash2 size={14} color="#B91C1C" />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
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
  topActionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hazardPinBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  hazardPinBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: '#B91C1C',
  },
  hazModalBackdrop: {
    flex: 1,
    backgroundColor: COLORS.overlayScrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  hazModalCard: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    padding: 16,
    gap: 12,
    ...SHADOWS.floating,
  },
  hazModalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  hazModalTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 15.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  hazModalSub: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkSecondary,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  hazChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  hazChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  hazChipDarkActive: {
    backgroundColor: COLORS.ink,
    borderColor: COLORS.ink,
  },
  hazChipText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  hazChipTextActive: {
    color: COLORS.white,
    fontWeight: '700',
  },
  hazInput: {
    height: 40,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    paddingHorizontal: 12,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    color: COLORS.ink,
  },
  hazSubmitBtn: {
    height: 42,
    borderRadius: RADII.pill,
    backgroundColor: '#DC2626',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  hazSubmitBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.white,
  },
  hazActiveList: {
    marginTop: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: 8,
  },
  hazActiveListTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  hazActiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 9,
    borderRadius: RADII.md,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  hazActiveRowTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  hazActiveRowMeta: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    color: COLORS.inkMuted,
    marginTop: 2,
  },
  hazDeleteBtn: {
    width: 32,
    height: 32,
    borderRadius: RADII.pill,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default AdminAuditMapTab;
