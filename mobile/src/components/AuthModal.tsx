import { Text, TextInput } from './Typography';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  CloudUpload,
  Footprints,
  KeyRound,
  LogIn,
  LogOut,
  MapPin,
  PenSquare,
  ShieldCheck,
  User,
  UserPlus,
  X,
} from 'lucide-react-native';
import { SupportedLanguage } from '../types/heritage';
import {
  AuthSessionState,
  UserProfile,
  changeAccountPassword,
  loginAccount,
  registerAccount,
} from '../services/authService';
import { formatDistance, formatWalkingDuration } from '../utils/geoUtils';
import { BrandLogo } from './BrandLogo';
import { COLORS, RADII, SERIF_FONT, SHADOWS, SPACING } from '../theme';

export interface AuthModalProps {
  visible: boolean;
  authState: AuthSessionState;
  selectedLanguage: SupportedLanguage;
  localJourneysCount: number;
  isSyncing: boolean;
  onClose: () => void;
  onAuthSuccess: (profile: UserProfile) => void;
  onLogout: () => Promise<void>;
  onSyncOfflineJourneys: () => Promise<void>;
  onOpenAdminDashboard?: () => void;
}

type AuthTabMode = 'login' | 'register';

interface DemoRoleAccount {
  role: 'admin' | 'editor' | 'user';
  label: string;
  desc: string;
  email: string;
  password: string;
  fallbackName: string;
}

const DEMO_ROLE_ACCOUNTS: DemoRoleAccount[] = [
  {
    role: 'admin',
    label: 'Quản trị viên',
    desc: 'Toàn quyền CRUD, xóa, kiểm duyệt & phân quyền',
    email: 'admin@smartheritage.vn',
    password: 'AdminHeritage@2026',
    fallbackName: 'Quản Trị Viên Di Sản',
  },
  {
    role: 'editor',
    label: 'Biên tập viên',
    desc: 'Thêm & sửa di tích, quán ăn, ảnh và 5 ngôn ngữ',
    email: 'editor@smartheritage.vn',
    password: 'EditorHeritage@2026',
    fallbackName: 'Biên Tập Viên Di Sản',
  },
  {
    role: 'user',
    label: 'Du khách',
    desc: 'Khám phá, check-in hành trình, đánh giá & xếp hạng',
    email: 'demo@smartheritage.vn',
    password: 'DemoHeritage@2026',
    fallbackName: 'Minh Anh · Explorer',
  },
];

