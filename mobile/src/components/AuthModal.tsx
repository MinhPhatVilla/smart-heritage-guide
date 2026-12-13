import { Text, TextInput } from './Typography';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ChevronDown,
  ChevronRight,
  CloudUpload,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  PenSquare,
  ShieldCheck,
  User,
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
import { COLORS, RADII, SHADOWS, SPACING } from '../theme';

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
type FocusableField = 'name' | 'email' | 'password' | null;

interface AuthCopy {
  loginTitle: string;
  registerTitle: string;
  tagline: string;
  displayNamePlaceholder: string;
  emailPlaceholder: string;
  passwordPlaceholder: string;
  passwordMinPlaceholder: string;
  loginBtn: string;
  registerBtn: string;
  processing: string;
  noAccountPrompt: string;
  createNowAction: string;
  hasAccountPrompt: string;
  loginNowAction: string;
  continueGuest: string;
  quickRoleToggle: string;
  roleAdmin: string;
  roleAdminDesc: string;
  roleEditor: string;
  roleEditorDesc: string;
  roleUser: string;
  roleUserDesc: string;
  memberBadge: string;
  statSites: string;
  statWalk: string;
  statDist: string;
  openAdminStudio: string;
  openEditorSpace: string;
  syncing: string;
  syncCloud: string;
  syncCloudCount: (n: number) => string;
  changePassword: string;
  currentPwPlaceholder: string;
  newPwPlaceholder: string;
  confirmPwPlaceholder: string;
  updatingPw: string;
  updatePwBtn: string;
  logout: string;
  errMissingCreds: string;
  errShortPw: string;
  errPwMissing: string;
  errPwShort: string;
  errPwMismatch: string;
  pwUpdatedOk: string;
  pwUpdateFailed: string;
}

