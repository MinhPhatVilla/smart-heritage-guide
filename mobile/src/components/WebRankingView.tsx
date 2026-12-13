import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Award, CheckCircle2, Trophy, User, WifiOff } from 'lucide-react-native';
import { Text } from './Typography';
import {
  BadgeOut,
  LeaderboardEntryOut,
  LeaderboardPeriod,
  LeaderboardSortBy,
  fetchAllBadges,
  fetchGlobalLeaderboard,
  fetchMyLeaderboard,
} from '../services/aiService';
import { AuthSessionState } from '../services/authService';
import { VisitedSiteRecord } from '../types/heritage';
import { formatDistance, formatWalkingDuration } from '../utils/geoUtils';
import { COLORS, SPACING } from '../theme';

export interface WebRankingViewProps {
  authState: AuthSessionState;
  visitedRecords: VisitedSiteRecord[];
  onOpenAuth: () => void;
}

const FALLBACK_BADGES: BadgeOut[] = [
  {
    code: 'first_step',
    title_vi: 'Bước Chân Đầu Tiên',
    title_en: 'First Step',
    description_vi: 'Check-in di tích lịch sử đầu tiên.',
    icon_name: 'Footprints',
    rule_config: { sites_count: 1 },
    unlocked: false,
    progress_percent: 0,
  },
  {
    code: 'explorer_3',
    title_vi: 'Nhà Thám Hiểm',
    title_en: 'Heritage Explorer',
    description_vi: 'Ghé thăm 3 di tích khác nhau.',
    icon_name: 'Compass',
    rule_config: { sites_count: 3 },
    unlocked: false,
    progress_percent: 0,
  },
  {
    code: 'walker_5km',
    title_vi: 'Người Đi Bộ Bền Bỉ',
    title_en: '5km Walker',
    description_vi: 'Tích lũy 5 km đi bộ khám phá.',
    icon_name: 'Navigation',
    rule_config: { walking_meters: 5000 },
    unlocked: false,
    progress_percent: 0,
  },
  {
    code: 'scholar_6',
    title_vi: 'Học Giả Di Sản',
    title_en: 'Heritage Scholar',
    description_vi: 'Chinh phục 6 điểm di tích văn hóa.',
    icon_name: 'BookOpen',
    rule_config: { sites_count: 6 },
    unlocked: false,
    progress_percent: 0,
  },
  {
    code: 'marathon_20km',
    title_vi: 'Chinh Phục 20km',
    title_en: '20km Conqueror',
    description_vi: 'Hoàn thành 20 km hành trình đi bộ.',
    icon_name: 'Trophy',
    rule_config: { walking_meters: 20000 },
    unlocked: false,
    progress_percent: 0,
  },
  {
    code: 'ambassador_10',
    title_vi: 'Đại Sứ Di Sản',
    title_en: 'Heritage Ambassador',
    description_vi: 'Check-in từ 10 di tích trở lên.',
    icon_name: 'Award',
    rule_config: { sites_count: 10 },
    unlocked: false,
    progress_percent: 0,
  },
];

function webData(dataSet: Record<string, string>): Record<string, unknown> {
  if (Platform.OS !== 'web') return {};
  return { dataSet };
}

function getInitials(name: string): string {
  return (
    (name || 'DG')
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'DG'
  );
}

