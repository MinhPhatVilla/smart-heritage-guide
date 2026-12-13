import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Globe2,
  Landmark,
  MapPin,
  Plus,
  RefreshCw,
  Star,
  Users,
  Utensils,
} from 'lucide-react-native';
import {
  AdminAnalyticsResponse,
  BackendHealthStatus,
  fetchAdminAnalytics,
} from '../../services/adminService';
import { ADMIN_SANS_FONT, COLORS, RADII, SHADOWS, SPACING } from '../../theme';
import {
  AdminActivityItem,
  AdminQualitySummary,
  AdminRegionFilter,
  AdminTabId,
} from './adminTypes';

export interface AdminOverviewTabProps {
  summary: AdminQualitySummary;
  health: BackendHealthStatus | null;
  healthLatencyMs: number | null;
  isCheckingHealth: boolean;
  recentActivities: AdminActivityItem[];
  onRefreshHealth: () => void;
  onCreateSite: () => void;
  onCreateRestaurant: () => void;
  onNavigateTab: (tab: AdminTabId, regionFilter?: AdminRegionFilter) => void;
}

const REGION_ROWS: Array<{
  key: Exclude<AdminRegionFilter, 'all'>;
  label: string;
  accent: string;
}> = [
  {
    key: 'hcm_core',
    label: 'Nội thành TP.HCM · Củ Chi · Cần Giờ',
    accent: COLORS.accent,
  },
  {
    key: 'vung_tau',
    label: 'Bà Rịa – Vũng Tàu & Biển đảo',
    accent: COLORS.amberStar,
  },
  {
    key: 'binh_duong',
    label: 'Khu vực Bình Dương',
    accent: COLORS.visited,
  },
  {
    key: 'con_dao',
    label: 'Đặc khu Côn Đảo',
    accent: COLORS.gpsBlue,
  },
];