const AUTH_COPY: Record<SupportedLanguage, AuthCopy> = {
  vi: {
    loginTitle: 'Đăng nhập vào DiGo',
    registerTitle: 'Tạo tài khoản DiGo',
    tagline: 'Mỗi bước chân, một câu chuyện di sản Việt.',
    displayNamePlaceholder: 'Tên hiển thị',
    emailPlaceholder: 'Email',
    passwordPlaceholder: 'Mật khẩu',
    passwordMinPlaceholder: 'Mật khẩu (tối thiểu 6 ký tự)',
    loginBtn: 'Đăng nhập',
    registerBtn: 'Tạo tài khoản',
    processing: 'Đang xử lý...',
    noAccountPrompt: 'Chưa có tài khoản?',
    createNowAction: 'Tạo ngay',
    hasAccountPrompt: 'Đã có tài khoản?',
    loginNowAction: 'Đăng nhập',
    continueGuest: 'Tiếp tục với chế độ Khách',
    quickRoleToggle: 'Trải nghiệm nhanh theo vai trò',
    roleAdmin: 'Quản trị viên',
    roleAdminDesc: 'Quản trị & kiểm duyệt toàn hệ thống',
    roleEditor: 'Biên tập viên',
    roleEditorDesc: 'Cập nhật di tích, ảnh & 5 ngôn ngữ',
    roleUser: 'Du khách',
    roleUserDesc: 'Khám phá, check-in & bảng xếp hạng',
    memberBadge: 'Thành viên',
    statSites: 'Di tích',
    statWalk: 'Đi bộ',
    statDist: 'Quãng đường',
    openAdminStudio: 'Mở Admin Studio',
    openEditorSpace: 'Mở không gian Biên tập',
    syncing: 'Đang đồng bộ...',
    syncCloud: 'Đồng bộ hành trình lên Cloud',
    syncCloudCount: (n) => `Đồng bộ ${n} hành trình lên Cloud`,
    changePassword: 'Đổi mật khẩu',
    currentPwPlaceholder: 'Mật khẩu hiện tại',
    newPwPlaceholder: 'Mật khẩu mới (tối thiểu 6 ký tự)',
    confirmPwPlaceholder: 'Nhập lại mật khẩu mới',
    updatingPw: 'Đang cập nhật...',
    updatePwBtn: 'Cập nhật mật khẩu',
    logout: 'Đăng xuất',
    errMissingCreds: 'Vui lòng nhập đầy đủ Email và Mật khẩu.',
    errShortPw: 'Mật khẩu cần tối thiểu 6 ký tự.',
    errPwMissing: 'Vui lòng nhập đủ mật khẩu cũ và mới.',
    errPwShort: 'Mật khẩu mới cần tối thiểu 6 ký tự.',
    errPwMismatch: 'Xác nhận mật khẩu mới chưa khớp.',
    pwUpdatedOk: 'Đã cập nhật mật khẩu thành công.',
    pwUpdateFailed: 'Không thể đổi mật khẩu.',
  },
  en: {
    loginTitle: 'Sign in to DiGo',
    registerTitle: 'Create your DiGo account',
    tagline: "Every step, a story of Vietnam's heritage.",
    displayNamePlaceholder: 'Display name',
    emailPlaceholder: 'Email',
    passwordPlaceholder: 'Password',
    passwordMinPlaceholder: 'Password (min 6 characters)',
    loginBtn: 'Sign In',
    registerBtn: 'Create Account',
    processing: 'Please wait...',
    noAccountPrompt: "Don't have an account?",
    createNowAction: 'Sign up',
    hasAccountPrompt: 'Already have an account?',
    loginNowAction: 'Sign in',
    continueGuest: 'Continue as Guest',
    quickRoleToggle: 'Quick role preview',
    roleAdmin: 'Administrator',
    roleAdminDesc: 'Full governance, moderation & management',
    roleEditor: 'Editor',
    roleEditorDesc: 'Manage heritage sites, media & 5 languages',
    roleUser: 'Traveler',
    roleUserDesc: 'Explore, check in & join the leaderboard',
    memberBadge: 'Member',
    statSites: 'Sites',
    statWalk: 'Walked',
    statDist: 'Distance',
    openAdminStudio: 'Open Admin Studio',
    openEditorSpace: 'Open Editor Workspace',
    syncing: 'Syncing...',
    syncCloud: 'Sync journeys to Cloud',
    syncCloudCount: (n) => `Sync ${n} journeys to Cloud`,
    changePassword: 'Change password',
    currentPwPlaceholder: 'Current password',
    newPwPlaceholder: 'New password (min 6 characters)',
    confirmPwPlaceholder: 'Confirm new password',
    updatingPw: 'Updating...',
    updatePwBtn: 'Update password',
    logout: 'Sign out',
    errMissingCreds: 'Please enter both Email and Password.',
    errShortPw: 'Password must be at least 6 characters.',
    errPwMissing: 'Please enter current and new passwords.',
    errPwShort: 'New password must be at least 6 characters.',
    errPwMismatch: 'New password confirmation does not match.',
    pwUpdatedOk: 'Password updated successfully.',
    pwUpdateFailed: 'Unable to update password.',
  },
  fr: {
    loginTitle: 'Connexion à DiGo',
    registerTitle: 'Créer un compte DiGo',
    tagline: 'Chaque pas, une histoire du patrimoine vietnamien.',
    displayNamePlaceholder: 'Nom affiché',
    emailPlaceholder: 'E-mail',
    passwordPlaceholder: 'Mot de passe',
    passwordMinPlaceholder: 'Mot de passe (6 caractères min.)',
    loginBtn: 'Se connecter',
    registerBtn: 'Créer un compte',
    processing: 'Traitement...',
    noAccountPrompt: 'Pas encore de compte ?',
    createNowAction: "S'inscrire",
    hasAccountPrompt: 'Déjà un compte ?',
    loginNowAction: 'Se connecter',
    continueGuest: 'Continuer en mode Invité',
    quickRoleToggle: 'Aperçu rapide par rôle',
    roleAdmin: 'Administrateur',
    roleAdminDesc: 'Gestion complète et modération',
    roleEditor: 'Éditeur',
    roleEditorDesc: 'Sites patrimoniaux, photos et 5 langues',
    roleUser: 'Voyageur',
    roleUserDesc: 'Explorer, check-in et classement',
    memberBadge: 'Membre',
    statSites: 'Sites',
    statWalk: 'Marche',
    statDist: 'Distance',
    openAdminStudio: 'Ouvrir Admin Studio',
    openEditorSpace: 'Ouvrir espace Éditeur',
    syncing: 'Synchronisation...',
    syncCloud: 'Synchroniser sur le Cloud',
    syncCloudCount: (n) => `Synchroniser ${n} trajets sur le Cloud`,
    changePassword: 'Changer le mot de passe',
    currentPwPlaceholder: 'Mot de passe actuel',
    newPwPlaceholder: 'Nouveau mot de passe (6 car. min.)',
    confirmPwPlaceholder: 'Confirmer le nouveau mot de passe',
    updatingPw: 'Mise à jour...',
    updatePwBtn: 'Mettre à jour',
    logout: 'Se déconnecter',
    errMissingCreds: 'Veuillez saisir votre e-mail et mot de passe.',
    errShortPw: 'Le mot de passe doit contenir au moins 6 caractères.',
    errPwMissing: 'Veuillez remplir les mots de passe.',
    errPwShort: '6 caractères minimum requis.',
    errPwMismatch: 'La confirmation ne correspond pas.',
    pwUpdatedOk: 'Mot de passe mis à jour.',
    pwUpdateFailed: 'Impossible de changer le mot de passe.',
  },
  zh: {
    loginTitle: '登录 DiGo',
    registerTitle: '创建 DiGo 账号',
    tagline: '每一步，都是一段越南文化遗产的故事。',
    displayNamePlaceholder: '显示名称',
    emailPlaceholder: '电子邮箱',
    passwordPlaceholder: '密码',
    passwordMinPlaceholder: '密码（至少 6 位）',
    loginBtn: '登录',
    registerBtn: '创建账号',
    processing: '正在处理...',
    noAccountPrompt: '还没有账号？',
    createNowAction: '立即注册',
    hasAccountPrompt: '已有账号？',
    loginNowAction: '登录',
    continueGuest: '以访客身份继续',
    quickRoleToggle: '按角色快速体验',
    roleAdmin: '管理员',
    roleAdminDesc: '全站管理、审核与权限配置',
    roleEditor: '编辑员',
    roleEditorDesc: '编辑遗迹、图片与 5 种语言',
    roleUser: '旅行者',
    roleUserDesc: '探索打卡、记录足迹与排行榜',
    memberBadge: '会员',
    statSites: '遗迹',
    statWalk: '步行',
    statDist: '距离',
    openAdminStudio: '打开管理后台',
    openEditorSpace: '打开编辑工作区',
    syncing: '正在同步...',
    syncCloud: '同步行程至云端',
    syncCloudCount: (n) => `同步 ${n} 条行程至云端`,
    changePassword: '修改密码',
    currentPwPlaceholder: '当前密码',
    newPwPlaceholder: '新密码（至少 6 位）',
    confirmPwPlaceholder: '再次输入新密码',
    updatingPw: '正在更新...',
    updatePwBtn: '更新密码',
    logout: '退出登录',
    errMissingCreds: '请输入完整的邮箱和密码。',
    errShortPw: '密码至少需要 6 个字符。',
    errPwMissing: '请输入当前密码和新密码。',
    errPwShort: '新密码至少需要 6 个字符。',
    errPwMismatch: '两次输入的新密码不一致。',
    pwUpdatedOk: '密码已成功更新。',
    pwUpdateFailed: '无法更新密码。',
  },
  ja: {
    loginTitle: 'DiGo にログイン',
    registerTitle: 'DiGo アカウント作成',
    tagline: '一歩ごとに、ベトナム遺産の物語を。',
    displayNamePlaceholder: '表示名',
    emailPlaceholder: 'メールアドレス',
    passwordPlaceholder: 'パスワード',
    passwordMinPlaceholder: 'パスワード（6文字以上）',
    loginBtn: 'ログイン',
    registerBtn: 'アカウント作成',
    processing: '処理中...',
    noAccountPrompt: 'アカウントをお持ちでないですか？',
    createNowAction: '新規登録',
    hasAccountPrompt: 'すでにアカウントをお持ちですか？',
    loginNowAction: 'ログイン',
    continueGuest: 'ゲストとして続ける',
    quickRoleToggle: 'ロール別クイック体験',
    roleAdmin: '管理者',
    roleAdminDesc: 'システム全体の管理・承認',
    roleEditor: '編集者',
    roleEditorDesc: '遺産情報・写真・5言語の編集',
    roleUser: '旅行者',
    roleUserDesc: '探索・チェックイン・ランキング',
    memberBadge: 'メンバー',
    statSites: '遺産',
    statWalk: '歩行',
    statDist: '距離',
    openAdminStudio: '管理スタジオを開く',
    openEditorSpace: '編集スペースを開く',
    syncing: '同期中...',
    syncCloud: 'クラウドに同期',
    syncCloudCount: (n) => `${n} 件の記録をクラウドに同期`,
    changePassword: 'パスワードを変更',
    currentPwPlaceholder: '現在のパスワード',
    newPwPlaceholder: '新しいパスワード（6文字以上）',
    confirmPwPlaceholder: '新しいパスワードを再入力',
    updatingPw: '更新中...',
    updatePwBtn: 'パスワードを更新',
    logout: 'ログアウト',
    errMissingCreds: 'メールアドレスとパスワードを入力してください。',
    errShortPw: 'パスワードは6文字以上にしてください。',
    errPwMissing: '現在のパスワードと新しいパスワードを入力してください。',
    errPwShort: '新しいパスワードは6文字以上にしてください。',
    errPwMismatch: '確認用パスワードが一致しません。',
    pwUpdatedOk: 'パスワードを更新しました。',
    pwUpdateFailed: 'パスワードを更新できませんでした。',
  },
};

