import React from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Eye,
  LogOut,
  RefreshCw,
  Server,
  ShieldCheck,
  UserCheck,
} from 'lucide-react-native';
import { AuthSessionState } from '../../services/authService';
import { BackendHealthStatus } from '../../services/adminService';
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
}

export const AdminSystemTab: React.FC<AdminSystemTabProps> = ({
  authState,
  health,
  isCheckingHealth,
  onRefreshHealth,
  onOpenAuthModal,
  onLogout,
  onEnterUserPreview,
}) => {
  const isOnline = Boolean(health?.status === 'ok');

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
                <Text style={styles.rolePillText}>Quản trị viên</Text>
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
                <Eye size={15} color={COLORS.white} strokeWidth={2} />
                <Text style={styles.previewUserBtnText}>
                  Xem ứng dụng như Du khách
                </Text>
              </TouchableOpacity>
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
                <LogOut size={15} color="#C53939" strokeWidth={2} />
                <Text style={styles.logoutBtnText}>Đăng xuất</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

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
    color: COLORS.white,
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
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  logoutBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: '#C53939',
  },
});

export default AdminSystemTab;
