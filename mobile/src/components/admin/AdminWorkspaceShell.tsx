import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Eye,
  Landmark,
  LayoutDashboard,
  MapPin,
  Server,
  ShieldAlert,
  ShieldCheck,
  Utensils,
} from 'lucide-react-native';
import { HeritageSite, NearbyRestaurant } from '../../types/heritage';
import { AuthSessionState } from '../../services/authService';
import {
  BackendHealthStatus,
  fetchBackendHealth,
  isSuperAdminRole,
} from '../../services/adminService';
import { ADMIN_SANS_FONT, COLORS, RADII, SHADOWS, SPACING } from '../../theme';
import {
  AdminActivityItem,
  AdminRegionFilter,
  AdminTabId,
  FlattenedRestaurant,
  computeAdminQualitySummary,
} from './adminTypes';
import type { PendingAdminDelete } from './AdminEditorModals';

// Code-split từng màn hình & bộ modal Admin — chỉ tải chunk khi Admin mở tới!
const LazyAdminOverviewTab = React.lazy(() => import('./AdminOverviewTab'));
const LazyAdminSitesTab = React.lazy(() => import('./AdminSitesTab'));
const LazyAdminDiningTab = React.lazy(() => import('./AdminDiningTab'));
const LazyAdminAuditMapTab = React.lazy(() => import('./AdminAuditMapTab'));
const LazyAdminModerationTab = React.lazy(() => import('./AdminModerationTab'));
const LazyAdminSystemTab = React.lazy(() => import('./AdminSystemTab'));
const LazyAdminEditorModals = React.lazy(() => import('./AdminEditorModals'));

export interface AdminWorkspaceShellProps {
  sites: HeritageSite[];
  userLocation: [number, number];
  authState: AuthSessionState;
  onUpsertSite: (site: HeritageSite) => void;
  onDeleteSite: (siteId: string) => void;
  onUpsertRestaurant: (siteId: string, restaurant: NearbyRestaurant) => void;
  onDeleteRestaurant: (siteId: string, restaurantId: string) => void;
  onOpenAuthModal: () => void;
  onLogout?: () => void;
  onEnterUserPreview?: () => void;
  onNotify: (message: string) => void;
}

const TAB_ITEMS: Array<{
  id: AdminTabId;
  label: string;
  pageTitle: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
}> = [
  {
    id: 'overview',
    label: 'Tổng quan',
    pageTitle: 'Tổng quan',
    icon: LayoutDashboard,
  },
  {
    id: 'sites',
    label: 'Di tích',
    pageTitle: 'Quản lý Di tích',
    icon: Landmark,
  },
  {
    id: 'dining',
    label: 'Ẩm thực',
    pageTitle: 'Quản lý Ẩm thực',
    icon: Utensils,
  },
  {
    id: 'audit_map',
    label: 'Bản đồ',
    pageTitle: 'Bản đồ vị trí',
    icon: MapPin,
  },
  {
    id: 'moderation',
    label: 'Kiểm duyệt',
    pageTitle: 'Kiểm duyệt & Tài khoản',
    icon: ShieldAlert,
    adminOnly: true,
  },
  {
    id: 'system',
    label: 'Hệ thống',
    pageTitle: 'Hệ thống & Tài khoản',
    icon: Server,
  },
];

const TabLoadingFallback: React.FC<{ label?: string }> = ({ label }) => (
  <View style={styles.fallbackBox}>
    <ActivityIndicator size="small" color={COLORS.accent} />
    <Text style={styles.fallbackText}>{label || 'Đang tải...'}</Text>
  </View>
);