export const AdminOverviewTab: React.FC<AdminOverviewTabProps> = ({
  summary,
  recentActivities,
  onCreateSite,
  onCreateRestaurant,
  onNavigateTab,
}) => {
  const { width: windowWidth } = useWindowDimensions();
  const isWide = windowWidth >= 900;

  const [analytics, setAnalytics] = useState<AdminAnalyticsResponse | null>(
    null
  );
  const [isLoadingAnalytics, setIsLoadingAnalytics] = useState<boolean>(false);

  const loadAnalytics = useCallback(async () => {
    setIsLoadingAnalytics(true);
    const res = await fetchAdminAnalytics();
    setIsLoadingAnalytics(false);
    if (res.ok) {
      setAnalytics(res.data);
    }
  }, []);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const langPct =
    summary.totalSites > 0
      ? Math.round((summary.fullFiveLangSites / summary.totalSites) * 100)
      : 0;

  const needsReview = summary.sitesWithoutDining;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.contentOuter}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.contentInner}>
        {/* Clean Light Quick Actions Bar */}
        <View style={styles.actionsBar}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={onCreateSite}
            style={styles.actionPrimaryBtn}
          >
            <Plus size={15} color={COLORS.onAccent} strokeWidth={2.3} />
            <Text style={styles.actionPrimaryText}>Thêm di tích</Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.82}
            onPress={onCreateRestaurant}
            style={styles.actionSoftBtn}
          >
            <Utensils size={14} color={COLORS.accentDeep} strokeWidth={2} />
            <Text style={styles.actionSoftText}>Thêm quán ăn</Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.82}
            onPress={() => onNavigateTab('audit_map')}
            style={styles.actionSoftBtn}
          >
            <MapPin size={14} color={COLORS.accentDeep} strokeWidth={2} />
            <Text style={styles.actionSoftText}>Kiểm tra bản đồ</Text>
          </TouchableOpacity>
        </View>

        {/* Clean 4-Card KPI Grid (2x2 on Mobile, 4 columns on Desktop) */}
        <View style={styles.kpiGrid}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => onNavigateTab('sites', 'all')}
            style={[styles.kpiCard, isWide && styles.kpiCardWide]}
          >
            <View style={styles.kpiTopRow}>
              <View style={styles.kpiIconBox}>
                <Landmark size={16} color={COLORS.accentDeep} strokeWidth={2} />
              </View>
              <ChevronRight size={15} color={COLORS.inkMuted} />
            </View>
            <Text style={styles.kpiNum}>{summary.totalSites}</Text>
            <Text style={styles.kpiLbl}>Di tích</Text>
            <Text style={styles.kpiHint} numberOfLines={1}>
              {summary.nationalSpecialCount} đặc biệt · {summary.unescoCount}{' '}
              UNESCO
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => onNavigateTab('dining')}
            style={[styles.kpiCard, isWide && styles.kpiCardWide]}
          >
            <View style={styles.kpiTopRow}>
              <View style={[styles.kpiIconBox, styles.kpiIconAmber]}>
                <Utensils size={16} color={COLORS.amber} strokeWidth={2} />
              </View>
              <ChevronRight size={15} color={COLORS.inkMuted} />
            </View>
            <Text style={styles.kpiNum}>{summary.totalRestaurants}</Text>
            <Text style={styles.kpiLbl}>Ẩm thực</Text>
            <Text style={styles.kpiHint} numberOfLines={1}>
              Gắn kèm quanh di tích
            </Text>
          </TouchableOpacity>

          <View style={[styles.kpiCard, isWide && styles.kpiCardWide]}>
            <View style={styles.kpiTopRow}>
              <View style={[styles.kpiIconBox, styles.kpiIconBlue]}>
                <Globe2 size={16} color={COLORS.gpsBlue} strokeWidth={2} />
              </View>
            </View>
            <Text style={styles.kpiNum}>{langPct}%</Text>
            <Text style={styles.kpiLbl}>Đa ngôn ngữ</Text>
            <Text style={styles.kpiHint} numberOfLines={1}>
              {summary.fullFiveLangSites}/{summary.totalSites} đủ 5 ngôn ngữ
            </Text>
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => onNavigateTab('sites', 'all')}
            style={[styles.kpiCard, isWide && styles.kpiCardWide]}
          >
            <View style={styles.kpiTopRow}>
              <View
                style={[
                  styles.kpiIconBox,
                  needsReview === 0 ? styles.kpiIconGreen : styles.kpiIconAmber,
                ]}
              >
                {needsReview === 0 ? (
                  <CheckCircle2
                    size={16}
                    color={COLORS.visited}
                    strokeWidth={2}
                  />
                ) : (
                  <AlertCircle
                    size={16}
                    color={COLORS.amber}
                    strokeWidth={2}
                  />
                )}
              </View>
            </View>
            <Text style={styles.kpiNum}>{needsReview}</Text>
            <Text style={styles.kpiLbl}>Cần rà soát</Text>
            <Text style={styles.kpiHint} numberOfLines={1}>
              {needsReview === 0 ? 'Đầy đủ dữ liệu' : 'Điểm chưa có quán ăn'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Live Operational Analytics from Backend (`/api/v1/admin/analytics`) */}
        <View style={styles.panel}>
          <View style={styles.panelHeader}>
            <View style={styles.liveTitleRow}>
              <Activity size={15} color={COLORS.accentDeep} strokeWidth={2.1} />
              <Text style={styles.panelTitle}>Số liệu vận hành trực tiếp</Text>
            </View>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={loadAnalytics}
              disabled={isLoadingAnalytics}
              style={styles.liveRefreshBtn}
            >
              {isLoadingAnalytics ? (
                <ActivityIndicator size="small" color={COLORS.accentDeep} />
              ) : (
                <RefreshCw size={12.5} color={COLORS.accentDeep} />
              )}
              <Text style={styles.liveRefreshText}>Cập nhật</Text>
            </TouchableOpacity>
          </View>

          {analytics ? (
            <>
              <View style={styles.liveStatsGrid}>
                <View style={styles.liveStatTile}>
                  <Users size={14} color={COLORS.accentDeep} />
                  <Text style={styles.liveStatNum}>{analytics.users_total}</Text>
                  <Text style={styles.liveStatLbl}>Tài khoản</Text>
                  <Text style={styles.liveStatSub} numberOfLines={1}>
                    {analytics.users_by_role.admin || 0} QTV ·{' '}
                    {analytics.users_by_role.editor || 0} BTV
                  </Text>
                </View>

                <View style={styles.liveStatTile}>
                  <CheckCircle2 size={14} color={COLORS.visited} />
                  <Text style={styles.liveStatNum}>
                    {analytics.verified_count}
                  </Text>
                  <Text style={styles.liveStatLbl}>Check-in xác thực</Text>
                  <Text style={styles.liveStatSub} numberOfLines={1}>
                    Tổng {analytics.journeys_total} lượt
                  </Text>
                </View>

                <View style={styles.liveStatTile}>
                  <AlertCircle size={14} color={COLORS.amber} />
                  <Text style={styles.liveStatNum}>
                    {analytics.pending_count + analytics.flagged_count}
                  </Text>
                  <Text style={styles.liveStatLbl}>Cần kiểm duyệt</Text>
                  <Text style={styles.liveStatSub} numberOfLines={1}>
                    {analytics.flagged_count} gắn cờ ·{' '}
                    {analytics.hidden_reviews_count} đã ẩn
                  </Text>
                </View>

                <View style={styles.liveStatTile}>
                  <Star
                    size={14}
                    color={COLORS.amberStar}
                    fill={COLORS.amberStar}
                  />
                  <Text style={styles.liveStatNum}>
                    {analytics.average_rating.toFixed(1)}
                  </Text>
                  <Text style={styles.liveStatLbl}>Điểm trung bình</Text>
                  <Text style={styles.liveStatSub} numberOfLines={1}>
                    {analytics.active_sites_count} điểm hoạt động
                  </Text>
                </View>
              </View>

              {analytics.top_sites.length > 0 && (
                <View style={styles.topSitesBox}>
                  <Text style={styles.topSitesHeading}>
                    Top di tích nổi bật
                  </Text>
                  {analytics.top_sites.slice(0, 5).map((ts, idx) => (
                    <View key={ts.site_id} style={styles.topSiteRow}>
                      <View style={styles.topSiteRank}>
                        <Text style={styles.topSiteRankText}>{idx + 1}</Text>
                      </View>
                      <View style={styles.topSiteInfo}>
                        <Text style={styles.topSiteName} numberOfLines={1}>
                          {ts.site_name}
                        </Text>
                        <Text style={styles.topSiteMeta} numberOfLines={1}>
                          {ts.city} · {ts.checkins_count} check-in ·{' '}
                          {ts.review_count} đánh giá
                        </Text>
                      </View>
                      <View style={styles.topSiteScore}>
                        <Star
                          size={11}
                          color={COLORS.amberStar}
                          fill={COLORS.amberStar}
                        />
                        <Text style={styles.topSiteScoreText}>
                          {ts.rating.toFixed(1)}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </>
          ) : (
            <Text style={styles.liveOfflineHint}>
              {isLoadingAnalytics
                ? 'Đang tải thống kê vận hành từ máy chủ…'
                : 'Chưa kết nối máy chủ thống kê (đang hiển thị số liệu danh mục cục bộ).'}
            </Text>
          )}
        </View>

        {/* Regional Distribution Panel (1-tap drill-down into Sites tab) */}
        <View style={styles.panel}>
          <View style={styles.panelHeader}>
            <Text style={styles.panelTitle}>Phân bổ theo 4 khu vực</Text>
            <Text style={styles.panelMeta}>Chạm để lọc</Text>
          </View>

          <View style={styles.regionList}>
            {REGION_ROWS.map((row) => {
              const count = summary.regionCounts[row.key] || 0;
              const pct =
                summary.totalSites > 0
                  ? Math.max(4, Math.round((count / summary.totalSites) * 100))
                  : 0;
              return (
                <TouchableOpacity
                  key={row.key}
                  activeOpacity={0.8}
                  onPress={() => onNavigateTab('sites', row.key)}
                  style={styles.regionItem}
                >
                  <View style={styles.regionTop}>
                    <Text style={styles.regionLabel} numberOfLines={1}>
                      {row.label}
                    </Text>
                    <View style={styles.regionCountWrap}>
                      <Text style={styles.regionCount}>{count} điểm</Text>
                      <ChevronRight size={14} color={COLORS.inkMuted} />
                    </View>
                  </View>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        { width: `${pct}%`, backgroundColor: row.accent },
                      ]}
                    />
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Recent Admin Activity — ONLY shown when there is real activity */}
        {recentActivities.length > 0 && (
          <View style={styles.panel}>
            <View style={styles.panelHeader}>
              <Text style={styles.panelTitle}>Hoạt động gần đây</Text>
              <Text style={styles.panelMeta}>{recentActivities.length} mục</Text>
            </View>
            <View style={styles.activityList}>
              {recentActivities.slice(0, 6).map((act) => (
                <View key={act.id} style={styles.activityRow}>
                  <View
                    style={[
                      styles.activityDot,
                      act.action === 'delete'
                        ? styles.dotDelete
                        : act.action === 'create'
                          ? styles.dotCreate
                          : styles.dotUpdate,
                    ]}
                  />
                  <View style={styles.activityBody}>
                    <Text style={styles.activityLabel} numberOfLines={1}>
                      {act.action === 'create'
                        ? 'Đã thêm'
                        : act.action === 'update'
                          ? 'Đã cập nhật'
                          : 'Đã xóa'}{' '}
                      · {act.title}
                    </Text>
                    <Text style={styles.activityMeta}>
                      {act.entityType === 'site' ? 'Di tích' : 'Ẩm thực'} ·{' '}
                      {act.timestamp}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  contentOuter: {
    padding: SPACING.lg,
    paddingBottom: SPACING.xxl + 12,
    alignItems: 'center',
  },
  contentInner: {
    width: '100%',
    maxWidth: 1120,
    gap: 16,
  },
  actionsBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  actionPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  actionPrimaryText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  actionSoftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  actionSoftText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  kpiCard: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 15,
    gap: 4,
    ...SHADOWS.card,
  },
  kpiCardWide: {
    flexBasis: '22%',
  },
  kpiTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  kpiIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiIconAmber: {
    backgroundColor: COLORS.amberBg,
  },
  kpiIconGreen: {
    backgroundColor: COLORS.visitedBg,
  },
  kpiIconBlue: {
    backgroundColor: COLORS.gpsBlueSoft,
  },
  kpiNum: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 26,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  kpiLbl: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  kpiHint: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkMuted,
  },
  panel: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 12,
    ...SHADOWS.card,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  panelTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  panelMeta: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  regionList: {
    gap: 12,
  },
  regionItem: {
    gap: 6,
  },
  regionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  regionLabel: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  regionCountWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  regionCount: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  barTrack: {
    height: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: RADII.pill,
  },
  activityList: {
    gap: 10,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  activityDot: {
    width: 8,
    height: 8,
    borderRadius: RADII.pill,
  },
  dotCreate: {
    backgroundColor: COLORS.visitedDot,
  },
  dotUpdate: {
    backgroundColor: COLORS.accent,
  },
  dotDelete: {
    backgroundColor: COLORS.danger,
  },
  activityBody: {
    flex: 1,
    minWidth: 0,
  },
  activityLabel: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  activityMeta: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  liveTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  liveRefreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  liveRefreshText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  liveStatsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  liveStatTile: {
    flexGrow: 1,
    flexBasis: 145,
    backgroundColor: COLORS.bg,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 11,
    gap: 3,
  },
  liveStatNum: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  liveStatLbl: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  liveStatSub: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  topSitesBox: {
    gap: 8,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  topSitesHeading: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  topSiteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  topSiteRank: {
    width: 24,
    height: 24,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topSiteRankText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '800',
    color: COLORS.accentDeep,
  },
  topSiteInfo: {
    flex: 1,
    minWidth: 0,
  },
  topSiteName: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  topSiteMeta: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkMuted,
  },
  topSiteScore: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.amberBg,
  },
  topSiteScoreText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.amber,
  },
  liveOfflineHint: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    color: COLORS.inkMuted,
  },
});

export default AdminOverviewTab;
