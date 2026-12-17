import React from 'react';
import {
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  CalendarDays,
  ChevronRight,
  CloudSun,
  Footprints,
  Globe,
  Radio,
  ShieldCheck,
  Trophy,
  User,
  X,
} from 'lucide-react-native';
import { Text } from './Typography';
import { SUPPORTED_LANGUAGES, SupportedLanguage } from '../types/heritage';
import { AuthSessionState } from '../services/authService';
import { WeatherSnapshot } from '../services/weatherService';
import { useSheetDragGesture } from '../hooks/useSheetDragGesture';
import { COLORS, RADII, SHADOWS, SPACING } from '../theme';

export interface AvatarMenuSheetProps {
  visible: boolean;
  topInset: number;
  isWideWeb: boolean;
  authState: AuthSessionState;
  isAdminPreviewMode: boolean;
  visitedCount: number;
  savedItinerariesCount?: number;
  totalSitesCount: number;
  selectedLanguage: SupportedLanguage;
  onSelectLanguage: (lang: SupportedLanguage) => void;
  autoProximityAlert: boolean;
  onToggleAutoProximityAlert: (next: boolean) => void;
  isLocatingGps: boolean;
  gpsStatusText: string;
  weather: WeatherSnapshot | null;
  onClose: () => void;
  onOpenAuthModal: () => void;
  onReturnToAdminStudio: () => void;
  onOpenItineraryModal?: () => void;
  onOpenJourneyModal: () => void;
  onOpenRankingModal: () => void;
  onOpenWeatherSheet: () => void;
  onRefreshGps: () => void;
}

interface AvatarMenuCopy {
  signInTitle: string;
  signInSub: string;
  memberFallback: string;
  returnAdmin: string;
  itineraryTitle: string;
  journeyTitle: string;
  rankingTitle: string;
  languageTitle: string;
  proximityTitle: string;
  proximitySub: string;
  weatherTitle: string;
  weatherFallback: string;
  closeLabel: string;
}

const AVATAR_MENU_COPY: Record<SupportedLanguage, AvatarMenuCopy> = {
  vi: {
    signInTitle: 'Đăng nhập DiGo',
    signInSub: 'Lưu hành trình di sản của bạn',
    memberFallback: 'Thành viên DiGo',
    returnAdmin: 'Quay lại Admin Studio',
    itineraryTitle: 'Lập lịch trình & Đã lưu',
    journeyTitle: 'Hành trình & Huy hiệu',
    rankingTitle: 'Bảng xếp hạng',
    languageTitle: 'Ngôn ngữ',
    proximityTitle: 'Gợi ý khi đến gần',
    proximitySub: 'Trong 150m',
    weatherTitle: 'Thời tiết',
    weatherFallback: 'Dự báo 4 giờ',
    closeLabel: 'Đóng menu',
  },
  en: {
    signInTitle: 'Sign in to DiGo',
    signInSub: 'Save your heritage journeys',
    memberFallback: 'DiGo Member',
    returnAdmin: 'Back to Admin Studio',
    itineraryTitle: 'Plan & Saved Trips',
    journeyTitle: 'Journeys & Badges',
    rankingTitle: 'Leaderboard',
    languageTitle: 'Language',
    proximityTitle: 'Nearby site alert',
    proximitySub: 'Within 150m',
    weatherTitle: 'Weather',
    weatherFallback: '4-hour forecast',
    closeLabel: 'Close menu',
  },
  fr: {
    signInTitle: 'Connexion à DiGo',
    signInSub: 'Enregistrez vos parcours patrimoniaux',
    memberFallback: 'Membre DiGo',
    returnAdmin: 'Retour à Admin Studio',
    itineraryTitle: 'Itinéraires multi-jours',
    journeyTitle: 'Parcours & Badges',
    rankingTitle: 'Classement',
    languageTitle: 'Langue',
    proximityTitle: 'Alerte à proximité',
    proximitySub: 'Moins de 150m',
    weatherTitle: 'Météo',
    weatherFallback: 'Prévisions 4h',
    closeLabel: 'Fermer le menu',
  },
  zh: {
    signInTitle: '登录 DiGo',
    signInSub: '保存您的文化遗产之旅',
    memberFallback: 'DiGo 会员',
    returnAdmin: '返回管理后台',
    itineraryTitle: '多日行程与收藏',
    journeyTitle: '足迹与徽章',
    rankingTitle: '排行榜',
    languageTitle: '语言',
    proximityTitle: '靠近自动提醒',
    proximitySub: '150米内',
    weatherTitle: '天气',
    weatherFallback: '未来4小时',
    closeLabel: '关闭菜单',
  },
  ja: {
    signInTitle: 'DiGo にログイン',
    signInSub: '遺産巡りの記録を保存',
    memberFallback: 'DiGo メンバー',
    returnAdmin: '管理スタジオへ戻る',
    itineraryTitle: '複数日プラン＆保存済み',
    journeyTitle: '旅の記録とバッジ',
    rankingTitle: 'ランキング',
    languageTitle: '言語',
    proximityTitle: '接近アラート',
    proximitySub: '150m以内',
    weatherTitle: '天気',
    weatherFallback: '4時間予報',
    closeLabel: 'メニューを閉じる',
  },
};