export const AdminWorkspaceShell: React.FC<AdminWorkspaceShellProps> = ({
  sites,
  userLocation,
  authState,
  onUpsertSite,
  onDeleteSite,
  onUpsertRestaurant,
  onDeleteRestaurant,
  onOpenAuthModal,
  onLogout,
  onEnterUserPreview,
  onNotify,
}) => {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 960;

  const [activeTab, setActiveTab] = useState<AdminTabId>('overview');
  const [sitesRegionFilter, setSitesRegionFilter] =
    useState<AdminRegionFilter>('all');
  const [isAuditMapMounted, setIsAuditMapMounted] = useState<boolean>(false);
  const [focusedMapSite, setFocusedMapSite] = useState<HeritageSite | null>(
    null
  );

  // Health telemetry
  const [health, setHealth] = useState<BackendHealthStatus | null>(null);
  const [healthLatencyMs, setHealthLatencyMs] = useState<number | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState<boolean>(false);
  const [recentActivities, setRecentActivities] = useState<AdminActivityItem[]>(
    []
  );

  // Lazy-mounted CRUD Modals state
  const [siteModalOpen, setSiteModalOpen] = useState<boolean>(false);
  const [editingSite, setEditingSite] = useState<HeritageSite | null>(null);
  const [restModalOpen, setRestModalOpen] = useState<boolean>(false);
  const [editingRestaurant, setEditingRestaurant] =
    useState<FlattenedRestaurant | null>(null);
  const [presetRestaurantSiteId, setPresetRestaurantSiteId] = useState<
    string | null
  >(null);
  const [pendingDelete, setPendingDelete] = useState<PendingAdminDelete | null>(
    null
  );

  // Kích hoạt font Sans-Serif hiện đại cho toàn bộ trang Admin trên Web (kể cả Modal portal)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.body.dataset.adminWorkspace = 'true';
    return () => {
      delete document.body.dataset.adminWorkspace;
    };
  }, []);

  // 1 vòng lặp O(N) duy nhất cho KPI & Chất lượng
  const summary = useMemo(() => computeAdminQualitySummary(sites), [sites]);

  const recordActivity = useCallback(
    (item: Omit<AdminActivityItem, 'id' | 'timestamp'>) => {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');
      setRecentActivities((prev) =>
        [
          {
            ...item,
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: `${hh}:${mm}:${ss}`,
          },
          ...prev,
        ].slice(0, 12)
      );
    },
    []
  );

  const loadHealth = useCallback(async () => {
    setIsCheckingHealth(true);
    const t0 = Date.now();
    const res = await fetchBackendHealth();
    const elapsed = Date.now() - t0;
    setIsCheckingHealth(false);
    if (res.ok) {
      setHealth(res.data);
      setHealthLatencyMs(elapsed);
    } else {
      setHealth(null);
      setHealthLatencyMs(null);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    if (activeTab === 'audit_map' && !isAuditMapMounted) {
      setIsAuditMapMounted(true);
    }
  }, [activeTab, isAuditMapMounted]);

  const handleNavigateTab = useCallback(
    (tab: AdminTabId, regionFilter?: AdminRegionFilter) => {
      if (tab === 'sites' && regionFilter) {
        setSitesRegionFilter(regionFilter);
      }
      setActiveTab(tab);
    },
    []
  );

  const handleOpenCreateSite = useCallback(() => {
    setEditingSite(null);
    setSiteModalOpen(true);
  }, []);

  const handleOpenEditSite = useCallback((site: HeritageSite) => {
    setEditingSite(site);
    setSiteModalOpen(true);
  }, []);

  const handleRequestDeleteSite = useCallback((site: HeritageSite) => {
    setPendingDelete({
      kind: 'site',
      siteId: site.id,
      title: site.translations.vi.name,
    });
  }, []);

  const handleInspectSiteOnMap = useCallback((site: HeritageSite) => {
    setFocusedMapSite(site);
    setIsAuditMapMounted(true);
    setActiveTab('audit_map');
  }, []);

  const handleOpenCreateRestaurant = useCallback((presetSiteId?: string) => {
    setEditingRestaurant(null);
    setPresetRestaurantSiteId(presetSiteId || null);
    setRestModalOpen(true);
  }, []);

  const handleOpenEditRestaurant = useCallback((item: FlattenedRestaurant) => {
    setEditingRestaurant(item);
    setPresetRestaurantSiteId(null);
    setRestModalOpen(true);
  }, []);

  const handleRequestDeleteRestaurant = useCallback(
    (item: FlattenedRestaurant) => {
      setPendingDelete({
        kind: 'restaurant',
        siteId: item.siteId,
        restaurantId: item.restaurant.id,
        title: item.restaurant.name,
      });
    },
    []
  );

  const isSuperAdmin = isSuperAdminRole(authState.profile?.role);
  const roleLabel = isSuperAdmin ? 'Quản trị viên' : 'Biên tập viên';
  const visibleTabs = useMemo(
    () => TAB_ITEMS.filter((t) => !t.adminOnly || isSuperAdmin),
    [isSuperAdmin]
  );

  useEffect(() => {
    if (!isSuperAdmin && activeTab === 'moderation') {
      setActiveTab('overview');
    }
  }, [isSuperAdmin, activeTab]);

  const isBackendOnline = Boolean(health?.status === 'ok');
  const hasActiveModal =
    siteModalOpen || restModalOpen || Boolean(pendingDelete);
  const activeTabMeta =
    visibleTabs.find((t) => t.id === activeTab) || visibleTabs[0];

  const adminName = authState.profile?.display_name || roleLabel;
  const adminInitials = adminName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase() || (isSuperAdmin ? 'AD' : 'ED');

  const renderStage = () => (
    <View style={styles.stage}>
      {activeTab === 'overview' && (
        <Suspense
          fallback={<TabLoadingFallback label="Đang tải Tổng quan..." />}
        >
          <LazyAdminOverviewTab
            summary={summary}
            health={health}
            healthLatencyMs={healthLatencyMs}
            isCheckingHealth={isCheckingHealth}
            recentActivities={recentActivities}
            onRefreshHealth={loadHealth}
            onCreateSite={handleOpenCreateSite}
            onCreateRestaurant={() => handleOpenCreateRestaurant()}
            onNavigateTab={handleNavigateTab}
          />
        </Suspense>
      )}

      {activeTab === 'sites' && (
        <Suspense
          fallback={
            <TabLoadingFallback label="Đang tải danh sách Di tích..." />
          }
        >
          <LazyAdminSitesTab
            sites={sites}
            userLocation={userLocation}
            initialRegionFilter={sitesRegionFilter}
            canDelete={isSuperAdmin}
            onCreateSite={handleOpenCreateSite}
            onEditSite={handleOpenEditSite}
            onDeleteSite={handleRequestDeleteSite}
            onInspectOnMap={handleInspectSiteOnMap}
          />
        </Suspense>
      )}

      {activeTab === 'dining' && (
        <Suspense
          fallback={
            <TabLoadingFallback label="Đang tải danh sách Ẩm thực..." />
          }
        >
          <LazyAdminDiningTab
            sites={sites}
            userLocation={userLocation}
            canDelete={isSuperAdmin}
            onCreateRestaurant={() => handleOpenCreateRestaurant()}
            onEditRestaurant={handleOpenEditRestaurant}
            onDeleteRestaurant={handleRequestDeleteRestaurant}
          />
        </Suspense>
      )}

      {/* Keep-Alive Lazy Map: chỉ tải chunk & bản đồ khi Admin mở tab Bản đồ */}
      {isAuditMapMounted && (
        <View
          pointerEvents={activeTab === 'audit_map' ? 'auto' : 'none'}
          style={[
            styles.auditMapLayer,
            activeTab !== 'audit_map' && styles.auditMapHidden,
          ]}
        >
          <Suspense
            fallback={<TabLoadingFallback label="Đang tải Bản đồ vị trí..." />}
          >
            <LazyAdminAuditMapTab
              sites={sites}
              userLocation={userLocation}
              isVisible={activeTab === 'audit_map'}
              focusedSite={focusedMapSite}
              onClearFocusedSite={() => setFocusedMapSite(null)}
              onEditSite={handleOpenEditSite}
              onCreateSite={handleOpenCreateSite}
              onCreateRestaurantForSite={(siteId) =>
                handleOpenCreateRestaurant(siteId)
              }
            />
          </Suspense>
        </View>
      )}

      {isSuperAdmin && activeTab === 'moderation' && (
        <Suspense
          fallback={<TabLoadingFallback label="Đang tải Kiểm duyệt..." />}
        >
          <LazyAdminModerationTab
            currentUserId={authState.profile?.id}
            onNotify={onNotify}
          />
        </Suspense>
      )}

      {activeTab === 'system' && (
        <Suspense
          fallback={<TabLoadingFallback label="Đang tải Hệ thống..." />}
        >
          <LazyAdminSystemTab
            authState={authState}
            summary={summary}
            health={health}
            healthLatencyMs={healthLatencyMs}
            isCheckingHealth={isCheckingHealth}
            onRefreshHealth={loadHealth}
            onOpenAuthModal={onOpenAuthModal}
            onLogout={onLogout}
            onEnterUserPreview={onEnterUserPreview}
            onNotify={onNotify}
          />
        </Suspense>
      )}
    </View>
  );

  return (
    <View style={[styles.root, isDesktop && styles.rootDesktop]}>
      {/* Web Desktop Left Light Sidebar (>= 960px) */}
      {isDesktop && (
        <View style={styles.sidebar}>
          <View style={styles.sidebarBrand}>
            <View style={styles.sidebarLogoBox}>
              <ShieldCheck size={18} color={COLORS.white} strokeWidth={2.2} />
            </View>
            <View style={styles.sidebarBrandTextCol}>
              <Text style={styles.sidebarBrandTitle} numberOfLines={1}>
                Smart Heritage
              </Text>
              <Text style={styles.sidebarBrandSub} numberOfLines={1}>
                Quản trị dữ liệu
              </Text>
            </View>
          </View>

          <View style={styles.sidebarNav}>
            {visibleTabs.map((item) => {
              const active = activeTab === item.id;
              const IconComponent = item.icon;
              return (
                <TouchableOpacity
                  key={item.id}
                  activeOpacity={0.82}
                  onPress={() => setActiveTab(item.id)}
                  style={[
                    styles.sidebarNavItem,
                    active && styles.sidebarNavItemActive,
                  ]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  <IconComponent
                    size={18}
                    strokeWidth={active ? 2.2 : 1.8}
                    color={active ? COLORS.accentDeep : COLORS.inkSecondary}
                  />
                  <Text
                    style={[
                      styles.sidebarNavLabel,
                      active && styles.sidebarNavLabelActive,
                    ]}
                    numberOfLines={1}
                  >
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.sidebarFooter}>
            <View style={styles.sidebarStatusRow}>
              <View
                style={[
                  styles.statusDot,
                  isBackendOnline
                    ? styles.statusDotOnline
                    : styles.statusDotOffline,
                ]}
              />
              <Text style={styles.sidebarStatusText}>
                {isCheckingHealth
                  ? 'Đang kiểm tra…'
                  : isBackendOnline
                    ? 'Trực tuyến'
                    : 'Ngoại tuyến'}
              </Text>
            </View>

            {onEnterUserPreview && (
              <TouchableOpacity
                activeOpacity={0.82}
                onPress={onEnterUserPreview}
                style={styles.sidebarPreviewBtn}
                accessibilityLabel="Xem ứng dụng như Du khách"
              >
                <Eye size={15} color={COLORS.accentDeep} strokeWidth={2} />
                <Text style={styles.sidebarPreviewText}>Xem như Khách</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              activeOpacity={0.82}
              onPress={onOpenAuthModal}
              style={styles.sidebarProfileBtn}
              accessibilityLabel={`Tài khoản ${roleLabel}`}
            >
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarText}>{adminInitials}</Text>
              </View>
              <View style={styles.sidebarProfileInfo}>
                <Text style={styles.sidebarProfileName} numberOfLines={1}>
                  {adminName}
                </Text>
                <Text style={styles.sidebarProfileRole} numberOfLines={1}>
                  {roleLabel}
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Right Main Column (or Full Mobile Column) */}
      <View style={styles.mainCol}>
        {/* Clean Single-Line Soft Jade Light Header */}
        <View
          style={[
            styles.header,
            {
              paddingTop: isDesktop ? 14 : Math.max(insets.top, 8) + 6,
            },
          ]}
        >
          <View style={styles.headerRow}>
            <View style={styles.headerLeft}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {activeTabMeta.pageTitle}
              </Text>
              <View style={styles.headerRolePill}>
                <Text style={styles.headerRolePillText}>{roleLabel}</Text>
              </View>
              <View
                style={[
                  styles.statusPill,
                  isBackendOnline
                    ? styles.statusPillOnline
                    : styles.statusPillOffline,
                ]}
              >
                <View
                  style={[
                    styles.statusDot,
                    isBackendOnline
                      ? styles.statusDotOnline
                      : styles.statusDotOffline,
                  ]}
                />
                <Text
                  style={[
                    styles.statusPillText,
                    isBackendOnline
                      ? styles.statusPillTextOnline
                      : styles.statusPillTextOffline,
                  ]}
                >
                  {isCheckingHealth
                    ? 'Đang kiểm tra…'
                    : isBackendOnline
                      ? 'Trực tuyến'
                      : 'Ngoại tuyến'}
                </Text>
              </View>
            </View>

            {!isDesktop && (
              <View style={styles.headerActions}>
                {onEnterUserPreview && (
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={onEnterUserPreview}
                    style={styles.previewBtn}
                    accessibilityLabel="Xem ứng dụng như Du khách"
                  >
                    <Eye size={14} color={COLORS.accentDeep} strokeWidth={2} />
                    <Text style={styles.previewBtnText}>Khách</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  activeOpacity={0.82}
                  onPress={onOpenAuthModal}
                  style={styles.avatarCircle}
                  accessibilityLabel="Tài khoản Quản trị viên"
                >
                  <Text style={styles.avatarText}>{adminInitials}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>

        {renderStage()}

        {/* Clean Light Mobile Bottom Taskbar (zero number badges on icons) */}
        {!isDesktop && (
          <View
            style={[
              styles.taskbar,
              { paddingBottom: Math.max(insets.bottom, 8) },
            ]}
          >
            {visibleTabs.map((item) => {
              const active = activeTab === item.id;
              const IconComponent = item.icon;
              return (
                <TouchableOpacity
                  key={item.id}
                  activeOpacity={0.8}
                  onPress={() => setActiveTab(item.id)}
                  style={styles.tabItem}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  {active && <View style={styles.activeIndicator} />}
                  <IconComponent
                    size={20}
                    strokeWidth={active ? 2.2 : 1.75}
                    color={active ? COLORS.accent : COLORS.inkMuted}
                  />
                  <Text
                    style={[
                      styles.tabLabel,
                      active && styles.tabLabelActive,
                    ]}
                    numberOfLines={1}
                  >
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>

      {/* Lazy-Mounted Admin CRUD Modals */}
      {hasActiveModal && (
        <Suspense fallback={null}>
          <LazyAdminEditorModals
            siteModalOpen={siteModalOpen}
            editingSite={editingSite}
            restModalOpen={restModalOpen}
            editingRestaurant={editingRestaurant}
            presetRestaurantSiteId={presetRestaurantSiteId}
            pendingDelete={pendingDelete}
            sites={sites}
            userLocation={userLocation}
            cloudConnected={Boolean(isBackendOnline && authState.isAuthenticated)}
            onCloseSiteModal={() => setSiteModalOpen(false)}
            onCloseRestModal={() => setRestModalOpen(false)}
            onCloseDelete={() => setPendingDelete(null)}
            onUpsertSite={onUpsertSite}
            onDeleteSite={onDeleteSite}
            onUpsertRestaurant={onUpsertRestaurant}
            onDeleteRestaurant={onDeleteRestaurant}
            onNotify={onNotify}
            onRecordActivity={recordActivity}
          />
        </Suspense>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  rootDesktop: {
    flexDirection: 'row',
  },
  sidebar: {
    width: 236,
    backgroundColor: COLORS.surface,
    borderRightWidth: 1,
    borderRightColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 18,
    justifyContent: 'space-between',
    gap: 16,
  },
  sidebarBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 6,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  sidebarLogoBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidebarBrandTextCol: {
    flex: 1,
    minWidth: 0,
  },
  sidebarBrandTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
    letterSpacing: -0.2,
  },
  sidebarBrandSub: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '500',
    color: COLORS.inkMuted,
  },
  sidebarNav: {
    flex: 1,
    gap: 4,
    paddingTop: 4,
  },
  sidebarNavItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 42,
    paddingHorizontal: 12,
    borderRadius: RADII.lg,
  },
  sidebarNavItemActive: {
    backgroundColor: COLORS.accentSoft,
  },
  sidebarNavLabel: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  sidebarNavLabelActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  sidebarFooter: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 12,
    gap: 8,
  },
  sidebarStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 8,
  },
  sidebarStatusText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  sidebarPreviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 40,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  sidebarPreviewText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  sidebarProfileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 6,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sidebarProfileInfo: {
    flex: 1,
    minWidth: 0,
  },
  sidebarProfileName: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  sidebarProfileRole: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  mainCol: {
    flex: 1,
    minWidth: 0,
    backgroundColor: COLORS.bg,
  },
  header: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.lg,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.ink,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  headerRolePill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  headerRolePillText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  statusPillOnline: {
    backgroundColor: COLORS.visitedBg,
    borderColor: COLORS.visitedBorder,
  },
  statusPillOffline: {
    backgroundColor: COLORS.amberBg,
    borderColor: COLORS.amberBorder,
  },
  statusDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: RADII.pill,
  },
  statusDotOnline: {
    backgroundColor: COLORS.visitedDot,
  },
  statusDotOffline: {
    backgroundColor: COLORS.amberStar,
  },
  statusPillText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '600',
  },
  statusPillTextOnline: {
    color: COLORS.visited,
  },
  statusPillTextOffline: {
    color: COLORS.amber,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  previewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  previewBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  stage: {
    flex: 1,
    position: 'relative',
  },
  auditMapLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 4,
  },
  auditMapHidden: {
    opacity: 0,
    zIndex: -1,
  },
  fallbackBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: COLORS.bg,
  },
  fallbackText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  taskbar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 8,
    paddingHorizontal: 4,
    ...SHADOWS.bar,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    position: 'relative',
    paddingVertical: 3,
  },
  activeIndicator: {
    position: 'absolute',
    top: -8,
    width: 28,
    height: 2.5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  tabLabel: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 10.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  tabLabelActive: {
    color: COLORS.accent,
    fontWeight: '700',
  },
});

export default AdminWorkspaceShell;