export const WebRankingView: React.FC<WebRankingViewProps> = ({
  authState,
  visitedRecords,
  onOpenAuth,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 1020;
  const isCompact = width < 720;

  const [activeTab, setActiveTab] = useState<'community' | 'badges'>('community');
  const [sortBy, setSortBy] = useState<LeaderboardSortBy>('sites_count');
  const [period, setPeriod] = useState<LeaderboardPeriod>('all');
  const [entries, setEntries] = useState<LeaderboardEntryOut[]>([]);
  const [totalUsers, setTotalUsers] = useState<number>(0);
  const [badges, setBadges] = useState<BadgeOut[]>(FALLBACK_BADGES);
  const [myRank, setMyRank] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    const [globalRes, badgesRes, myRes] = await Promise.all([
      fetchGlobalLeaderboard(sortBy, 20, period),
      fetchAllBadges(),
      authState.isAuthenticated ? fetchMyLeaderboard() : Promise.resolve(null),
    ]);
    setIsLoading(false);

    if (globalRes.ok) {
      setEntries(globalRes.data.entries);
      setTotalUsers(globalRes.data.total_users);
    } else {
      setErrorMsg(globalRes.error);
    }

    if (myRes && myRes.ok) {
      setMyRank(myRes.data.rank ?? null);
      const merged = [...myRes.data.unlocked_badges, ...myRes.data.upcoming_badges];
      if (merged.length > 0) setBadges(merged);
    } else {
      setMyRank(null);
      if (badgesRes.ok && badgesRes.data.length > 0) {
        setBadges(badgesRes.data);
      }
    }
  }, [sortBy, period, authState.isAuthenticated]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const unlockedBadgesCount = useMemo(
    () => badges.filter((b) => b.unlocked).length,
    [badges]
  );

  const myEntry = useMemo(() => {
    const uid = authState.profile?.id;
    if (!uid) return null;
    return entries.find((e) => e.user_id === uid) || null;
  }, [entries, authState.profile?.id]);

  const effectiveMyRank = myEntry?.rank ?? myRank;

  const formatMetric = (entry: LeaderboardEntryOut): string => {
    const score = entry.heritage_score ?? entry.effort_score;
    if (sortBy === 'heritage_score') return `${score} điểm`;
    if (sortBy === 'walking_distance')
      return formatDistance(entry.total_verified_walking_meters);
    if (sortBy === 'walking_time')
      return formatWalkingDuration(entry.total_verified_walking_seconds);
    return `${entry.verified_sites_count} di tích`;
  };

  const gapHint = useMemo(() => {
    if (!authState.isAuthenticated) return null;
    if (!myEntry) {
      return 'Check-in di tích đầu tiên để xuất hiện trên bảng xếp hạng.';
    }
    if (myEntry.rank === 1) return 'Bạn đang giữ vị trí dẫn đầu.';
    const above = entries.find((e) => e.rank === myEntry.rank - 1);
    if (!above) return null;
    if (sortBy === 'heritage_score') {
      const diff = Math.max(
        1,
        (above.heritage_score ?? above.effort_score) -
          (myEntry.heritage_score ?? myEntry.effort_score) +
          1
      );
      return `Cần thêm ${diff} điểm để lên Hạng #${above.rank}.`;
    }
    const diffSites = Math.max(
      1,
      above.verified_sites_count - myEntry.verified_sites_count + 1
    );
    return `Cần thêm ${diffSites} di tích để lên Hạng #${above.rank}.`;
  }, [authState.isAuthenticated, myEntry, entries, sortBy]);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.container}>
        {/* CLEAN HEADER: TITLE + 2 SEGMENT TABS */}
        <View style={[styles.headerRow, isCompact && styles.headerRowCompact]}>
          <Text style={styles.pageTitle}>Xếp hạng</Text>

          <View style={styles.tabGroup}>
            <Pressable
              onPress={() => setActiveTab('community')}
              style={[
                styles.tabBtn,
                activeTab === 'community' && styles.tabBtnActive,
              ]}
            >
              <Trophy
                size={14}
                color={
                  activeTab === 'community' ? COLORS.onAccent : COLORS.inkSecondary
                }
                strokeWidth={2}
              />
              <Text
                style={[
                  styles.tabBtnText,
                  activeTab === 'community' && styles.tabBtnTextActive,
                ]}
              >
                Cộng đồng{totalUsers > 0 ? ` (${totalUsers})` : ''}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setActiveTab('badges')}
              style={[
                styles.tabBtn,
                styles.tabBtnRight,
                activeTab === 'badges' && styles.tabBtnActive,
              ]}
            >
              <Award
                size={14}
                color={
                  activeTab === 'badges' ? COLORS.onAccent : COLORS.inkSecondary
                }
                strokeWidth={2}
              />
              <Text
                style={[
                  styles.tabBtnText,
                  activeTab === 'badges' && styles.tabBtnTextActive,
                ]}
              >
                Huy hiệu ({unlockedBadgesCount}/{badges.length})
              </Text>
            </Pressable>
          </View>
        </View>

        {/* TAB 1: COMMUNITY LEADERBOARD */}
        {activeTab === 'community' && (
          <>
            {/* UNIFIED SINGLE FILTER BAR */}
            <View style={[styles.filterBar, isCompact && styles.filterBarCompact]}>
              <View style={styles.filterGroup}>
                {(
                  [
                    { id: 'sites_count', label: 'Đi nhiều nơi nhất' },
                    { id: 'heritage_score', label: 'Điểm Di sản' },
                    { id: 'walking_distance', label: 'Quãng đường' },
                    { id: 'walking_time', label: 'Thời gian' },
                  ] as const
                ).map((opt) => {
                  const active = sortBy === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => setSortBy(opt.id)}
                      style={[
                        styles.filterBtn,
                        active && styles.filterBtnActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterBtnText,
                          active && styles.filterBtnTextActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.periodGroup}>
                {(
                  [
                    { id: 'all', label: 'Mọi thời đại' },
                    { id: 'month', label: 'Tháng này' },
                    { id: 'week', label: 'Tuần này' },
                  ] as const
                ).map((p) => {
                  const active = period === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      onPress={() => setPeriod(p.id)}
                      style={[
                        styles.periodBtn,
                        active && styles.periodBtnActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.periodBtnText,
                          active && styles.periodBtnTextActive,
                        ]}
                      >
                        {p.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* 2-COLUMN DESKTOP BODY: LEADERBOARD (LEFT) + MY RANK (RIGHT) */}
            <View style={[styles.bodyGrid, !isDesktop && styles.bodyGridStack]}>
              {/* LEFT: PODIUM + CLEAN TABLE */}
              <View style={styles.mainCol}>
                {isLoading && entries.length === 0 ? (
                  <View style={styles.stateBox}>
                    <ActivityIndicator size="small" color={COLORS.accent} />
                    <Text style={styles.stateText}>Đang tải bảng xếp hạng...</Text>
                  </View>
                ) : errorMsg ? (
                  <View style={styles.stateBox}>
                    <WifiOff size={22} color={COLORS.inkMuted} />
                    <Text style={styles.stateTitle}>Không thể tải bảng xếp hạng</Text>
                    <Text style={styles.stateText}>
                      Kiểm tra kết nối mạng và thử lại.
                    </Text>
                  </View>
                ) : entries.length === 0 ? (
                  <View style={styles.stateBox}>
                    <Trophy size={24} color={COLORS.inkMuted} />
                    <Text style={styles.stateTitle}>Chưa có thành viên xếp hạng</Text>
                    <Text style={styles.stateText}>
                      Check-in di tích để trở thành người đầu tiên trên bảng xếp hạng.
                    </Text>
                  </View>
                ) : (
                  <>
                    {/* TOP 3 PODIUM (COMPACT ARCHITECTURAL CARDS) */}
                    <View
                      style={[styles.podiumRow, isCompact && styles.podiumRowCompact]}
                    >
                      {entries.slice(0, 3).map((entry) => {
                        const isFirst = entry.rank === 1;
                        return (
                          <View
                            key={`pod-${entry.user_id}`}
                            style={[
                              styles.podiumCard,
                              isFirst && styles.podiumCardFirst,
                            ]}
                          >
                            <View style={styles.podiumTop}>
                              <Text
                                style={[
                                  styles.podiumRank,
                                  isFirst && styles.podiumRankFirst,
                                ]}
                              >
                                #{entry.rank}
                              </Text>
                              <Text style={styles.podiumTier} numberOfLines={1}>
                                {entry.tier_title || 'Nhà Thám Hiểm'}
                              </Text>
                            </View>

                            <View style={styles.podiumIdentity}>
                              <View
                                style={[
                                  styles.avatarBox,
                                  isFirst && styles.avatarBoxFirst,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.avatarText,
                                    isFirst && styles.avatarTextFirst,
                                  ]}
                                >
                                  {getInitials(entry.display_name)}
                                </Text>
                              </View>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.podiumName} numberOfLines={1}>
                                  {entry.display_name}
                                </Text>
                                <Text style={styles.podiumMetric}>
                                  {formatMetric(entry)}
                                </Text>
                              </View>
                            </View>
                          </View>
                        );
                      })}
                    </View>

                    {/* CLEAN RANKING TABLE */}
                    <View style={styles.tableBox}>
                      <View style={styles.tableHeader}>
                        <Text style={[styles.thText, styles.colRank]}>#</Text>
                        <Text style={[styles.thText, styles.colUser]}>Thành viên</Text>
                        <Text style={[styles.thText, styles.colNum]}>Di tích</Text>
                        {!isCompact && (
                          <Text style={[styles.thText, styles.colNum]}>
                            Quãng đường
                          </Text>
                        )}
                        <Text style={[styles.thText, styles.colNum]}>Huy hiệu</Text>
                        <Text style={[styles.thText, styles.colScore]}>Điểm</Text>
                      </View>

                      {entries.map((entry) => {
                        const isMe = authState.profile?.id === entry.user_id;
                        const score = entry.heritage_score ?? entry.effort_score;
                        return (
                          <View
                            key={entry.user_id}
                            style={[
                              styles.tableRow,
                              isMe && styles.tableRowMe,
                            ]}
                          >
                            <Text
                              style={[
                                styles.tdRank,
                                styles.colRank,
                                entry.rank === 1 && styles.tdRankFirst,
                              ]}
                            >
                              {entry.rank}
                            </Text>

                            <View style={[styles.colUser, styles.userCell]}>
                              <Text style={styles.tdName} numberOfLines={1}>
                                {entry.display_name}
                                {isMe ? ' (Bạn)' : ''}
                              </Text>
                              <Text style={styles.tdTier} numberOfLines={1}>
                                {entry.tier_title || 'Người Khởi Hành'}
                              </Text>
                            </View>

                            <Text style={[styles.tdNum, styles.colNum]}>
                              {entry.verified_sites_count}
                            </Text>

                            {!isCompact && (
                              <Text style={[styles.tdNum, styles.colNum]}>
                                {formatDistance(entry.total_verified_walking_meters)}
                              </Text>
                            )}

                            <Text style={[styles.tdNum, styles.colNum]}>
                              {entry.badges_count}
                            </Text>

                            <Text style={[styles.tdScore, styles.colScore]}>
                              {score}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  </>
                )}
              </View>

              {/* RIGHT SIDEBAR: MY RANK SUMMARY */}
              <View style={[styles.sideCol, !isDesktop && styles.sideColFull]}>
                <View style={styles.myCard}>
                  <Text style={styles.myCardLabel}>THỨ HẠNG CỦA BẠN</Text>

                  {authState.isAuthenticated && authState.profile ? (
                    <>
                      <View style={styles.myRankRow}>
                        <Text style={styles.myRankBig}>
                          {effectiveMyRank ? `#${effectiveMyRank}` : '—'}
                        </Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.myName} numberOfLines={1}>
                            {authState.profile.display_name}
                          </Text>
                          <Text style={styles.myTier}>
                            {myEntry?.tier_title || 'Người Khởi Hành'}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.myKpiGrid}>
                        <View style={styles.myKpiCell}>
                          <Text style={styles.myKpiVal}>
                            {myEntry?.verified_sites_count ?? visitedRecords.length}
                          </Text>
                          <Text style={styles.myKpiLbl}>Di tích</Text>
                        </View>
                        <View style={[styles.myKpiCell, styles.myKpiBorder]}>
                          <Text style={styles.myKpiVal}>
                            {myEntry?.badges_count ?? unlockedBadgesCount}
                          </Text>
                          <Text style={styles.myKpiLbl}>Huy hiệu</Text>
                        </View>
                        <View style={[styles.myKpiCell, styles.myKpiBorder]}>
                          <Text style={styles.myKpiVal}>
                            {myEntry
                              ? myEntry.heritage_score ?? myEntry.effort_score
                              : 0}
                          </Text>
                          <Text style={styles.myKpiLbl}>Điểm</Text>
                        </View>
                      </View>

                      {gapHint && <Text style={styles.myHint}>{gapHint}</Text>}
                    </>
                  ) : (
                    <>
                      <View style={styles.guestRow}>
                        <User size={18} color={COLORS.accentDeep} strokeWidth={2} />
                        <Text style={styles.myName}>Chế độ Khách</Text>
                      </View>
                      <Text style={styles.myHint}>
                        Đăng nhập để lưu thành tích check-in và ghi danh lên bảng xếp hạng.
                      </Text>
                      <Pressable
                        onPress={onOpenAuth}
                        style={styles.myLoginBtn}
                        {...webData({ digoBtn: 'primary' })}
                      >
                        <Text style={styles.myLoginBtnText}>Đăng nhập</Text>
                      </Pressable>
                    </>
                  )}
                </View>
              </View>
            </View>
          </>
        )}

        {/* TAB 2: ACHIEVEMENT BADGES (CLEAN 3x2 GRID) */}
        {activeTab === 'badges' && (
          <View style={styles.badgesGrid}>
            {badges.map((badge) => (
              <View
                key={badge.code}
                style={[
                  styles.badgeGridItem,
                  {
                    width: isDesktop ? '33.3333%' : isCompact ? '100%' : '50%',
                  },
                ]}
              >
                <View
                  style={[
                    styles.badgeCard,
                    badge.unlocked && styles.badgeCardUnlocked,
                  ]}
                >
                  <View style={styles.badgeTopRow}>
                    <View
                      style={[
                        styles.badgeIconBox,
                        badge.unlocked && styles.badgeIconBoxUnlocked,
                      ]}
                    >
                      {badge.unlocked ? (
                        <CheckCircle2
                          size={18}
                          color={COLORS.onAccent}
                          strokeWidth={2.2}
                        />
                      ) : (
                        <Award
                          size={18}
                          color={COLORS.accentDeep}
                          strokeWidth={2}
                        />
                      )}
                    </View>
                    <Text
                      style={[
                        styles.badgeStatus,
                        badge.unlocked && styles.badgeStatusUnlocked,
                      ]}
                    >
                      {badge.unlocked
                        ? 'ĐÃ ĐẠT'
                        : `${Math.round(badge.progress_percent)}%`}
                    </Text>
                  </View>

                  <Text style={styles.badgeTitle}>{badge.title_vi}</Text>
                  <Text style={styles.badgeDesc}>{badge.description_vi}</Text>

                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${Math.min(100, Math.max(0, Math.round(badge.progress_percent)))}%` as `${number}%`,
                        },
                      ]}
                    />
                  </View>
                </View>
              </View>
            ))}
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
  scrollContent: {
    paddingTop: 32,
    paddingBottom: 64,
  },
  container: {
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
    paddingHorizontal: SPACING.xl,
  },

  // HEADER
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    marginBottom: 24,
  },
  headerRowCompact: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  pageTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.6,
  },
  tabGroup: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 18,
    height: 40,
    backgroundColor: COLORS.surface,
  },
  tabBtnRight: {
    borderLeftWidth: 1,
    borderLeftColor: COLORS.border,
  },
  tabBtnActive: {
    backgroundColor: COLORS.accent,
  },
  tabBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  tabBtnTextActive: {
    color: COLORS.onAccent,
  },

  // FILTER BAR
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
    padding: 14,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 24,
  },
  filterBarCompact: {
    alignItems: 'flex-start',
  },
  filterGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  filterBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterBtnActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  filterBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  filterBtnTextActive: {
    color: COLORS.onAccent,
    fontWeight: '700',
  },
  periodGroup: {
    flexDirection: 'row',
    gap: 4,
  },
  periodBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  periodBtnActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  periodBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  periodBtnTextActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },

  // 2-COLUMN BODY
  bodyGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 24,
  },
  bodyGridStack: {
    flexDirection: 'column',
  },
  mainCol: {
    flex: 1,
    width: '100%',
    gap: 20,
  },
  sideCol: {
    width: 320,
  },
  sideColFull: {
    width: '100%',
  },

  // PODIUM
  podiumRow: {
    flexDirection: 'row',
    gap: 12,
  },
  podiumRowCompact: {
    flexDirection: 'column',
  },
  podiumCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 12,
  },
  podiumCardFirst: {
    borderColor: COLORS.accent,
    borderTopWidth: 3,
  },
  podiumTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  podiumRank: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.inkMuted,
  },
  podiumRankFirst: {
    color: COLORS.amberStar,
  },
  podiumTier: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  podiumIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarBox: {
    width: 40,
    height: 40,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarBoxFirst: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  avatarText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.accentDeep,
  },
  avatarTextFirst: {
    color: COLORS.onAccent,
  },
  podiumName: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  podiumMetric: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDeep,
    marginTop: 2,
  },

  // TABLE
  tableBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: COLORS.surfaceMuted,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  thText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.inkMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  tableRowMe: {
    backgroundColor: COLORS.accentSoft,
  },
  colRank: {
    width: 40,
  },
  colUser: {
    flex: 1,
    paddingRight: 12,
  },
  colNum: {
    width: 92,
    textAlign: 'right',
  },
  colScore: {
    width: 78,
    textAlign: 'right',
  },
  userCell: {
    gap: 2,
  },
  tdRank: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.inkMuted,
  },
  tdRankFirst: {
    color: COLORS.amberStar,
  },
  tdName: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  tdTier: {
    fontSize: 11.5,
    color: COLORS.inkMuted,
  },
  tdNum: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  tdScore: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.accentDeep,
  },

  // MY RANK SIDEBAR CARD
  myCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.accent,
    padding: 20,
    gap: 14,
  },
  myCardLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.inkMuted,
    letterSpacing: 1.1,
  },
  myRankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  myRankBig: {
    fontSize: 32,
    fontWeight: '800',
    color: COLORS.accent,
    letterSpacing: -1,
  },
  guestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  myName: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  myTier: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accentDeep,
    marginTop: 2,
  },
  myKpiGrid: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  myKpiCell: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  myKpiBorder: {
    borderLeftWidth: 1,
    borderLeftColor: COLORS.border,
  },
  myKpiVal: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.ink,
  },
  myKpiLbl: {
    fontSize: 11,
    color: COLORS.inkMuted,
    marginTop: 2,
  },
  myHint: {
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkSecondary,
  },
  myLoginBtn: {
    paddingVertical: 11,
    alignItems: 'center',
    backgroundColor: COLORS.accent,
  },
  myLoginBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.onAccent,
  },

  // STATES
  stateBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 40,
    alignItems: 'center',
    gap: 10,
  },
  stateTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  stateText: {
    fontSize: 13,
    color: COLORS.inkSecondary,
  },

  // BADGES TAB
  badgesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -8,
  },
  badgeGridItem: {
    paddingHorizontal: 8,
    marginBottom: 16,
  },
  badgeCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    gap: 10,
  },
  badgeCardUnlocked: {
    borderColor: COLORS.accent,
    borderTopWidth: 3,
  },
  badgeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badgeIconBox: {
    width: 38,
    height: 38,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeIconBoxUnlocked: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  badgeStatus: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.inkMuted,
    letterSpacing: 0.8,
  },
  badgeStatusUnlocked: {
    color: COLORS.accentDeep,
  },
  badgeTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  badgeDesc: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.inkSecondary,
    minHeight: 38,
  },
  progressTrack: {
    height: 3,
    width: '100%',
    backgroundColor: COLORS.surfaceMuted,
    marginTop: 4,
  },
  progressFill: {
    height: 3,
    backgroundColor: COLORS.accent,
  },
});

export default WebRankingView;