export const AuthModal: React.FC<AuthModalProps> = ({
  visible,
  authState,
  selectedLanguage,
  localJourneysCount,
  isSyncing,
  onClose,
  onAuthSuccess,
  onLogout,
  onSyncOfflineJourneys,
  onOpenAdminDashboard,
}) => {
  const [mode, setMode] = useState<AuthTabMode>('login');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [displayName, setDisplayName] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pwOpen, setPwOpen] = useState<boolean>(false);
  const [currentPw, setCurrentPw] = useState<string>('');
  const [newPw, setNewPw] = useState<string>('');
  const [confirmPw, setConfirmPw] = useState<string>('');
  const [pwBusy, setPwBusy] = useState<boolean>(false);
  const [pwNotice, setPwNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const handleChangePassword = async () => {
    setPwNotice(null);
    if (!currentPw.trim() || !newPw.trim()) {
      setPwNotice({ ok: false, text: 'Vui lòng nhập đủ mật khẩu cũ và mới.' });
      return;
    }
    if (newPw.length < 6) {
      setPwNotice({ ok: false, text: 'Mật khẩu mới cần tối thiểu 6 ký tự.' });
      return;
    }
    if (newPw !== confirmPw) {
      setPwNotice({ ok: false, text: 'Xác nhận mật khẩu mới chưa khớp.' });
      return;
    }
    setPwBusy(true);
    const res = await changeAccountPassword(currentPw, newPw);
    setPwBusy(false);
    if (res.ok) {
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setPwNotice({
        ok: true,
        text: res.data.message || 'Đã cập nhật mật khẩu thành công.',
      });
    } else {
      setPwNotice({
        ok: false,
        text: res.error || 'Không thể đổi mật khẩu.',
      });
    }
  };

  const handleSubmit = async () => {
    setErrorMsg(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('Vui lòng nhập đầy đủ Email và Mật khẩu.');
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setErrorMsg('Mật khẩu cần tối thiểu 6 ký tự.');
      return;
    }

    setIsSubmitting(true);
    const result =
      mode === 'login'
        ? await loginAccount(trimmedEmail, password)
        : await registerAccount({
            email: trimmedEmail,
            password,
            display_name: displayName.trim() || trimmedEmail.split('@')[0],
            preferred_language: selectedLanguage,
          });
    setIsSubmitting(false);

    if (result.ok) {
      setPassword('');
      onAuthSuccess(result.data.profile);
    } else {
      setErrorMsg(result.error);
    }
  };

  const handlePrefillRole = (account: DemoRoleAccount) => {
    setMode('login');
    setErrorMsg(null);
    setEmail(account.email);
    setPassword(account.password);
  };

  const handleQuickRoleLogin = async (account: DemoRoleAccount) => {
    setMode('login');
    setErrorMsg(null);
    setEmail(account.email);
    setPassword(account.password);
    setIsSubmitting(true);
    const result = await loginAccount(account.email, account.password);
    setIsSubmitting(false);

    if (result.ok) {
      setPassword('');
      onAuthSuccess(result.data.profile);
      return;
    }

    // Fallback chế độ Local Preview khi Backend chưa bật, giúp kiểm thử ngay cả 3 vai trò
    if (result.isOffline) {
      onAuthSuccess({
        id: `local-${account.role}-preview`,
        email: account.email,
        display_name: account.fallbackName,
        avatar_url: null,
        role: account.role,
        preferred_language: selectedLanguage,
        preferred_categories: ['monument', 'museum'],
        total_verified_walking_seconds: 0,
        total_verified_walking_meters: 0,
        verified_sites_count: 0,
        created_at: new Date().toISOString(),
      });
      return;
    }

    setErrorMsg(result.error);
  };

  const handleLogoutPress = async () => {
    setIsSubmitting(true);
    await onLogout();
    setIsSubmitting(false);
    onClose();
  };

  const profile = authState.profile;
  const initials = (profile?.display_name || 'KH')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const modalHeader = (
    <View style={styles.header}>
      <View style={styles.headerTextCol}>
        <Text style={styles.eyebrow}>
          {authState.isAuthenticated
            ? 'HỒ SƠ ĐỒNG BỘ CLOUD'
            : 'TÀI KHOẢN TÙY CHỌN · OFFLINE-FIRST'}
        </Text>
        <Text style={styles.headerTitle}>
          {authState.isAuthenticated
            ? 'Tài khoản của bạn'
            : 'Đăng nhập & Đồng bộ'}
        </Text>
      </View>
      <TouchableOpacity
        onPress={onClose}
        style={[styles.closeBtn, Platform.OS === 'web' && styles.webCloseBtn]}
        accessibilityLabel="Đóng tài khoản"
        activeOpacity={0.75}
      >
        <X size={20} color={COLORS.ink} />
      </TouchableOpacity>
    </View>
  );

  const modalScrollBody = (
    <ScrollView
      style={Platform.OS === 'web' ? styles.webScroll : styles.scroll}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={Platform.OS === 'web'}
    >
            {authState.isAuthenticated && profile ? (
              <View style={styles.section}>
                {/* Profile Card */}
                <View style={styles.profileCard}>
                  <View style={styles.avatarCircle}>
                    <Text style={styles.avatarText}>{initials || 'SH'}</Text>
                  </View>
                  <View style={styles.profileMain}>
                    <View style={styles.nameRow}>
                      <Text style={styles.profileName} numberOfLines={1}>
                        {profile.display_name}
                      </Text>
                      <View style={styles.rolePill}>
                        <ShieldCheck size={11} color={COLORS.visited} />
                        <Text style={styles.rolePillText}>
                          {profile.role === 'admin'
                            ? 'Quản trị viên'
                            : profile.role === 'editor'
                              ? 'Biên tập viên'
                              : 'Thành viên'}
                        </Text>
                      </View>
                    </View>
                    {profile.email ? (
                      <Text style={styles.profileEmail}>{profile.email}</Text>
                    ) : null}
                  </View>
                </View>

                {/* Verified Cloud Stats */}
                <View style={styles.statsCard}>
                  <Text style={styles.statsTitle}>
                    Thành tích đã xác thực trên Cloud
                  </Text>
                  <View style={styles.statsGrid}>
                    <View style={styles.statBox}>
                      <MapPin size={15} color={COLORS.accentDeep} />
                      <Text style={styles.statValue}>
                        {profile.verified_sites_count}
                      </Text>
                      <Text style={styles.statLabel}>Di tích xác thực</Text>
                    </View>
                    <View style={styles.statBox}>
                      <Footprints size={15} color={COLORS.visited} />
                      <Text style={styles.statValue}>
                        {formatWalkingDuration(
                          profile.total_verified_walking_seconds
                        )}
                      </Text>
                      <Text style={styles.statLabel}>Thời gian đi bộ</Text>
                    </View>
                    <View style={styles.statBox}>
                      <Text style={styles.statValue}>
                        {formatDistance(profile.total_verified_walking_meters)}
                      </Text>
                      <Text style={styles.statLabel}>Quãng đường</Text>
                    </View>
                  </View>
                </View>

                {/* Cloud Sync CTA */}
                <View style={styles.syncCard}>
                  <Text style={styles.syncTitle}>
                    Đồng bộ hành trình Offline lên Cloud
                  </Text>
                  <Text style={styles.syncDesc}>
                    Đẩy {localJourneysCount} bản ghi hành trình trên máy lên máy
                    chủ để xác thực chống gian lận GPS, mở khóa Huy hiệu và tham
                    gia Bảng xếp hạng Cộng đồng.
                  </Text>
                  <TouchableOpacity
                    onPress={onSyncOfflineJourneys}
                    disabled={isSyncing}
                    style={[
                      styles.primaryBtn,
                      isSyncing && styles.btnDisabled,
                    ]}
                    activeOpacity={0.85}
                  >
                    {isSyncing ? (
                      <ActivityIndicator size="small" color={COLORS.white} />
                    ) : (
                      <CloudUpload size={16} color={COLORS.white} />
                    )}
                    <Text style={styles.primaryBtnText}>
                      {isSyncing
                        ? 'Đang đồng bộ lên Cloud...'
                        : 'Đồng bộ hành trình lên Cloud'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Admin Studio Shortcut when logged in as Admin or Editor */}
                {(profile.role === 'admin' || profile.role === 'editor') &&
                  onOpenAdminDashboard && (
                    <TouchableOpacity
                      onPress={onOpenAdminDashboard}
                      style={styles.adminShortcutBtn}
                      activeOpacity={0.85}
                    >
                      <ShieldCheck size={16} color={COLORS.onAccent} />
                      <Text style={styles.adminShortcutBtnText}>
                        {profile.role === 'admin'
                          ? 'Mở bảng Quản trị Admin'
                          : 'Mở không gian Biên tập viên'}
                      </Text>
                    </TouchableOpacity>
                  )}

                {/* Change Password Collapsible Card */}
                <View style={styles.syncCard}>
                  <TouchableOpacity
                    onPress={() => {
                      setPwNotice(null);
                      setPwOpen((v) => !v);
                    }}
                    style={styles.pwToggleRow}
                    activeOpacity={0.8}
                  >
                    <KeyRound size={15} color={COLORS.accentDeep} />
                    <Text style={styles.pwToggleText}>
                      {pwOpen ? 'Thu gọn đổi mật khẩu' : 'Đổi mật khẩu tài khoản'}
                    </Text>
                  </TouchableOpacity>

                  {pwOpen && (
                    <View style={styles.pwFormWrap}>
                      <TextInput
                        value={currentPw}
                        onChangeText={setCurrentPw}
                        secureTextEntry
                        placeholder="Mật khẩu hiện tại"
                        placeholderTextColor={COLORS.inkMuted}
                        style={styles.pwField}
                      />
                      <TextInput
                        value={newPw}
                        onChangeText={setNewPw}
                        secureTextEntry
                        placeholder="Mật khẩu mới (tối thiểu 6 ký tự)"
                        placeholderTextColor={COLORS.inkMuted}
                        style={styles.pwField}
                      />
                      <TextInput
                        value={confirmPw}
                        onChangeText={setConfirmPw}
                        secureTextEntry
                        placeholder="Nhập lại mật khẩu mới"
                        placeholderTextColor={COLORS.inkMuted}
                        style={styles.pwField}
                      />
                      {pwNotice && (
                        <Text
                          style={[
                            styles.pwMsgText,
                            { color: pwNotice.ok ? COLORS.visited : COLORS.danger },
                          ]}
                        >
                          {pwNotice.text}
                        </Text>
                      )}
                      <TouchableOpacity
                        onPress={handleChangePassword}
                        disabled={pwBusy}
                        style={[styles.primaryBtn, pwBusy && styles.btnDisabled]}
                        activeOpacity={0.85}
                      >
                        {pwBusy ? (
                          <ActivityIndicator size="small" color={COLORS.white} />
                        ) : (
                          <KeyRound size={15} color={COLORS.white} />
                        )}
                        <Text style={styles.primaryBtnText}>
                          Cập nhật mật khẩu
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                {/* Logout Button */}
                <TouchableOpacity
                  onPress={handleLogoutPress}
                  disabled={isSubmitting}
                  style={styles.logoutBtn}
                  activeOpacity={0.8}
                >
                  <LogOut size={16} color={COLORS.danger} />
                  <Text style={styles.logoutBtnText}>
                    Đăng xuất (Chuyển về chế độ Khách)
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.section}>
                {/* Brand Identity Hero Mark */}
                <View style={styles.brandHeroWrap}>
                  <BrandLogo
                    variant="lockup"
                    size={64}
                    inverted
                  />
                </View>

                {/* Guest Info Banner */}
                <View style={styles.guestBanner}>
                  <User size={16} color={COLORS.ink} />
                  <Text style={styles.guestBannerText}>
                    Bạn đang dùng chế độ Khách. Đăng nhập là tùy chọn để đồng bộ
                    hành trình lên Cloud, nhận Huy hiệu và đua top Cộng đồng.
                  </Text>
                </View>

                {/* Login / Register Segmented Control */}
                <View style={styles.modeSwitch}>
                  <TouchableOpacity
                    onPress={() => {
                      setMode('login');
                      setErrorMsg(null);
                    }}
                    style={[
                      styles.modeBtn,
                      mode === 'login' && styles.modeBtnActive,
                    ]}
                    activeOpacity={0.8}
                  >
                    <LogIn
                      size={14}
                      color={
                        mode === 'login'
                          ? COLORS.accentDeep
                          : COLORS.inkSecondary
                      }
                    />
                    <Text
                      style={[
                        styles.modeBtnText,
                        mode === 'login' && styles.modeBtnTextActive,
                      ]}
                    >
                      Đăng nhập
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      setMode('register');
                      setErrorMsg(null);
                    }}
                    style={[
                      styles.modeBtn,
                      mode === 'register' && styles.modeBtnActive,
                    ]}
                    activeOpacity={0.8}
                  >
                    <UserPlus
                      size={14}
                      color={
                        mode === 'register'
                          ? COLORS.accentDeep
                          : COLORS.inkSecondary
                      }
                    />
                    <Text
                      style={[
                        styles.modeBtnText,
                        mode === 'register' && styles.modeBtnTextActive,
                      ]}
                    >
                      Đăng ký mới
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Form Fields */}
                <View style={styles.formCard}>
                  {mode === 'register' && (
                    <View style={styles.inputGroup}>
                      <Text style={styles.inputLabel}>Tên hiển thị</Text>
                      <TextInput
                        value={displayName}
                        onChangeText={setDisplayName}
                        placeholder="VD: Minh Anh · Saigon Walker"
                        placeholderTextColor={COLORS.inkMuted}
                        style={styles.textInput}
                      />
                    </View>
                  )}

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Email</Text>
                    <TextInput
                      value={email}
                      onChangeText={setEmail}
                      placeholder="ban@example.com"
                      placeholderTextColor={COLORS.inkMuted}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={styles.textInput}
                    />
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Mật khẩu</Text>
                    <TextInput
                      value={password}
                      onChangeText={setPassword}
                      placeholder={
                        mode === 'register'
                          ? 'Tối thiểu 6 ký tự'
                          : 'Nhập mật khẩu'
                      }
                      placeholderTextColor={COLORS.inkMuted}
                      secureTextEntry
                      style={styles.textInput}
                    />
                  </View>

                  {errorMsg && (
                    <View style={styles.errorBanner}>
                      <Text style={styles.errorText}>{errorMsg}</Text>
                    </View>
                  )}

                  <TouchableOpacity
                    onPress={handleSubmit}
                    disabled={isSubmitting}
                    style={[
                      styles.primaryBtn,
                      isSubmitting && styles.btnDisabled,
                    ]}
                    activeOpacity={0.85}
                  >
                    {isSubmitting ? (
                      <ActivityIndicator size="small" color={COLORS.white} />
                    ) : mode === 'login' ? (
                      <LogIn size={16} color={COLORS.white} />
                    ) : (
                      <UserPlus size={16} color={COLORS.white} />
                    )}
                    <Text style={styles.primaryBtnText}>
                      {isSubmitting
                        ? 'Đang xử lý...'
                        : mode === 'login'
                          ? 'Đăng nhập ngay'
                          : 'Tạo tài khoản & Đăng nhập'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Quick Role Accounts Card (Admin / Editor / User) */}
                <View style={styles.demoRolesCard}>
                  <View style={styles.demoRolesHeader}>
                    <ShieldCheck size={15} color={COLORS.accentDeep} />
                    <Text style={styles.demoRolesTitle}>
                      Tài khoản mẫu theo vai trò
                    </Text>
                  </View>
                  <Text style={styles.demoRolesSub}>
                    Chạm &ldquo;Điền sẵn&rdquo; để nhập tự động hoặc &ldquo;Vào
                    ngay&rdquo; để đăng nhập 1 chạm.
                  </Text>

                  <View style={styles.demoRolesList}>
                    {DEMO_ROLE_ACCOUNTS.map((acc) => {
                      const isAdminAcc = acc.role === 'admin';
                      const isEditorAcc = acc.role === 'editor';
                      return (
                        <View key={acc.role} style={styles.demoRoleItem}>
                          <View style={styles.demoRoleTopRow}>
                            <View
                              style={[
                                styles.demoRoleBadge,
                                isAdminAcc
                                  ? styles.demoRoleBadgeAdmin
                                  : isEditorAcc
                                    ? styles.demoRoleBadgeEditor
                                    : styles.demoRoleBadgeUser,
                              ]}
                            >
                              {isAdminAcc ? (
                                <ShieldCheck size={12} color={COLORS.accentDeep} />
                              ) : isEditorAcc ? (
                                <PenSquare size={12} color="#92600E" />
                              ) : (
                                <User size={12} color={COLORS.inkSecondary} />
                              )}
                              <Text
                                style={[
                                  styles.demoRoleBadgeText,
                                  isAdminAcc
                                    ? { color: COLORS.accentDeep }
                                    : isEditorAcc
                                      ? { color: '#92600E' }
                                      : { color: COLORS.inkSecondary },
                                ]}
                              >
                                {acc.label}
                              </Text>
                            </View>
                            <View style={styles.demoRoleBtns}>
                              <TouchableOpacity
                                onPress={() => handlePrefillRole(acc)}
                                disabled={isSubmitting}
                                style={styles.demoPrefillBtn}
                                activeOpacity={0.8}
                              >
                                <Text style={styles.demoPrefillBtnText}>
                                  Điền sẵn
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => handleQuickRoleLogin(acc)}
                                disabled={isSubmitting}
                                style={styles.demoEnterBtn}
                                activeOpacity={0.85}
                              >
                                <Text style={styles.demoEnterBtnText}>
                                  Vào ngay
                                </Text>
                              </TouchableOpacity>
                            </View>
                          </View>

                          <Text style={styles.demoRoleDesc}>{acc.desc}</Text>
                          <Text
                            style={styles.demoRoleCreds}
                            selectable
                            numberOfLines={1}
                          >
                            {acc.email} · {acc.password}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </View>

                <TouchableOpacity
                  onPress={onClose}
                  style={styles.continueGuestBtn}
                  activeOpacity={0.75}
                >
                  <Text style={styles.continueGuestText}>
                    Tiếp tục dùng chế độ Khách (Offline)
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
  );

  if (Platform.OS === 'web') {
    if (!visible) return null;
    return (
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={onClose}
      >
        <View style={styles.webBackdrop}>
          <TouchableOpacity
            style={styles.webBackdropDismiss}
            activeOpacity={1}
            onPress={onClose}
            accessibilityLabel="Đóng hộp thoại đăng nhập"
          />
          <View style={styles.webDialogCard}>
            {modalHeader}
            {modalScrollBody}
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {modalHeader}
          {modalScrollBody}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  headerTextCol: {
    flex: 1,
    paddingRight: SPACING.sm,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: COLORS.inkMuted,
  },
  headerTitle: {
    marginTop: 2,
    fontFamily: SERIF_FONT,
    fontSize: 19,
    fontWeight: '700',
    color: COLORS.ink,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  webBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(20, 46, 38, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  webBackdropDismiss: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  webDialogCard: {
    width: '100%',
    maxWidth: 540,
    maxHeight: '90%',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 0,
    overflow: 'hidden',
    zIndex: 2,
    ...SHADOWS.floating,
  },
  webCloseBtn: {
    borderRadius: 0,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  webScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  scrollContent: {
    padding: SPACING.lg,
    paddingBottom: SPACING.xxl,
  },
  section: {
    gap: SPACING.md,
  },
  guestBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
  },
  guestBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    padding: 4,
    gap: 4,
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: RADII.md,
  },
  modeBtnActive: {
    backgroundColor: COLORS.surface,
    ...SHADOWS.card,
  },
  modeBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  modeBtnTextActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  formCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.lg,
    gap: SPACING.md,
    ...SHADOWS.card,
  },
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  textInput: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 11,
    fontSize: 14,
    color: COLORS.ink,
  },
  errorBanner: {
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
    borderRadius: RADII.md,
    padding: SPACING.sm + 2,
  },
  errorText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.danger,
    fontWeight: '500',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accent,
    paddingVertical: 13,
    borderRadius: RADII.md,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  primaryBtnText: {
    color: COLORS.onAccent,
    fontSize: 13.5,
    fontWeight: '700',
  },
  continueGuestBtn: {
    alignItems: 'center',
    paddingVertical: SPACING.sm,
  },
  adminShortcutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accent,
    borderRadius: RADII.md,
    paddingVertical: 13,
    paddingHorizontal: SPACING.lg,
  },
  adminShortcutBtnText: {
    color: COLORS.onAccent,
    fontSize: 13.5,
    fontWeight: '700',
  },
  quickAdminBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: RADII.md,
    paddingVertical: 12,
    paddingHorizontal: SPACING.md,
  },
  quickAdminBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  continueGuestText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    ...SHADOWS.card,
  },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: COLORS.white,
    fontSize: 17,
    fontWeight: '800',
  },
  profileMain: {
    flex: 1,
    gap: 3,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  profileName: {
    fontFamily: SERIF_FONT,
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.ink,
    flexShrink: 1,
  },
  rolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.visitedBg,
    borderWidth: 1,
    borderColor: COLORS.visitedBorder,
    borderRadius: RADII.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  rolePillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.visited,
  },
  profileEmail: {
    fontSize: 12.5,
    color: COLORS.inkSecondary,
  },
  statsCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    gap: SPACING.sm,
    ...SHADOWS.card,
  },
  statsTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  statBox: {
    flex: 1,
    backgroundColor: COLORS.bg,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.sm + 2,
    alignItems: 'center',
    gap: 3,
  },
  statValue: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 10.5,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  syncCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    gap: SPACING.sm,
    ...SHADOWS.card,
  },
  syncTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  syncDesc: {
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  brandHeroWrap: {
    alignItems: 'center',
    paddingTop: SPACING.xs,
    paddingBottom: SPACING.xs,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    borderRadius: RADII.md,
    paddingVertical: 12,
  },
  logoutBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.danger,
  },
  pwToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pwToggleText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  pwFormWrap: {
    gap: 8,
    marginTop: 6,
  },
  pwField: {
    height: 40,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    paddingHorizontal: 12,
    fontSize: 13,
    color: COLORS.ink,
  },
  pwMsgText: {
    fontSize: 12,
    fontWeight: '600',
  },
  demoRolesCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    gap: 8,
    ...SHADOWS.card,
  },
  demoRolesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  demoRolesTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  demoRolesSub: {
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.inkMuted,
  },
  demoRolesList: {
    gap: 8,
    marginTop: 2,
  },
  demoRoleItem: {
    backgroundColor: COLORS.bg,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    gap: 5,
  },
  demoRoleTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  demoRoleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  demoRoleBadgeAdmin: {
    backgroundColor: COLORS.accentSoft,
  },
  demoRoleBadgeEditor: {
    backgroundColor: COLORS.amberBg,
  },
  demoRoleBadgeUser: {
    backgroundColor: COLORS.surfaceMuted,
  },
  demoRoleBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  demoRoleBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  demoPrefillBtn: {
    height: 30,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  demoPrefillBtnText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  demoEnterBtn: {
    height: 30,
    paddingHorizontal: 11,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  demoEnterBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  demoRoleDesc: {
    fontSize: 12,
    color: COLORS.inkSecondary,
    lineHeight: 17,
  },
  demoRoleCreds: {
    fontSize: 11.5,
    color: COLORS.inkMuted,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
});
