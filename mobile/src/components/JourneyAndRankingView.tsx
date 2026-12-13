import { Text } from './Typography';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  Award,
  BookOpen,
  Check,
  ChevronRight,
  Images,
  Lock,
  LogIn,
  ShieldCheck,
  Star,
  Trophy,
  WifiOff,
  X,
} from 'lucide-react-native';
import {
  CapturedPhoto,
  HeritageSite,
  SupportedLanguage,
  VisitedSiteRecord,
} from '../types/heritage';
import { AuthSessionState } from '../services/authService';
import {
  BadgeOut,
  LeaderboardEntryOut,
  LeaderboardPeriod,
  LeaderboardSortBy,
  MyLeaderboardResponse,
  OFFLINE_FALLBACK_BADGES,
  fetchAllBadges,
  fetchGlobalLeaderboard,
  fetchMyLeaderboard,
} from '../services/aiService';
import {
  formatDistance,
  getNearbySitesWithMetrics,
} from '../utils/geoUtils';
import { COLORS, RADII, SHADOWS } from '../theme';

export type JourneyViewMode = 'journey' | 'ranking';

export interface JourneyAndRankingViewProps {
  /** 'journey' = Nhật ký & Album cá nhân; 'ranking' = Xếp hạng Cộng đồng, Huy hiệu & Thành tích */
  viewMode: JourneyViewMode;
  records: VisitedSiteRecord[];
  allSites: HeritageSite[];
  userLocation?: [number, number];
  selectedLanguage?: SupportedLanguage;
  authState?: AuthSessionState;
  isSyncing?: boolean;
  onSelectSiteById: (siteId: string) => void;
  onOpenReviewsForSite?: (siteId: string) => void;
  onOpenCaptureForSite: (siteId: string) => void;
  onOpenAuthModal?: () => void;
}

interface AlbumPhotoItem {
  photo: CapturedPhoto;
  siteName: string;
}

const DEFAULT_HCMC_CENTER: [number, number] = [10.7775, 106.699];

interface JourneyCopy {
  visitedLabel: string;
  avgRatingLabel: string;
  photosLabel: string;
  logTab: string;
  albumTab: string;
  emptyLogTitle: string;
  emptyLogSub: string;
  emptyAlbumTitle: string;
  emptyAlbumSub: string;
  nextNearbyHeading: string;
  verifiedShort: string;
  communityTab: string;
  badgesTab: string;
  sortWalk: string;
  sortDistance: string;
  sortSites: string;
  sortScore: string;
  periodAll: string;
  periodMonth: string;
  periodWeek: string;
  scoreUnit: (n: number) => string;
  signInPrompt: string;
  emptyRanking: string;
  youBadge: string;
  unlockedLabel: string;
  lockedLabel: string;
  sitesUnit: (n: number) => string;
  badgesUnit: (n: number) => string;
  formatMinutes: (secs: number) => string;
  dateLocale: string;
}

