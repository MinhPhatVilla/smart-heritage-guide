import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Check,
  CloudUpload,
  Eye,
  KeyRound,
  LogOut,
  RefreshCw,
  Server,
  ShieldCheck,
  UserCheck,
} from 'lucide-react-native';
import {
  AuthSessionState,
  changeAccountPassword,
} from '../../services/authService';
import {
  BackendHealthStatus,
  adminCreateSite,
  adminDeleteSite,
  adminUpdateSite,
  isSuperAdminRole,
} from '../../services/adminService';
import {
  clearLocalCatalogOverrides,
  getLocalCatalogOverrideCounts,
  loadLocalCatalogOverrides,
} from '../../services/catalogService';
import { ADMIN_SANS_FONT, COLORS, RADII, SHADOWS, SPACING } from '../../theme';
import { AdminQualitySummary } from './adminTypes';

export interface AdminSystemTabProps {
  authState: AuthSessionState;
  summary: AdminQualitySummary;
  health: BackendHealthStatus | null;
  healthLatencyMs: number | null;
  isCheckingHealth: boolean;
  onRefreshHealth: () => void;
  onOpenAuthModal: () => void;
  onLogout?: () => void;
  onEnterUserPreview?: () => void;
  onNotify?: (message: string) => void;
}

export const AdminSystemTab: React.FC<AdminSystemTabProps> = ({
  authState,
  health,
  isCheckingHealth,
  onRefreshHealth,
  onOpenAuthModal,
  onLogout,
  onEnterUserPreview,
  onNotify,
}) => {
  const isOnline = Boolean(health?.status === 'ok');
  const isSuperAdmin = isSuperAdminRole(authState.profile?.role);
  const roleLabel = isSuperAdmin ? 'Quản trị viên' : 'Biên tập viên';

  const [pwOpen, setPwOpen] = useState<boolean>(false);
  const [currentPw, setCurrentPw] = useState<string>('');
  const [newPw, setNewPw] = useState<string>('');
  const [confirmPw, setConfirmPw] = useState<string>('');
  const [isChangingPw, setIsChangingPw] = useState<boolean>(false);
  const [pwNotice, setPwNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const [pendingCounts, setPendingCounts] = useState<{
    upsertedCount: number;
    deletedCount: number;
  }>({ upsertedCount: 0, deletedCount: 0 });
  const [isSyncingLocal, setIsSyncingLocal] = useState<boolean>(false);

  const refreshPendingCounts = useCallback(async () => {
    const counts = await getLocalCatalogOverrideCounts();
    setPendingCounts(counts);
  }, []);

  useEffect(() => {
    void refreshPendingCounts();
  }, [refreshPendingCounts]);

  const handleSubmitPasswordChange = async () => {
    setPwNotice(null);
    if (!currentPw.trim() || !newPw.trim()) {
      setPwNotice({ type: 'err', text: 'Vui lòng nhập đầy đủ mật khẩu.' });
      return;
    }
    if (newPw.length < 6) {
      setPwNotice({
        type: 'err',
        text: 'Mật khẩu mới phải có tối thiểu 6 ký tự.',
      });
      return;
    }
    if (newPw !== confirmPw) {
      setPwNotice({ type: 'err', text: 'Xác nhận mật khẩu mới chưa khớp.' });
      return;
    }

    setIsChangingPw(true);
    const res = await changeAccountPassword(currentPw, newPw);
    setIsChangingPw(false);

    if (res.ok) {
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setPwNotice({
        type: 'ok',
        text: res.data.message || 'Đã đổi mật khẩu thành công.',
      });
      onNotify?.('Đã cập nhật mật khẩu tài khoản.');
    } else {
      setPwNotice({
        type: 'err',
        text: res.error || 'Không thể đổi mật khẩu.',
      });
    }
  };

  const handleSyncLocalOverrides = async () => {
    setIsSyncingLocal(true);
    const overrides = await loadLocalCatalogOverrides();
    let synced = 0;
    let failed = 0;

    for (const site of Object.values(overrides.upsertedSites || {})) {
      const updateRes = await adminUpdateSite(site.id, site);
      if (updateRes.ok) {
        synced += 1;
      } else if (updateRes.status === 404) {
        const createRes = await adminCreateSite(site);
        if (createRes.ok) synced += 1;
        else failed += 1;
      } else {
        failed += 1;
      }
    }

    if (isSuperAdmin) {
      for (const delId of overrides.deletedSiteIds || []) {
        const delRes = await adminDeleteSite(delId);
        if (delRes.ok || delRes.status === 404) synced += 1;
        else failed += 1;
      }
    }

    if (failed === 0) {
      await clearLocalCatalogOverrides();
    }
    await refreshPendingCounts();
    setIsSyncingLocal(false);

    if (failed === 0) {
      onNotify?.(`Đã đồng bộ ${synced} thay đổi cục bộ lên Cloud.`);
    } else {
      onNotify?.(
        `Đã đồng bộ ${synced} mục, còn ${failed} mục chưa đồng bộ được (kiểm tra kết nối Cloud).`
      );
    }
  };

  const totalPendingLocal =
    pendingCounts.upsertedCount + pendingCounts.deletedCount;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.contentOuter}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.contentInner}>
        {/* Card 1: Admin Account & Role Switcher */}
        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <View style={styles.cardIconBox}>
              <UserCheck size={16} color={COLORS.accentDeep} strokeWidth={2} />
            </View>
            <Text style={styles.cardTitle}>Tài khoản quản trị</Text>
          </View>

          <View style={styles.rows}>
            <View style={styles.row}>
              <Text style={styles.rowKey}>Họ tên</Text>
              <Text style={styles.rowVal} numberOfLines={1}>
                {authState.profile?.display_name || 'Quản trị viên'}
              </Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.rowKey}>Email</Text>
              <Text style={styles.rowVal} numberOfLines={1}>
                {authState.profile?.email || 'admin@smartheritage.vn'}
              </Text>
            </View>
            <View style={[styles.row, styles.rowLast]}>
              <Text style={styles.rowKey}>Quyền hạn</Text>
              <View style={styles.rolePill}>
                <Text style={styles.rolePillText}>{roleLabel}</Text>
              </View>
            </View>
          </View>

          <View style={styles.actionStack}>
            {onEnterUserPreview && (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={onEnterUserPreview}
                style={styles.previewUserBtn}
              >
                <Eye size={15} color={COLORS.onAccent} strokeWidth={2} />
                <Text style={styles.previewUserBtnText}>
                  Xem ứng dụng như Du khách
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              activeOpacity={0.82}
              onPress={() => {
                setPwNotice(null);
                setPwOpen((v) => !v);
              }}
              style={styles.secondaryBtn}
            >
              <KeyRound size={15} color={COLORS.accentDeep} strokeWidth={2} />
              <Text style={styles.secondaryBtnText}>
                {pwOpen ? 'Đóng khung đổi mật khẩu' : 'Đổi mật khẩu'}
              </Text>
            </TouchableOpacity>

            {pwOpen && (
              <View style={styles.pwBox}>
                <TextInput
                  value={currentPw}
                  onChangeText={setCurrentPw}
                  secureTextEntry
                  placeholder="Mật khẩu hiện tại"
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.pwInput}
                />
                <TextInput
                  value={newPw}
                  onChangeText={setNewPw}
                  secureTextEntry
                  placeholder="Mật khẩu mới (tối thiểu 6 ký tự)"
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.pwInput}
                />
                <TextInput
                  value={confirmPw}
                  onChangeText={setConfirmPw}
                  secureTextEntry
                  placeholder="Nhập lại mật khẩu mới"
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.pwInput}
                />
                {pwNotice && (
                  <Text
                    style={[
                      styles.pwNoticeText,
                      pwNotice.type === 'ok'
                        ? styles.textOnline
                        : styles.pwNoticeErr,
                    ]}
                  >
                    {pwNotice.text}
                  </Text>
                )}
                <TouchableOpacity
                  activeOpacity={0.85}
                  disabled={isChangingPw}
                  onPress={handleSubmitPasswordChange}
                  style={styles.pwSubmitBtn}
                >
                  {isChangingPw ? (
                    <ActivityIndicator size="small" color={COLORS.onAccent} />
                  ) : (
                    <Check size={14} color={COLORS.onAccent} />
                  )}
                  <Text style={styles.pwSubmitText}>Lưu mật khẩu mới</Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              activeOpacity={0.82}
              onPress={onOpenAuthModal}
              style={styles.secondaryBtn}
            >
              <ShieldCheck size={15} color={COLORS.accentDeep} strokeWidth={2} />
              <Text style={styles.secondaryBtnText}>Quản lý tài khoản</Text>
            </TouchableOpacity>

            {onLogout && (
              <TouchableOpacity
                activeOpacity={0.82}
                onPress={onLogout}
                style={styles.logoutBtn}
              >
                <LogOut size={15} color={COLORS.danger} strokeWidth={2} />
                <Text style={styles.logoutBtnText}>Đăng xuất</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Card 1b: Local Offline Overrides Cloud Sync */}
        {totalPendingLocal > 0 && (
          <View style={styles.card}>
            <View style={styles.cardTitleRow}>
              <View style={styles.cardIconBox}>
                <CloudUpload size={16} color={COLORS.accentDeep} strokeWidth={2} />
              </View>
              <Text style={styles.cardTitle}>
                Thay đổi cục bộ ({totalPendingLocal} mục)
              </Text>
            </View>
            <Text style={styles.syncDesc}>
              Có {pendingCounts.upsertedCount} di tích thêm/sửa và{' '}
              {pendingCounts.deletedCount} mục xóa đang lưu trên thiết bị này.
              Bấm đồng bộ để đẩy lên Cloud cho mọi Du khách.
            </Text>
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={isSyncingLocal || !isOnline}
              onPress={handleSyncLocalOverrides}
              style={[
                styles.previewUserBtn,
                (!isOnline || isSyncingLocal) && styles.btnDisabled,
              ]}
            >
              {isSyncingLocal ? (
                <ActivityIndicator size="small" color={COLORS.onAccent} />
              ) : (
                <CloudUpload size={15} color={COLORS.onAccent} strokeWidth={2} />
              )}
              <Text style={styles.previewUserBtnText}>
                {isOnline
                  ? 'Đồng bộ thay đổi cục bộ lên Cloud'
                  : 'Cần kết nối máy chủ để đồng bộ'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Card 2: Clean Operator-Friendly Service Status (4 essential rows) */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.cardTitleRow}>
              <View style={styles.cardIconBox}>
                <Server size={16} color={COLORS.accentDeep} strokeWidth={2} />
              </View>
              <Text style={styles.cardTitle}>Trạng thái dịch vụ</Text>
            </View>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={onRefreshHealth}
              disabled={isCheckingHealth}
              style={styles.refreshBtn}
            >
              {isCheckingHealth ? (
                <ActivityIndicator size="small" color={COLORS.accentDeep} />
              ) : (
                <RefreshCw size={13} color={COLORS.accentDeep} strokeWidth={2} />
              )}
              <Text style={styles.refreshText}>Kiểm tra lại</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.rows}>
            <View style={styles.row}>
              <Text style={styles.rowKey}>Máy chủ</Text>
              <View style={styles.statusValWrap}>
                <View
                  style={[
                    styles.statusDot,
                    isOnline ? styles.statusDotOnline : styles.statusDotOffline,
                  ]}
                />
                <Text
                  style={[
                    styles.rowVal,
                    isOnline ? styles.textOnline : styles.textOffline,
                  ]}
                >
                  {isOnline ? 'Trực tuyến' : 'Ngoại tuyến'}
                </Text>
              </View>
            </View>

            <View style={styles.row}>
              <Text style={styles.rowKey}>Cơ sở dữ liệu</Text>
              <Text style={styles.rowVal}>
                {isOnline && health?.database?.connected
                  ? 'Đã kết nối'
                  : 'Lưu cục bộ'}
              </Text>
            </View>

            <View style={styles.row}>
              <Text style={styles.rowKey}>Dịch thuật &amp; Trợ lý AI</Text>
              <Text style={styles.rowVal}>
                {isOnline && health?.ai?.gemini_configured
                  ? 'Sẵn sàng'
                  : 'Chế độ dự phòng'}
              </Text>
            </View>

            <View style={[styles.row, styles.rowLast]}>
              <Text style={styles.rowKey}>Giọng đọc thuyết minh</Text>
              <Text style={styles.rowVal}>
                {isOnline ? 'Đa ngôn ngữ (5 ngôn ngữ)' : 'Giọng đọc thiết bị'}
              </Text>
            </View>
          </View>
        </View>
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
    maxWidth: 820,
    gap: 16,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 14,
    ...SHADOWS.card,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  cardIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    height: 34,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  refreshText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  rows: {
    gap: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.surfaceMuted,
  },
  rowLast: {
    borderBottomWidth: 0,
    paddingBottom: 2,
  },
  rowKey: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  rowVal: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
    flexShrink: 1,
    textAlign: 'right',
  },
  rolePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  rolePillText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  statusValWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: RADII.pill,
  },
  statusDotOnline: {
    backgroundColor: COLORS.visitedDot,
  },
  statusDotOffline: {
    backgroundColor: COLORS.amberStar,
  },
  textOnline: {
    color: COLORS.visited,
  },
  textOffline: {
    color: COLORS.amber,
  },
  actionStack: {
    gap: 8,
    paddingTop: 2,
  },
  previewUserBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  previewUserBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 42,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  secondaryBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 42,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  logoutBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.danger,
  },
  pwBox: {
    backgroundColor: COLORS.bg,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 8,
  },
  pwInput: {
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
  pwNoticeText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
  },
  pwNoticeErr: {
    color: COLORS.danger,
  },
  pwSubmitBtn: {
    height: 40,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  pwSubmitText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  syncDesc: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.inkSecondary,
  },
  btnDisabled: {
    opacity: 0.55,
  },
});

export default AdminSystemTab;