interface DemoRoleAccount {
  role: 'admin' | 'editor' | 'user';
  email: string;
  password: string;
  fallbackName: string;
}

const DEMO_ROLE_ACCOUNTS: DemoRoleAccount[] = [
  {
    role: 'admin',
    email: 'admin@smartheritage.vn',
    password: 'AdminHeritage@2026',
    fallbackName: 'Quản Trị Viên Di Sản',
  },
  {
    role: 'editor',
    email: 'editor@smartheritage.vn',
    password: 'EditorHeritage@2026',
    fallbackName: 'Biên Tập Viên Di Sản',
  },
  {
    role: 'user',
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
  const { width: viewportWidth } = useWindowDimensions();
  const isDialog = viewportWidth >= 600;
  const copy = AUTH_COPY[selectedLanguage] || AUTH_COPY.vi;

  const [mode, setMode] = useState<AuthTabMode>('login');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [displayName, setDisplayName] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [focusedField, setFocusedField] = useState<FocusableField>(null);
  const [showDemoRoles, setShowDemoRoles] = useState<boolean>(false);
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

  const webOutlineNone =
    Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

  const handleChangePassword = async () => {
    setPwNotice(null);
    if (!currentPw.trim() || !newPw.trim()) {
      setPwNotice({ ok: false, text: copy.errPwMissing });
      return;
    }
    if (newPw.length < 6) {
      setPwNotice({ ok: false, text: copy.errPwShort });
      return;
    }
    if (newPw !== confirmPw) {
      setPwNotice({ ok: false, text: copy.errPwMismatch });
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
        text: res.data.message || copy.pwUpdatedOk,
      });
    } else {
      setPwNotice({
        ok: false,
        text: res.error || copy.pwUpdateFailed,
      });
    }
  };

  const handleSubmit = async () => {
    setErrorMsg(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg(copy.errMissingCreds);
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setErrorMsg(copy.errShortPw);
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
      setShowPassword(false);
      onAuthSuccess(result.data.profile);
    } else {
      setErrorMsg(result.error);
    }
  };

  const handleQuickRoleLogin = async (account: DemoRoleAccount) => {
    setMode('login');
    setErrorMsg(null);
    setEmail(account.email);
    setPassword('');
    setIsSubmitting(true);
    const result = await loginAccount(account.email, account.password);
    setIsSubmitting(false);

    if (result.ok) {
      setShowDemoRoles(false);
      onAuthSuccess(result.data.profile);
      return;
    }

    // Fallback chế độ Local Preview khi Backend chưa bật, giúp kiểm thử ngay cả 3 vai trò
    if (result.isOffline) {
      setShowDemoRoles(false);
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
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setIsSubmitting(false);
    onClose();
  };

  const profile = authState.profile;
  const initials = (profile?.display_name || 'DG')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const renderContent = () => {
    if (authState.isAuthenticated && profile) {
      const roleLabel =
        profile.role === 'admin'
          ? copy.roleAdmin
          : profile.role === 'editor'
            ? copy.roleEditor
            : copy.memberBadge;

      return (
        <View style={styles.bodyStack}>
          {/* Centered Minimalist Identity */}
          <View style={styles.heroBlock}>
            <View style={styles.profileAvatarCircle}>
              <Text style={styles.profileAvatarText}>{initials || 'DG'}</Text>
            </View>
            <Text style={styles.title} numberOfLines={1}>
              {profile.display_name}
            </Text>
            <View style={styles.profileMetaRow}>
              {profile.email ? (
                <Text style={styles.subtitle} numberOfLines={1}>
                  {profile.email}
                </Text>
              ) : null}
              <View style={styles.rolePill}>
                <Text style={styles.rolePillText}>{roleLabel}</Text>
              </View>
            </View>
          </View>

          {/* Flat 3-Column Metric Strip (No Nested Boxes) */}
          <View style={styles.statStrip}>
            <View style={styles.statCell}>
              <Text style={styles.statValue}>
                {profile.verified_sites_count}
              </Text>
              <Text style={styles.statLabel}>{copy.statSites}</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCell}>
              <Text style={styles.statValue} numberOfLines={1}>
                {formatWalkingDuration(profile.total_verified_walking_seconds)}
              </Text>
              <Text style={styles.statLabel}>{copy.statWalk}</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCell}>
              <Text style={styles.statValue} numberOfLines={1}>
                {formatDistance(profile.total_verified_walking_meters)}
              </Text>
              <Text style={styles.statLabel}>{copy.statDist}</Text>
            </View>
          </View>

          {/* Primary Actions */}
          <View style={styles.actionsStack}>
            {(profile.role === 'admin' || profile.role === 'editor') &&
              onOpenAdminDashboard && (
                <TouchableOpacity
                  onPress={onOpenAdminDashboard}
                  style={styles.primaryBtn}
                  activeOpacity={0.86}
                >
                  <ShieldCheck size={16} color={COLORS.onAccent} />
                  <Text style={styles.primaryBtnText}>
                    {profile.role === 'admin'
                      ? copy.openAdminStudio
                      : copy.openEditorSpace}
                  </Text>
                </TouchableOpacity>
              )}

            <TouchableOpacity
              onPress={onSyncOfflineJourneys}
              disabled={isSyncing}
              style={[
                profile.role === 'admin' || profile.role === 'editor'
                  ? styles.secondaryBtn
                  : styles.primaryBtn,
                isSyncing && styles.btnDisabled,
              ]}
              activeOpacity={0.85}
            >
              {isSyncing ? (
                <ActivityIndicator
                  size="small"
                  color={
                    profile.role === 'admin' || profile.role === 'editor'
                      ? COLORS.accentDeep
                      : COLORS.onAccent
                  }
                />
              ) : (
                <CloudUpload
                  size={16}
                  color={
                    profile.role === 'admin' || profile.role === 'editor'
                      ? COLORS.accentDeep
                      : COLORS.onAccent
                  }
                />
              )}
              <Text
                style={
                  profile.role === 'admin' || profile.role === 'editor'
                    ? styles.secondaryBtnText
                    : styles.primaryBtnText
                }
              >
                {isSyncing
                  ? copy.syncing
                  : localJourneysCount > 0
                    ? copy.syncCloudCount(localJourneysCount)
                    : copy.syncCloud}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Collapsible Change Password */}
          <View style={styles.hairline} />
          <View style={styles.pwSection}>
            <TouchableOpacity
              onPress={() => {
                setPwNotice(null);
                setPwOpen((v) => !v);
              }}
              style={styles.inlineLinkRow}
              activeOpacity={0.75}
            >
              <View style={styles.inlineLinkLeft}>
                <KeyRound size={15} color={COLORS.inkSecondary} />
                <Text style={styles.inlineLinkTitle}>
                  {copy.changePassword}
                </Text>
              </View>
              <ChevronDown
                size={15}
                color={COLORS.inkMuted}
                style={pwOpen ? { transform: [{ rotate: '180deg' }] } : undefined}
              />
            </TouchableOpacity>

            {pwOpen && (
              <View style={styles.pwForm}>
                <TextInput
                  value={currentPw}
                  onChangeText={setCurrentPw}
                  secureTextEntry
                  placeholder={copy.currentPwPlaceholder}
                  placeholderTextColor={COLORS.inkMuted}
                  style={[styles.inputField, webOutlineNone]}
                />
                <TextInput
                  value={newPw}
                  onChangeText={setNewPw}
                  secureTextEntry
                  placeholder={copy.newPwPlaceholder}
                  placeholderTextColor={COLORS.inkMuted}
                  style={[styles.inputField, webOutlineNone]}
                />
                <TextInput
                  value={confirmPw}
                  onChangeText={setConfirmPw}
                  secureTextEntry
                  placeholder={copy.confirmPwPlaceholder}
                  placeholderTextColor={COLORS.inkMuted}
                  style={[styles.inputField, webOutlineNone]}
                  onSubmitEditing={handleChangePassword}
                />
                {pwNotice && (
                  <Text
                    style={[
                      styles.inlineMessage,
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
                    <ActivityIndicator size="small" color={COLORS.onAccent} />
                  ) : null}
                  <Text style={styles.primaryBtnText}>
                    {pwBusy ? copy.updatingPw : copy.updatePwBtn}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* Subtle Logout */}
          <TouchableOpacity
            onPress={handleLogoutPress}
            disabled={isSubmitting}
            style={styles.logoutRowBtn}
            activeOpacity={0.75}
          >
            <LogOut size={15} color={COLORS.danger} />
            <Text style={styles.logoutRowText}>{copy.logout}</Text>
          </TouchableOpacity>
        </View>
      );
    }

    // Unauthenticated — Apple-Inspired Minimalist Login / Register (5 Languages)
    return (
      <View style={styles.bodyStack}>
        {/* Full-Bleed Cropped DiGo Mark + 1-Line Title + Heritage Tagline */}
        <View style={styles.heroBlock}>
          <View style={styles.logoFrame}>
            <BrandLogo variant="mark" size={112} />
          </View>
          <Text style={styles.title}>
            {mode === 'login' ? copy.loginTitle : copy.registerTitle}
          </Text>
          <Text style={styles.subtitle}>{copy.tagline}</Text>
        </View>

        {/* Flat Form Fields (Zero Nested Card Borders) */}
        <View style={styles.formStack}>
          {mode === 'register' && (
            <TextInput
              value={displayName}
              onChangeText={setDisplayName}
              onFocus={() => setFocusedField('name')}
              onBlur={() => setFocusedField(null)}
              placeholder={copy.displayNamePlaceholder}
              placeholderTextColor={COLORS.inkMuted}
              returnKeyType="next"
              style={[
                styles.inputField,
                focusedField === 'name' && styles.inputFieldFocused,
                webOutlineNone,
              ]}
              accessibilityLabel={copy.displayNamePlaceholder}
            />
          )}

          <TextInput
            value={email}
            onChangeText={(txt) => {
              setEmail(txt);
              if (errorMsg) setErrorMsg(null);
            }}
            onFocus={() => setFocusedField('email')}
            onBlur={() => setFocusedField(null)}
            placeholder={copy.emailPlaceholder}
            placeholderTextColor={COLORS.inkMuted}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="emailAddress"
            returnKeyType="next"
            style={[
              styles.inputField,
              focusedField === 'email' && styles.inputFieldFocused,
              webOutlineNone,
            ]}
            accessibilityLabel={copy.emailPlaceholder}
          />

          <View
            style={[
              styles.passwordWrap,
              focusedField === 'password' && styles.inputFieldFocused,
            ]}
          >
            <TextInput
              value={password}
              onChangeText={(txt) => {
                setPassword(txt);
                if (errorMsg) setErrorMsg(null);
              }}
              onFocus={() => setFocusedField('password')}
              onBlur={() => setFocusedField(null)}
              placeholder={
                mode === 'register'
                  ? copy.passwordMinPlaceholder
                  : copy.passwordPlaceholder
              }
              placeholderTextColor={COLORS.inkMuted}
              secureTextEntry={!showPassword}
              textContentType={mode === 'register' ? 'newPassword' : 'password'}
              returnKeyType="done"
              onSubmitEditing={handleSubmit}
              style={[styles.passwordInput, webOutlineNone]}
              accessibilityLabel={copy.passwordPlaceholder}
            />
            <TouchableOpacity
              onPress={() => setShowPassword((prev) => !prev)}
              hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }}
              style={styles.eyeBtn}
              accessibilityLabel={
                showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'
              }
            >
              {showPassword ? (
                <EyeOff size={17} color={COLORS.inkMuted} strokeWidth={1.9} />
              ) : (
                <Eye size={17} color={COLORS.inkMuted} strokeWidth={1.9} />
              )}
            </TouchableOpacity>
          </View>

          {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}

          <TouchableOpacity
            onPress={handleSubmit}
            disabled={isSubmitting}
            style={[
              styles.primaryBtn,
              styles.submitBtnSpacing,
              isSubmitting && styles.btnDisabled,
            ]}
            activeOpacity={0.86}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color={COLORS.onAccent} />
            ) : null}
            <Text style={styles.primaryBtnText}>
              {isSubmitting
                ? copy.processing
                : mode === 'login'
                  ? copy.loginBtn
                  : copy.registerBtn}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Minimalist Switch Mode + Guest Escape */}
        <View style={styles.linksBlock}>
          <View style={styles.switchModeRow}>
            <Text style={styles.switchPrompt}>
              {mode === 'login'
                ? copy.noAccountPrompt
                : copy.hasAccountPrompt}
            </Text>
            <TouchableOpacity
              onPress={() => {
                setMode((prev) => (prev === 'login' ? 'register' : 'login'));
                setErrorMsg(null);
              }}
              hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
              activeOpacity={0.75}
            >
              <Text style={styles.switchAction}>
                {mode === 'login'
                  ? copy.createNowAction
                  : copy.loginNowAction}
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={onClose}
            style={styles.guestLinkBtn}
            activeOpacity={0.75}
          >
            <Text style={styles.guestLinkText}>{copy.continueGuest}</Text>
          </TouchableOpacity>
        </View>

        {/* Discreet Collapsible Quick Role Access (Collapsed by Default) */}
        <View style={styles.hairline} />
        <View style={styles.demoFooter}>
          <TouchableOpacity
            onPress={() => setShowDemoRoles((prev) => !prev)}
            style={styles.demoToggleBtn}
            activeOpacity={0.75}
            accessibilityLabel={copy.quickRoleToggle}
          >
            <Text style={styles.demoToggleText}>{copy.quickRoleToggle}</Text>
            <ChevronDown
              size={14}
              color={COLORS.inkMuted}
              style={
                showDemoRoles
                  ? { transform: [{ rotate: '180deg' }] }
                  : undefined
              }
            />
          </TouchableOpacity>

          {showDemoRoles && (
            <View style={styles.demoList}>
              {DEMO_ROLE_ACCOUNTS.map((acc) => {
                const isAdminAcc = acc.role === 'admin';
                const isEditorAcc = acc.role === 'editor';
                const roleLabel = isAdminAcc
                  ? copy.roleAdmin
                  : isEditorAcc
                    ? copy.roleEditor
                    : copy.roleUser;
                const roleDesc = isAdminAcc
                  ? copy.roleAdminDesc
                  : isEditorAcc
                    ? copy.roleEditorDesc
                    : copy.roleUserDesc;
                return (
                  <TouchableOpacity
                    key={acc.role}
                    onPress={() => handleQuickRoleLogin(acc)}
                    disabled={isSubmitting}
                    style={styles.demoRow}
                    activeOpacity={0.8}
                  >
                    <View
                      style={[
                        styles.demoIconBox,
                        isAdminAcc
                          ? styles.demoIconAdmin
                          : isEditorAcc
                            ? styles.demoIconEditor
                            : styles.demoIconUser,
                      ]}
                    >
                      {isAdminAcc ? (
                        <ShieldCheck size={14} color={COLORS.accentDeep} />
                      ) : isEditorAcc ? (
                        <PenSquare size={14} color={COLORS.amber} />
                      ) : (
                        <User size={14} color={COLORS.inkSecondary} />
                      )}
                    </View>
                    <View style={styles.demoTextCol}>
                      <Text style={styles.demoLabel}>{roleLabel}</Text>
                      <Text style={styles.demoSub} numberOfLines={1}>
                        {roleDesc}
                      </Text>
                    </View>
                    <ChevronRight size={15} color={COLORS.inkMuted} />
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      transparent={isDialog}
      animationType={isDialog ? 'fade' : 'slide'}
      presentationStyle={isDialog ? 'overFullScreen' : 'pageSheet'}
      onRequestClose={onClose}
    >
      {isDialog ? (
        <View style={styles.dialogBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessibilityLabel="Đóng cửa sổ tài khoản"
          />
          <View style={styles.dialogCard}>
            <TouchableOpacity
              onPress={onClose}
              style={styles.floatingCloseBtn}
              accessibilityLabel="Đóng"
              activeOpacity={0.75}
            >
              <X size={16} color={COLORS.inkSecondary} strokeWidth={2.2} />
            </TouchableOpacity>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.dialogScrollContent}
            >
              {renderContent()}
            </ScrollView>
          </View>
        </View>
      ) : (
        <SafeAreaView style={styles.mobileSafeArea} edges={['top', 'bottom']}>
          <KeyboardAvoidingView
            style={styles.flex}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.mobileTopBar}>
              <TouchableOpacity
                onPress={onClose}
                style={styles.mobileCloseBtn}
                accessibilityLabel="Đóng"
                activeOpacity={0.75}
              >
                <X size={18} color={COLORS.inkSecondary} strokeWidth={2.2} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.mobileScrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              bounces={false}
            >
              <View style={styles.mobileCenterWrap}>{renderContent()}</View>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      )}
    </Modal>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  dialogBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
    backgroundColor: 'rgba(20, 46, 38, 0.30)',
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
        } as object)
      : {}),
  },
  dialogCard: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '90%',
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xxl,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    position: 'relative',
    ...SHADOWS.floating,
  },
  dialogScrollContent: {
    paddingHorizontal: 28,
    paddingTop: 32,
    paddingBottom: 24,
  },
  floatingCloseBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileSafeArea: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  mobileTopBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.xs,
  },
  mobileCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingBottom: 28,
  },
  mobileCenterWrap: {
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
  },
  bodyStack: {
    gap: 18,
  },
  heroBlock: {
    alignItems: 'center',
    gap: 6,
  },
  logoFrame: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: '#F5F5F0',
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.45,
    color: COLORS.ink,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  formStack: {
    gap: 11,
  },
  inputField: {
    height: 48,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 14.5,
    color: COLORS.ink,
  },
  inputFieldFocused: {
    borderColor: COLORS.accent,
    backgroundColor: COLORS.surface,
  },
  passwordWrap: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingLeft: 14,
    paddingRight: 10,
  },
  passwordInput: {
    flex: 1,
    height: '100%',
    fontSize: 14.5,
    color: COLORS.ink,
  },
  eyeBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.danger,
    fontWeight: '500',
    paddingHorizontal: 2,
  },
  primaryBtn: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accent,
    borderRadius: 12,
  },
  submitBtnSpacing: {
    marginTop: 4,
  },
  secondaryBtn: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: 12,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  primaryBtnText: {
    color: COLORS.onAccent,
    fontSize: 14.5,
    fontWeight: '700',
  },
  secondaryBtnText: {
    color: COLORS.accentDeep,
    fontSize: 14,
    fontWeight: '700',
  },
  linksBlock: {
    alignItems: 'center',
    gap: 10,
  },
  switchModeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  switchPrompt: {
    fontSize: 13.5,
    color: COLORS.inkMuted,
  },
  switchAction: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.accent,
  },
  guestLinkBtn: {
    paddingVertical: 4,
  },
  guestLinkText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  hairline: {
    height: 1,
    backgroundColor: COLORS.hairline,
  },
  demoFooter: {
    gap: 10,
  },
  demoToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 2,
  },
  demoToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  demoList: {
    gap: 6,
  },
  demoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  demoIconBox: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  demoIconAdmin: {
    backgroundColor: COLORS.accentSoft,
  },
  demoIconEditor: {
    backgroundColor: COLORS.amberBg,
  },
  demoIconUser: {
    backgroundColor: COLORS.surfaceMuted,
  },
  demoTextCol: {
    flex: 1,
    gap: 1,
  },
  demoLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  demoSub: {
    fontSize: 11.5,
    color: COLORS.inkMuted,
  },
  profileAvatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  profileAvatarText: {
    color: COLORS.onAccent,
    fontSize: 19,
    fontWeight: '700',
  },
  profileMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  rolePill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
  },
  rolePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  statStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 12,
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 4,
  },
  statDivider: {
    width: 1,
    height: 26,
    backgroundColor: COLORS.border,
  },
  statValue: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  actionsStack: {
    gap: 8,
  },
  pwSection: {
    gap: 10,
  },
  inlineLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  inlineLinkLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inlineLinkTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  pwForm: {
    gap: 9,
  },
  inlineMessage: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  logoutRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: COLORS.dangerBg,
  },
  logoutRowText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.danger,
  },
});