const JOURNEY_COPY: Record<SupportedLanguage, JourneyCopy> = {
  vi: {
    visitedLabel: 'Đã check-in',
    avgRatingLabel: 'Đánh giá TB',
    photosLabel: 'Ảnh kỷ niệm',
    logTab: 'Nhật ký',
    albumTab: 'Album ảnh',
    emptyLogTitle: 'Chưa có dấu chân nào',
    emptyLogSub: 'Check-in tại di sản gần bạn để lưu lại nhật ký hành trình.',
    emptyAlbumTitle: 'Chưa có ảnh kỷ niệm',
    emptyAlbumSub: 'Chụp ảnh khi check-in để tạo album du lịch của riêng bạn.',
    nextNearbyHeading: 'Gợi ý gần bạn',
    verifiedShort: 'Xác thực GPS',
    communityTab: 'Bảng xếp hạng',
    badgesTab: 'Huy hiệu',
    sortWalk: 'Thời gian',
    sortDistance: 'Quãng đường',
    sortSites: 'Di sản',
    sortScore: 'Điểm',
    periodAll: 'Mọi lúc',
    periodMonth: 'Tháng này',
    periodWeek: 'Tuần này',
    scoreUnit: (n) => `${n} đ`,
    signInPrompt: 'Đăng nhập để lưu thứ hạng và đồng bộ huy hiệu',
    emptyRanking: 'Chưa có dữ liệu xếp hạng cộng đồng.',
    youBadge: 'Bạn',
    unlockedLabel: 'Đã đạt',
    lockedLabel: 'Chưa mở',
    sitesUnit: (n) => `${n} di sản`,
    badgesUnit: (n) => `${n} huy hiệu`,
    formatMinutes: (secs) => `${Math.max(1, Math.round(secs / 60))} phút`,
    dateLocale: 'vi-VN',
  },
  en: {
    visitedLabel: 'Checked in',
    avgRatingLabel: 'Avg rating',
    photosLabel: 'Photos',
    logTab: 'Journal',
    albumTab: 'Photos',
    emptyLogTitle: 'No check-ins yet',
    emptyLogSub: 'Check in at any nearby landmark to build your travel passport.',
    emptyAlbumTitle: 'No travel photos yet',
    emptyAlbumSub: 'Capture a photo on check-in to collect your Vietnam memories.',
    nextNearbyHeading: 'Suggested nearby',
    verifiedShort: 'GPS verified',
    communityTab: 'Leaderboard',
    badgesTab: 'Badges',
    sortWalk: 'Time',
    sortDistance: 'Distance',
    sortSites: 'Sites',
    sortScore: 'Score',
    periodAll: 'All time',
    periodMonth: 'This month',
    periodWeek: 'This week',
    scoreUnit: (n) => `${n} pts`,
    signInPrompt: 'Sign in to join the leaderboard and save badges',
    emptyRanking: 'Community leaderboard is unavailable offline.',
    youBadge: 'You',
    unlockedLabel: 'Unlocked',
    lockedLabel: 'Locked',
    sitesUnit: (n) => `${n} sites`,
    badgesUnit: (n) => `${n} badges`,
    formatMinutes: (secs) => `${Math.max(1, Math.round(secs / 60))} min`,
    dateLocale: 'en-US',
  },
  fr: {
    visitedLabel: 'Visités',
    avgRatingLabel: 'Note moy.',
    photosLabel: 'Photos',
    logTab: 'Carnet',
    albumTab: 'Photos',
    emptyLogTitle: 'Aucun check-in',
    emptyLogSub: 'Enregistrez votre visite pour créer votre passeport culturel.',
    emptyAlbumTitle: 'Aucune photo',
    emptyAlbumSub: 'Prenez une photo lors d’un check-in pour remplir l’album.',
    nextNearbyHeading: 'À proximité',
    verifiedShort: 'GPS vérifié',
    communityTab: 'Classement',
    badgesTab: 'Badges',
    sortWalk: 'Temps',
    sortDistance: 'Distance',
    sortSites: 'Sites',
    sortScore: 'Score',
    periodAll: 'Tout',
    periodMonth: 'Ce mois',
    periodWeek: 'Semaine',
    scoreUnit: (n) => `${n} pts`,
    signInPrompt: 'Connectez-vous pour rejoindre le classement',
    emptyRanking: 'Classement indisponible hors ligne.',
    youBadge: 'Vous',
    unlockedLabel: 'Obtenu',
    lockedLabel: 'Verrouillé',
    sitesUnit: (n) => `${n} sites`,
    badgesUnit: (n) => `${n} badges`,
    formatMinutes: (secs) => `${Math.max(1, Math.round(secs / 60))} min`,
    dateLocale: 'fr-FR',
  },
  zh: {
    visitedLabel: '已打卡',
    avgRatingLabel: '平均评分',
    photosLabel: '纪念照',
    logTab: '游记',
    albumTab: '相册',
    emptyLogTitle: '暂无打卡记录',
    emptyLogSub: '在附近景点打卡，自动记录您的越南文化足迹。',
    emptyAlbumTitle: '暂无旅行照片',
    emptyAlbumSub: '打卡时拍照即可汇集您的专属旅行相册。',
    nextNearbyHeading: '附近推荐',
    verifiedShort: 'GPS 认证',
    communityTab: '排行榜',
    badgesTab: '徽章',
    sortWalk: '时长',
    sortDistance: '里程',
    sortSites: '景点',
    sortScore: '积分',
    periodAll: '全部',
    periodMonth: '本月',
    periodWeek: '本周',
    scoreUnit: (n) => `${n} 分`,
    signInPrompt: '登录以同步排行榜名次与徽章',
    emptyRanking: '离线状态下暂无法加载社区排行榜。',
    youBadge: '我',
    unlockedLabel: '已解锁',
    lockedLabel: '未解锁',
    sitesUnit: (n) => `${n} 处`,
    badgesUnit: (n) => `${n} 枚徽章`,
    formatMinutes: (secs) => `${Math.max(1, Math.round(secs / 60))} 分钟`,
    dateLocale: 'zh-CN',
  },
  ja: {
    visitedLabel: '訪問済み',
    avgRatingLabel: '平均評価',
    photosLabel: '写真',
    logTab: '記録',
    albumTab: 'アルバム',
    emptyLogTitle: 'チェックイン履歴なし',
    emptyLogSub: '近くの歴史スポットでチェックインして旅の記録を残しましょう。',
    emptyAlbumTitle: '写真はまだありません',
    emptyAlbumSub: 'チェックイン時に撮影するとアルバムに保存されます。',
    nextNearbyHeading: '近くのおすすめ',
    verifiedShort: 'GPS認証済み',
    communityTab: 'ランキング',
    badgesTab: 'バッジ',
    sortWalk: '時間',
    sortDistance: '距離',
    sortSites: 'スポット',
    sortScore: 'スコア',
    periodAll: '全期間',
    periodMonth: '今月',
    periodWeek: '今週',
    scoreUnit: (n) => `${n} pt`,
    signInPrompt: 'ログインしてランキングとバッジを保存',
    emptyRanking: 'オフラインのためランキングを取得できません。',
    youBadge: 'あなた',
    unlockedLabel: '獲得済み',
    lockedLabel: '未獲得',
    sitesUnit: (n) => `${n}か所`,
    badgesUnit: (n) => `バッジ${n}個`,
    formatMinutes: (secs) => `${Math.max(1, Math.round(secs / 60))}分`,
    dateLocale: 'ja-JP',
  },
};