export const AvatarMenuSheet: React.FC<AvatarMenuSheetProps> = ({
  visible,
  topInset,
  isWideWeb,
  authState,
  isAdminPreviewMode,
  visitedCount,
  savedItinerariesCount = 0,
  selectedLanguage,
  onSelectLanguage,
  autoProximityAlert,
  onToggleAutoProximityAlert,
  weather,
  onClose,
  onOpenAuthModal,
  onReturnToAdminStudio,
  onOpenItineraryModal,
  onOpenJourneyModal,
  onOpenRankingModal,
  onOpenWeatherSheet,
}) => {
  const copy = AVATAR_MENU_COPY[selectedLanguage] || AVATAR_MENU_COPY.vi;

  const menuSheetDrag = useSheetDragGesture({
    enabled: !isWideWeb && visible,
    allowDragDown: true,
    allowDragUp: false,
    dismissOnSwipeDown: true,
    onSwipeDown: onClose,
    resetKey: visible,
  });

  const avatarInitial = authState.isAuthenticated
    ? (authState.profile?.display_name || authState.profile?.email || 'D')
        .trim()
        .charAt(0)
        .toUpperCase()
    : null;

  const closeAndOpen = (action: () => void) => {
    onClose();
    if (Platform.OS === 'web') {
      action();
    } else {
      // Avoid native iOS/Android Modal-to-Modal dismissal race
      setTimeout(action, 180);
    }
  };

  const sheetContent = (
    <ScrollView
      showsVerticalScrollIndicator={false}
      bounces={false}
      contentContainerStyle={[
        styles.sheetBody,
        !isWideWeb && styles.sheetBodyMobile,
      ]}
    >
      {/* Row 1: Account Row (Whole row tappable -> AuthModal) + Minimal Close X */}
      <View style={styles.accountHeaderRow}>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => closeAndOpen(onOpenAuthModal)}
          style={styles.accountTapArea}
        >
          <View
            style={[
              styles.avatarCircle,
              authState.isAuthenticated && styles.avatarCircleAuth,
            ]}
          >
            {avatarInitial ? (
              <Text style={styles.avatarInitial}>{avatarInitial}</Text>
            ) : (
              <User size={19} color={COLORS.accentDeep} strokeWidth={1.9} />
            )}
          </View>

          <View style={styles.accountTextCol}>
            <Text style={styles.accountTitle} numberOfLines={1}>
              {authState.isAuthenticated
                ? authState.profile?.display_name || copy.memberFallback
                : copy.signInTitle}
            </Text>
            <Text style={styles.accountSub} numberOfLines={1}>
              {authState.isAuthenticated
                ? authState.profile?.email || copy.signInSub
                : copy.signInSub}
            </Text>
          </View>

          <ChevronRight size={16} color={COLORS.inkMuted} strokeWidth={2} />
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.75}
          onPress={onClose}
          style={styles.closeBtn}
          accessibilityLabel={copy.closeLabel}
        >
          <X size={15} color={COLORS.inkSecondary} strokeWidth={2.2} />
        </TouchableOpacity>
      </View>

      {/* Admin Preview Return Row (only for Admin/Editor in Guest preview) */}
      {isAdminPreviewMode && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            onClose();
            onReturnToAdminStudio();
          }}
          style={styles.adminReturnRow}
        >
          <ShieldCheck size={16} color={COLORS.onAccent} strokeWidth={2} />
          <Text style={styles.adminReturnText}>{copy.returnAdmin}</Text>
          <ChevronRight size={15} color={COLORS.onAccent} />
        </TouchableOpacity>
      )}

      <View style={styles.hairline} />

      {/* Group 1: Personal Exploration (Flat Apple-style list rows) */}
      {onOpenItineraryModal && (
        <>
          <TouchableOpacity
            activeOpacity={0.72}
            onPress={() => closeAndOpen(onOpenItineraryModal)}
            style={styles.flatRow}
          >
            <CalendarDays size={18} color={COLORS.accent} strokeWidth={1.9} />
            <Text style={styles.flatRowTitle}>{copy.itineraryTitle}</Text>
            <View style={styles.flatRowRight}>
              {savedItinerariesCount > 0 && (
                <Text style={styles.flatRowValue}>{savedItinerariesCount}</Text>
              )}
              <ChevronRight size={16} color={COLORS.inkMuted} strokeWidth={2} />
            </View>
          </TouchableOpacity>
          <View style={styles.insetHairline} />
        </>
      )}

      <TouchableOpacity
        activeOpacity={0.72}
        onPress={() => closeAndOpen(onOpenJourneyModal)}
        style={styles.flatRow}
      >
        <Footprints size={18} color={COLORS.ink} strokeWidth={1.85} />
        <Text style={styles.flatRowTitle}>{copy.journeyTitle}</Text>
        <View style={styles.flatRowRight}>
          {visitedCount > 0 && (
            <Text style={styles.flatRowValue}>{visitedCount}</Text>
          )}
          <ChevronRight size={16} color={COLORS.inkMuted} strokeWidth={2} />
        </View>
      </TouchableOpacity>

      <View style={styles.insetHairline} />

      <TouchableOpacity
        activeOpacity={0.72}
        onPress={() => closeAndOpen(onOpenRankingModal)}
        style={styles.flatRow}
      >
        <Trophy size={18} color={COLORS.ink} strokeWidth={1.85} />
        <Text style={styles.flatRowTitle}>{copy.rankingTitle}</Text>
        <ChevronRight size={16} color={COLORS.inkMuted} strokeWidth={2} />
      </TouchableOpacity>

      <View style={styles.hairline} />

      {/* Group 2: 1-Tap 5-Language Strip (VI · EN · FR · ZH · JA) */}
      <View style={styles.langBlock}>
        <View style={styles.langLabelRow}>
          <Globe size={17} color={COLORS.ink} strokeWidth={1.85} />
          <Text style={styles.flatRowTitle}>{copy.languageTitle}</Text>
        </View>
        <View style={styles.langPillRow}>
          {SUPPORTED_LANGUAGES.map((lang) => {
            const active = selectedLanguage === lang.code;
            return (
              <TouchableOpacity
                key={lang.code}
                activeOpacity={0.8}
                onPress={() => onSelectLanguage(lang.code)}
                style={[styles.langPill, active && styles.langPillActive]}
                accessibilityLabel={lang.nativeLabel}
              >
                <Text
                  style={[
                    styles.langPillText,
                    active && styles.langPillTextActive,
                  ]}
                >
                  {lang.code.toUpperCase()}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.insetHairline} />

      {/* Proximity < 150m Toggle */}
      <View style={styles.flatRow}>
        <Radio size={18} color={COLORS.ink} strokeWidth={1.85} />
        <View style={styles.flatRowTextCol}>
          <Text style={styles.flatRowTitle}>{copy.proximityTitle}</Text>
          <Text style={styles.flatRowSub}>{copy.proximitySub}</Text>
        </View>
        <Switch
          value={autoProximityAlert}
          onValueChange={onToggleAutoProximityAlert}
          trackColor={{
            false: COLORS.borderStrong,
            true: COLORS.accent,
          }}
          thumbColor={COLORS.white}
        />
      </View>

      <View style={styles.insetHairline} />

      {/* Live Weather Row */}
      <TouchableOpacity
        activeOpacity={0.72}
        onPress={() => closeAndOpen(onOpenWeatherSheet)}
        style={styles.flatRow}
      >
        <CloudSun size={18} color={COLORS.ink} strokeWidth={1.85} />
        <Text style={styles.flatRowTitle}>{copy.weatherTitle}</Text>
        <View style={styles.flatRowRight}>
          <Text style={styles.flatRowValue} numberOfLines={1}>
            {weather
              ? `${Math.round(weather.temperatureC)}°C`
              : copy.weatherFallback}
          </Text>
          <ChevronRight size={16} color={COLORS.inkMuted} strokeWidth={2} />
        </View>
      </TouchableOpacity>
    </ScrollView>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType={isWideWeb ? 'fade' : 'slide'}
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.backdrop,
          isWideWeb ? styles.backdropDesktop : styles.backdropMobile,
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel={copy.closeLabel}
        />

        {isWideWeb ? (
          <View
            style={[
              styles.popoverCard,
              { marginTop: Math.max(topInset, 8) + 60 },
            ]}
          >
            {sheetContent}
          </View>
        ) : (
          <Animated.View
            style={[styles.bottomSheetCard, menuSheetDrag.animatedSheetStyle]}
          >
            <View
              {...menuSheetDrag.panHandlers}
              style={[styles.grabberWrap, menuSheetDrag.grabberWebStyle]}
              accessibilityRole="adjustable"
              accessibilityLabel={copy.closeLabel}
            >
              <View style={styles.grabberHandle} />
            </View>
            {sheetContent}
          </Animated.View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 46, 38, 0.26)',
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(6px)',
          WebkitBackdropFilter: 'blur(6px)',
        } as object)
      : {}),
  },
  backdropDesktop: {
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
  },
  backdropMobile: {
    justifyContent: 'flex-end',
  },
  popoverCard: {
    marginLeft: SPACING.lg,
    width: 344,
    maxHeight: '82%',
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHADOWS.floating,
  },
  bottomSheetCard: {
    width: '100%',
    maxHeight: '82%',
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHADOWS.floating,
  },
  sheetBody: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 14,
  },
  sheetBodyMobile: {
    paddingTop: 4,
    paddingBottom: 24,
  },
  grabberWrap: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  grabberHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.borderStrong,
  },
  accountHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 12,
  },
  accountTapArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accentSoft,
  },
  avatarCircleAuth: {
    backgroundColor: COLORS.accent,
  },
  avatarInitial: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  accountTextCol: {
    flex: 1,
    gap: 1,
  },
  accountTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: COLORS.ink,
  },
  accountSub: {
    fontSize: 12.5,
    color: COLORS.inkMuted,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceMuted,
  },
  adminReturnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 13,
    paddingVertical: 10,
    marginBottom: 10,
    borderRadius: 12,
    backgroundColor: COLORS.accent,
  },
  adminReturnText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  hairline: {
    height: 1,
    backgroundColor: COLORS.hairline,
    marginVertical: 4,
  },
  insetHairline: {
    height: 1,
    backgroundColor: COLORS.hairline,
    marginLeft: 30,
  },
  flatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 10,
  },
  flatRowTextCol: {
    flex: 1,
    gap: 1,
  },
  flatRowTitle: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  flatRowSub: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  flatRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  flatRowValue: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  langBlock: {
    paddingVertical: 11,
    gap: 10,
  },
  langLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  langPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  langPill: {
    flex: 1,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bg,
  },
  langPillActive: {
    backgroundColor: COLORS.accent,
  },
  langPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  langPillTextActive: {
    color: COLORS.onAccent,
  },
});