export const JourneyAndRankingView: React.FC<JourneyAndRankingViewProps> = ({
  viewMode,
  records,
  allSites,
  userLocation = DEFAULT_HCMC_CENTER,
  selectedLanguage = 'vi',
  authState,
  onSelectSiteById,
  onOpenAuthModal,
}) => {
  const copy = JOURNEY_COPY[selectedLanguage] || JOURNEY_COPY.vi;
  const { width: windowWidth } = useWindowDimensions();

  const [journeyTab, setJourneyTab] = useState<'log' | 'album'>('log');
  const [rankingTab, setRankingTab] = useState<'community' | 'badges'>(
    'community'
  );
  const [previewPhoto, setPreviewPhoto] = useState<AlbumPhotoItem | null>(null);

  const [globalSortBy, setGlobalSortBy] =
    useState<LeaderboardSortBy>('sites_count');
  const [globalPeriod, setGlobalPeriod] = useState<LeaderboardPeriod>('all');
  const [globalEntries, setGlobalEntries] = useState<LeaderboardEntryOut[]>([]);
  const [badgesList, setBadgesList] = useState<BadgeOut[]>(
    OFFLINE_FALLBACK_BADGES
  );
  const [myBoard, setMyBoard] = useState<MyLeaderboardResponse | null>(null);
  const [isLoadingCommunity, setIsLoadingCommunity] = useState<boolean>(false);
  const [communityError, setCommunityError] = useState<string | null>(null);

  const siteMap = useMemo(() => {
    const m = new Map<string, HeritageSite>();
    allSites.forEach((s) => m.set(s.id, s));
    return m;
  }, [allSites]);

  const getLocalizedName = useCallback(
    (siteId: string, fallback: string) => {
      const found = siteMap.get(siteId);
      if (!found) return fallback;
      return (
        found.translations?.[selectedLanguage]?.name ||
        found.translations?.vi?.name ||
        fallback
      );
    },
    [siteMap, selectedLanguage]
  );

  const loadCommunityData = useCallback(
    async (silent = false) => {
      if (!silent) setIsLoadingCommunity(true);
      setCommunityError(null);
      const [globalRes, allBadgesRes, myRes] = await Promise.all([
        fetchGlobalLeaderboard(globalSortBy, 20, globalPeriod),
        fetchAllBadges(),
        authState?.isAuthenticated
          ? fetchMyLeaderboard()
          : Promise.resolve(null),
      ]);

      setIsLoadingCommunity(false);

      if (globalRes.ok) {
        setGlobalEntries(globalRes.data.entries);
      } else {
        setCommunityError(globalRes.error);
      }

      if (myRes && myRes.ok) {
        setMyBoard(myRes.data);
        const merged = [
          ...myRes.data.unlocked_badges,
          ...myRes.data.upcoming_badges,
        ];
        if (merged.length > 0) setBadgesList(merged);
      } else {
        setMyBoard(null);
        if (allBadgesRes.ok && allBadgesRes.data.length > 0) {
          setBadgesList(allBadgesRes.data);
        } else {
          setBadgesList(OFFLINE_FALLBACK_BADGES);
        }
      }
    },
    [authState?.isAuthenticated, globalSortBy, globalPeriod]
  );

  useEffect(() => {
    if (viewMode !== 'ranking') return;
    void loadCommunityData(false);

    const interval = setInterval(() => {
      void loadCommunityData(true);
    }, 60 * 1000);

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void loadCommunityData(true);
    });

    return () => {
      clearInterval(interval);
      appSub.remove();
    };
  }, [viewMode, records.length, loadCommunityData]);

  useEffect(() => {
    if (!previewPhoto || Platform.OS !== 'web') return;
    const win = globalThis as unknown as {
      addEventListener?: (ev: string, fn: (e: { key?: string }) => void) => void;
      removeEventListener?: (ev: string, fn: (e: { key?: string }) => void) => void;
    };
    if (!win.addEventListener || !win.removeEventListener) return;
    const onKeyDown = (e: { key?: string }) => {
      if (e.key === 'Escape') setPreviewPhoto(null);
    };
    win.addEventListener('keydown', onKeyDown);
    return () => win.removeEventListener?.('keydown', onKeyDown);
  }, [previewPhoto]);

  const chronologicalRecords = useMemo(
    () =>
      [...records].sort(
        (a, b) =>
          new Date(b.visitedAt).getTime() - new Date(a.visitedAt).getTime()
      ),
    [records]
  );

  const albumPhotos = useMemo<AlbumPhotoItem[]>(() => {
    const items: AlbumPhotoItem[] = [];
    records.forEach((rec) => {
      rec.photos.forEach((photo) => {
        if (!photo.dataUrl || photo.dataUrl === rec.coverImage) return;
        items.push({
          photo,
          siteName: getLocalizedName(rec.siteId, rec.siteName),
        });
      });
    });
    return items.sort(
      (a, b) =>
        new Date(b.photo.takenAt).getTime() -
        new Date(a.photo.takenAt).getTime()
    );
  }, [records, getLocalizedName]);

  const nearestUnvisitedSites = useMemo(() => {
    const visitedIds = new Set(records.map((r) => r.siteId));
    return getNearbySitesWithMetrics(allSites, userLocation[0], userLocation[1])
      .filter((item) => !visitedIds.has(item.site.id))
      .slice(0, 4);
  }, [allSites, records, userLocation]);

  const averageUserRating = useMemo(() => {
    if (records.length === 0) return null;
    const sum = records.reduce(
      (acc, r) => acc + (Number.isFinite(r.userRating) ? r.userRating : 5),
      0
    );
    return sum / records.length;
  }, [records]);

  const completionPct =
    allSites.length > 0
      ? Math.min(100, Math.round((records.length / allSites.length) * 100))
      : 0;

  const unlockedSet = useMemo(() => {
    const s = new Set<string>();
    myBoard?.unlocked_badges?.forEach((b) => s.add(b.code));
    if (!myBoard && records.length > 0) {
      if (records.length >= 1) s.add('first_step');
      if (records.length >= 3) s.add('heritage_explorer');
    }
    return s;
  }, [myBoard, records.length]);

  const containerWidth = Math.min(windowWidth, 560);
  const albumTileSize = Math.max(96, Math.floor((containerWidth - 40 - 16) / 3));

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* MODE 1: JOURNEY & PHOTO PASSPORT */}
        {viewMode === 'journey' && (
          <>
            {/* Clean Flat KPI Strip */}
            <View style={styles.kpiStrip}>
              <View style={styles.kpiCol}>
                <Text style={styles.kpiVal}>
                  {records.length}
                  <Text style={styles.kpiSub}>/{allSites.length}</Text>
                </Text>
                <Text style={styles.kpiLbl}>{copy.visitedLabel}</Text>
              </View>
              <View style={styles.kpiDivider} />
              <View style={styles.kpiCol}>
                <View style={styles.kpiStarLine}>
                  <Text style={styles.kpiVal}>
                    {averageUserRating !== null
                      ? averageUserRating.toFixed(1)
                      : '—'}
                  </Text>
                  {averageUserRating !== null && (
                    <Star
                      size={13}
                      color={COLORS.amberStar}
                      fill={COLORS.amberStar}
                    />
                  )}
                </View>
                <Text style={styles.kpiLbl}>{copy.avgRatingLabel}</Text>
              </View>
              <View style={styles.kpiDivider} />
              <View style={styles.kpiCol}>
                <Text style={styles.kpiVal}>{albumPhotos.length}</Text>
                <Text style={styles.kpiLbl}>{copy.photosLabel}</Text>
              </View>
            </View>

            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${Math.max(completionPct > 0 ? 4 : 0, completionPct)}%` },
                ]}
              />
            </View>

            {/* Clean iOS Segmented Sub-Tab */}
            <View style={styles.segmentedTrack}>
              <Pressable
                onPress={() => setJourneyTab('log')}
                style={[
                  styles.segmentedPill,
                  journeyTab === 'log' && styles.segmentedPillActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentedText,
                    journeyTab === 'log' && styles.segmentedTextActive,
                  ]}
                >
                  {copy.logTab} ({chronologicalRecords.length})
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setJourneyTab('album')}
                style={[
                  styles.segmentedPill,
                  journeyTab === 'album' && styles.segmentedPillActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentedText,
                    journeyTab === 'album' && styles.segmentedTextActive,
                  ]}
                >
                  {copy.albumTab} ({albumPhotos.length})
                </Text>
              </Pressable>
            </View>

            {/* Sub-Tab A: Journal Log */}
            {journeyTab === 'log' && (
              <View style={styles.sectionBlock}>
                {chronologicalRecords.length === 0 ? (
                  <View style={styles.emptyBlock}>
                    <BookOpen size={24} color={COLORS.inkMuted} strokeWidth={1.7} />
                    <Text style={styles.emptyTitle}>{copy.emptyLogTitle}</Text>
                    <Text style={styles.emptySub}>{copy.emptyLogSub}</Text>
                  </View>
                ) : (
                  <View style={styles.flatList}>
                    {chronologicalRecords.map((record, idx) => {
                      const title = getLocalizedName(
                        record.siteId,
                        record.siteName
                      );
                      const realPhotos = record.photos.filter(
                        (p) => p.dataUrl && p.dataUrl !== record.coverImage
                      );
                      return (
                        <View key={record.id}>
                          <TouchableOpacity
                            activeOpacity={0.74}
                            onPress={() => onSelectSiteById(record.siteId)}
                            style={styles.logRow}
                          >
                            <Image
                              source={{ uri: record.coverImage }}
                              style={styles.logThumb}
                              resizeMode="cover"
                            />
                            <View style={styles.logMain}>
                              <Text style={styles.logTitle} numberOfLines={1}>
                                {title}
                              </Text>
                              <View style={styles.logMetaRow}>
                                <Star
                                  size={11}
                                  color={COLORS.amberStar}
                                  fill={COLORS.amberStar}
                                />
                                <Text style={styles.logRating}>
                                  {record.userRating.toFixed(1)}
                                </Text>
                                <Text style={styles.logMuted}>
                                  ·{' '}
                                  {new Date(
                                    record.visitedAt
                                  ).toLocaleDateString(copy.dateLocale)}
                                </Text>
                                {record.verificationStatus === 'verified' && (
                                  <ShieldCheck
                                    size={11.5}
                                    color={COLORS.visited}
                                    strokeWidth={2.2}
                                  />
                                )}
                              </View>
                              {record.userNote ? (
                                <Text style={styles.logNote} numberOfLines={2}>
                                  {record.userNote}
                                </Text>
                              ) : null}
                            </View>
                            <ChevronRight
                              size={16}
                              color={COLORS.inkMuted}
                              strokeWidth={2}
                            />
                          </TouchableOpacity>

                          {realPhotos.length > 0 && (
                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              contentContainerStyle={styles.inlinePhotosRow}
                            >
                              {realPhotos.map((p) => (
                                <TouchableOpacity
                                  key={p.id}
                                  activeOpacity={0.85}
                                  onPress={() =>
                                    setPreviewPhoto({
                                      photo: p,
                                      siteName: title,
                                    })
                                  }
                                >
                                  <Image
                                    source={{ uri: p.dataUrl }}
                                    style={styles.inlinePhotoThumb}
                                    resizeMode="cover"
                                  />
                                </TouchableOpacity>
                              ))}
                            </ScrollView>
                          )}

                          {idx < chronologicalRecords.length - 1 && (
                            <View style={styles.hairlineIndented} />
                          )}
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* Compact Suggested Nearby Unvisited Sites */}
                {nearestUnvisitedSites.length > 0 && (
                  <View style={styles.nextSection}>
                    <Text style={styles.sectionHeading}>
                      {copy.nextNearbyHeading}
                    </Text>
                    {nearestUnvisitedSites.map((entry, idx) => {
                      const locName =
                        entry.site.translations?.[selectedLanguage]?.name ||
                        entry.site.translations.vi.name;
                      return (
                        <View key={entry.site.id}>
                          <TouchableOpacity
                            activeOpacity={0.75}
                            onPress={() => onSelectSiteById(entry.site.id)}
                            style={styles.nearbyRow}
                          >
                            <Image
                              source={{ uri: entry.site.coverImage }}
                              style={styles.nearbyThumb}
                              resizeMode="cover"
                            />
                            <View style={styles.nearbyMain}>
                              <Text style={styles.nearbyName} numberOfLines={1}>
                                {locName}
                              </Text>
                              <Text style={styles.nearbySub}>
                                {copy.formatMinutes(
                                  entry.estimatedWalkingSeconds
                                )}
                              </Text>
                            </View>
                            <Text style={styles.nearbyDist}>
                              {formatDistance(entry.distanceMeters)}
                            </Text>
                          </TouchableOpacity>
                          {idx < nearestUnvisitedSites.length - 1 && (
                            <View style={styles.hairlineSmall} />
                          )}
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            )}

            {/* Sub-Tab B: Clean 3-Column Photo Album */}
            {journeyTab === 'album' && (
              <View style={styles.sectionBlock}>
                {albumPhotos.length === 0 ? (
                  <View style={styles.emptyBlock}>
                    <Images size={24} color={COLORS.inkMuted} strokeWidth={1.7} />
                    <Text style={styles.emptyTitle}>
                      {copy.emptyAlbumTitle}
                    </Text>
                    <Text style={styles.emptySub}>{copy.emptyAlbumSub}</Text>
                  </View>
                ) : (
                  <View style={styles.albumGrid}>
                    {albumPhotos.map((item) => (
                      <TouchableOpacity
                        key={item.photo.id}
                        activeOpacity={0.85}
                        onPress={() => setPreviewPhoto(item)}
                        style={[
                          styles.albumTile,
                          { width: albumTileSize, height: albumTileSize },
                        ]}
                      >
                        <Image
                          source={{ uri: item.photo.dataUrl }}
                          style={styles.albumImg}
                          resizeMode="cover"
                        />
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            )}
          </>
        )}

        {/* MODE 2: COMMUNITY LEADERBOARD & BADGES */}
        {viewMode === 'ranking' && (
          <>
            <View style={styles.segmentedTrack}>
              <Pressable
                onPress={() => setRankingTab('community')}
                style={[
                  styles.segmentedPill,
                  rankingTab === 'community' && styles.segmentedPillActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentedText,
                    rankingTab === 'community' && styles.segmentedTextActive,
                  ]}
                >
                  {copy.communityTab}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setRankingTab('badges')}
                style={[
                  styles.segmentedPill,
                  rankingTab === 'badges' && styles.segmentedPillActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentedText,
                    rankingTab === 'badges' && styles.segmentedTextActive,
                  ]}
                >
                  {copy.badgesTab} ({unlockedSet.size}/{badgesList.length})
                </Text>
              </Pressable>
            </View>

            {/* Community Leaderboard */}
            {rankingTab === 'community' && (
              <View style={styles.sectionBlock}>
                {/* Compact Sort & Period Pills */}
                <View style={styles.sortRow}>
                  {(
                    [
                      { id: 'sites_count', label: copy.sortSites },
                      { id: 'heritage_score', label: copy.sortScore },
                      { id: 'walking_distance', label: copy.sortDistance },
                      { id: 'walking_time', label: copy.sortWalk },
                    ] as Array<{ id: LeaderboardSortBy; label: string }>
                  ).map((opt) => {
                    const active = globalSortBy === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        onPress={() => setGlobalSortBy(opt.id)}
                        style={[
                          styles.sortPill,
                          active && styles.sortPillActive,
                        ]}
                        activeOpacity={0.78}
                      >
                        <Text
                          style={[
                            styles.sortPillText,
                            active && styles.sortPillTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={styles.sortRow}>
                  {(
                    [
                      { id: 'all', label: copy.periodAll },
                      { id: 'month', label: copy.periodMonth },
                      { id: 'week', label: copy.periodWeek },
                    ] as Array<{ id: LeaderboardPeriod; label: string }>
                  ).map((opt) => {
                    const active = globalPeriod === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        onPress={() => setGlobalPeriod(opt.id)}
                        style={[
                          styles.sortPill,
                          active && styles.sortPillActive,
                        ]}
                        activeOpacity={0.78}
                      >
                        <Text
                          style={[
                            styles.sortPillText,
                            active && styles.sortPillTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {isLoadingCommunity ? (
                  <View style={styles.loadingWrap}>
                    <ActivityIndicator size="small" color={COLORS.accent} />
                  </View>
                ) : communityError && globalEntries.length === 0 ? (
                  <View style={styles.emptyBlock}>
                    <WifiOff size={22} color={COLORS.inkMuted} strokeWidth={1.8} />
                    <Text style={styles.emptySub}>{copy.emptyRanking}</Text>
                  </View>
                ) : (
                  <View style={styles.flatList}>
                    {globalEntries.map((entry, idx) => {
                      const isMe =
                        Boolean(authState?.profile?.id) &&
                        entry.user_id === authState?.profile?.id;
                      const primaryMetric =
                        globalSortBy === 'sites_count'
                          ? copy.sitesUnit(entry.verified_sites_count)
                          : globalSortBy === 'heritage_score'
                            ? copy.scoreUnit(
                                Math.round(
                                  entry.heritage_score ?? entry.effort_score ?? 0
                                )
                              )
                            : globalSortBy === 'walking_distance'
                              ? formatDistance(
                                  entry.total_verified_walking_meters || 0
                                )
                              : copy.formatMinutes(
                                  entry.total_verified_walking_seconds || 0
                                );
                      return (
                        <View key={`${entry.user_id}-${entry.rank}`}>
                          <View
                            style={[
                              styles.rankRow,
                              isMe && styles.rankRowHighlight,
                            ]}
                          >
                            <View
                              style={[
                                styles.rankBadge,
                                entry.rank === 1 && styles.rankBadgeGold,
                                entry.rank === 2 && styles.rankBadgeSilver,
                                entry.rank === 3 && styles.rankBadgeBronze,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.rankNum,
                                  entry.rank <= 3 && styles.rankNumTop,
                                ]}
                              >
                                {entry.rank}
                              </Text>
                            </View>

                            <View style={styles.rankInfo}>
                              <View style={styles.rankNameLine}>
                                <Text style={styles.rankName} numberOfLines={1}>
                                  {entry.display_name}
                                </Text>
                                {isMe && (
                                  <View style={styles.youTag}>
                                    <Text style={styles.youTagText}>
                                      {copy.youBadge}
                                    </Text>
                                  </View>
                                )}
                              </View>
                              <Text style={styles.rankSub} numberOfLines={1}>
                                {copy.sitesUnit(entry.verified_sites_count)} ·{' '}
                                {copy.badgesUnit(entry.badges_count)}
                              </Text>
                            </View>

                            <Text style={styles.rankMetric}>
                              {primaryMetric}
                            </Text>
                          </View>
                          {idx < globalEntries.length - 1 && (
                            <View style={styles.hairline} />
                          )}
                        </View>
                      );
                    })}
                  </View>
                )}

                {!authState?.isAuthenticated && onOpenAuthModal && (
                  <TouchableOpacity
                    onPress={onOpenAuthModal}
                    style={styles.signInBanner}
                    activeOpacity={0.78}
                  >
                    <LogIn size={15} color={COLORS.accentDeep} strokeWidth={2} />
                    <Text style={styles.signInBannerText} numberOfLines={1}>
                      {copy.signInPrompt}
                    </Text>
                    <ChevronRight size={15} color={COLORS.inkMuted} />
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* Badges Grid */}
            {rankingTab === 'badges' && (
              <View style={styles.badgeGrid}>
                {badgesList.map((badge) => {
                  const unlocked = unlockedSet.has(badge.code);
                  return (
                    <View
                      key={badge.code}
                      style={[
                        styles.badgeCard,
                        unlocked && styles.badgeCardUnlocked,
                      ]}
                    >
                      <View
                        style={[
                          styles.badgeIconCircle,
                          unlocked && styles.badgeIconCircleUnlocked,
                        ]}
                      >
                        {unlocked ? (
                          <Award
                            size={18}
                            color={COLORS.accentDeep}
                            strokeWidth={2}
                          />
                        ) : (
                          <Lock
                            size={15}
                            color={COLORS.inkMuted}
                            strokeWidth={1.9}
                          />
                        )}
                      </View>
                      <Text style={styles.badgeName} numberOfLines={2}>
                        {selectedLanguage === 'vi'
                          ? badge.title_vi
                          : badge.title_en || badge.title_vi}
                      </Text>
                      {selectedLanguage === 'vi' && (
                        <Text style={styles.badgeDesc} numberOfLines={2}>
                          {badge.description_vi}
                        </Text>
                      )}
                      <View style={styles.badgeStatusRow}>
                        {unlocked ? (
                          <>
                            <Check
                              size={11}
                              color={COLORS.accentDeep}
                              strokeWidth={2.5}
                            />
                            <Text style={styles.badgeStatusUnlocked}>
                              {copy.unlockedLabel}
                            </Text>
                          </>
                        ) : (
                          <Text style={styles.badgeStatusLocked}>
                            {copy.lockedLabel}
                          </Text>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* Fullscreen Photo Preview */}
      {previewPhoto && (
        <View style={styles.lightbox}>
          <View style={styles.lightboxTop}>
            <Text style={styles.lightboxTitle} numberOfLines={1}>
              {previewPhoto.siteName}
            </Text>
            <TouchableOpacity
              onPress={() => setPreviewPhoto(null)}
              style={styles.lightboxClose}
              activeOpacity={0.78}
            >
              <X size={18} color={COLORS.white} />
            </TouchableOpacity>
          </View>
          <Image
            source={{ uri: previewPhoto.photo.dataUrl }}
            style={styles.lightboxImg}
            resizeMode="contain"
          />
          {previewPhoto.photo.caption ? (
            <Text style={styles.lightboxCaption}>
              {previewPhoto.photo.caption}
            </Text>
          ) : null}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.surface,
    position: 'relative',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 28,
    gap: 16,
  },
  kpiStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderRadius: 16,
    paddingVertical: 14,
  },
  kpiCol: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  kpiDivider: {
    width: 1,
    height: 28,
    backgroundColor: COLORS.hairline,
  },
  kpiStarLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  kpiVal: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  kpiSub: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  kpiLbl: {
    fontSize: 11.5,
    color: COLORS.inkMuted,
    fontWeight: '500',
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.surfaceMuted,
    overflow: 'hidden',
    marginTop: -6,
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: COLORS.accent,
  },
  segmentedTrack: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 12,
    padding: 3,
    gap: 3,
  },
  segmentedPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 9,
  },
  segmentedPillActive: {
    backgroundColor: COLORS.surface,
    ...SHADOWS.card,
  },
  segmentedText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  segmentedTextActive: {
    color: COLORS.ink,
    fontWeight: '700',
  },
  sectionBlock: {
    gap: 14,
  },
  flatList: {
    gap: 2,
  },
  emptyBlock: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 16,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  emptySub: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.inkMuted,
    textAlign: 'center',
    maxWidth: 280,
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  logThumb: {
    width: 54,
    height: 54,
    borderRadius: 13,
    backgroundColor: COLORS.surfaceMuted,
  },
  logMain: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  logTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  logMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  logRating: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  logMuted: {
    fontSize: 12,
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  logNote: {
    fontSize: 12.5,
    lineHeight: 17.5,
    color: COLORS.inkSecondary,
    marginTop: 2,
  },
  inlinePhotosRow: {
    gap: 8,
    paddingLeft: 66,
    paddingBottom: 12,
  },
  inlinePhotoThumb: {
    width: 60,
    height: 60,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceMuted,
  },
  hairline: {
    height: 1,
    backgroundColor: COLORS.hairline,
  },
  hairlineIndented: {
    height: 1,
    backgroundColor: COLORS.hairline,
    marginLeft: 66,
  },
  hairlineSmall: {
    height: 1,
    backgroundColor: COLORS.hairline,
    marginLeft: 52,
  },
  nextSection: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    gap: 4,
  },
  sectionHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.inkMuted,
    marginBottom: 4,
  },
  nearbyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
  },
  nearbyThumb: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceMuted,
  },
  nearbyMain: {
    flex: 1,
    gap: 2,
  },
  nearbyName: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  nearbySub: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  nearbyDist: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  albumGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  albumTile: {
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceMuted,
  },
  albumImg: {
    width: '100%',
    height: '100%',
  },
  sortRow: {
    flexDirection: 'row',
    gap: 7,
  },
  sortPill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
  },
  sortPillActive: {
    backgroundColor: COLORS.accent,
  },
  sortPillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  sortPillTextActive: {
    color: COLORS.onAccent,
  },
  loadingWrap: {
    paddingVertical: 28,
    alignItems: 'center',
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 6,
    borderRadius: 12,
  },
  rankRowHighlight: {
    backgroundColor: COLORS.accentSoft,
  },
  rankBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankBadgeGold: {
    backgroundColor: '#FEF3C7',
  },
  rankBadgeSilver: {
    backgroundColor: '#E5E7EB',
  },
  rankBadgeBronze: {
    backgroundColor: '#FDE6D2',
  },
  rankNum: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  rankNumTop: {
    color: COLORS.ink,
  },
  rankInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rankNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rankName: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
    flexShrink: 1,
  },
  youTag: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  youTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  rankSub: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  rankMetric: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
    fontVariant: ['tabular-nums'],
  },
  signInBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  signInBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  badgeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  badgeCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: COLORS.bg,
    borderRadius: 16,
    padding: 13,
    gap: 6,
  },
  badgeCardUnlocked: {
    backgroundColor: COLORS.accentSoft,
  },
  badgeIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeIconCircleUnlocked: {
    backgroundColor: COLORS.surface,
  },
  badgeName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  badgeDesc: {
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.inkSecondary,
  },
  badgeStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  badgeStatusUnlocked: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  badgeStatusLocked: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  lightbox: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#0B0F0E',
    zIndex: 100,
    justifyContent: 'space-between',
    paddingVertical: 20,
  },
  lightboxTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    gap: 12,
  },
  lightboxTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.white,
  },
  lightboxClose: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxImg: {
    flex: 1,
    width: '100%',
    marginVertical: 12,
  },
  lightboxCaption: {
    paddingHorizontal: 20,
    fontSize: 13,
    lineHeight: 19,
    color: 'rgba(255,255,255,0.88)',
    textAlign: 'center',
  },
});
