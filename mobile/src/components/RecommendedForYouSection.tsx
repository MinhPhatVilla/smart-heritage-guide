import React, { useMemo, useState } from 'react';
import {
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
  ArrowRight,
  CloudRain,
  Compass,
  Info,
  Navigation,
  ShieldAlert,
  Star,
} from 'lucide-react-native';
import { Text } from './Typography';
import {
  HeritageSite,
  SupportedLanguage,
  VisitedSiteRecord,
} from '../types/heritage';
import {
  WeatherSnapshot,
  toWeatherContextPayload,
} from '../services/weatherService';
import {
  rankPersonalizedSites,
  venueTypeLabelVi,
} from '../utils/recommendationEngine';
import { COLORS, RADII, SPACING } from '../theme';

export interface RecommendedForYouSectionProps {
  variant: 'web' | 'mobile';
  sites: HeritageSite[];
  userLocation: [number, number];
  visitedRecords: VisitedSiteRecord[];
  language: SupportedLanguage;
  weather: WeatherSnapshot | null;
  onSelectSite: (site: HeritageSite) => void;
  onNavigateToSite: (site: HeritageSite) => void;
}

function webData(dataSet: Record<string, string>): Record<string, unknown> {
  if (Platform.OS !== 'web') return {};
  return { dataSet };
}

function formatDist(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export const RecommendedForYouSection: React.FC<RecommendedForYouSectionProps> = ({
  variant,
  sites,
  userLocation,
  visitedRecords,
  language,
  weather,
  onSelectSite,
  onNavigateToSite,
}) => {
  const { width } = useWindowDimensions();
  const [expandedScoreId, setExpandedScoreId] = useState<string | null>(null);

  const weatherCtx = useMemo(() => toWeatherContextPayload(weather), [weather]);
  const rec = useMemo(
    () =>
      rankPersonalizedSites({
        sites,
        userLocation,
        visitedRecords,
        language,
        weatherContext: weatherCtx,
        limit: variant === 'web' ? 6 : 5,
        excludeVisited: true,
      }),
    [sites, userLocation, visitedRecords, language, weatherCtx, variant]
  );

  if (rec.items.length === 0) return null;

  const isWeb = variant === 'web';
  const isDesktop = width >= 1040;
  const isTablet = width >= 720 && width < 1040;
  const webColWidth = isDesktop ? '33.3333%' : isTablet ? '50%' : '100%';

  if (isWeb) {
    return (
      <View style={styles.webWrap}>
        <View style={styles.webHeaderRow}>
          <View style={styles.webHeaderLeft}>
            <View style={styles.webEyebrowRow}>
              <Compass size={13} color={COLORS.accentDeep} strokeWidth={2.2} />
              <Text style={styles.webEyebrow}>
                ĐỀ XUẤT CÁ NHÂN HÓA · HÀNH TRÌNH & THỜI TIẾT
              </Text>
            </View>
            <Text style={styles.webTitle}>Gợi ý dành riêng cho bạn</Text>
            <Text style={styles.webSubtitle}>{rec.headlineReason}</Text>
          </View>

          {rec.weatherAdapted && (
            <View
              style={[
                styles.webWeatherBadge,
                rec.weatherSeverity === 'severe_storm' && styles.webWeatherBadgeStorm,
              ]}
            >
              {rec.weatherSeverity === 'severe_storm' ? (
                <ShieldAlert size={15} color={COLORS.danger} strokeWidth={2.2} />
              ) : (
                <CloudRain size={15} color={COLORS.accentDeep} strokeWidth={2.2} />
              )}
              <Text
                style={[
                  styles.webWeatherBadgeText,
                  rec.weatherSeverity === 'severe_storm' && styles.webWeatherBadgeTextStorm,
                ]}
              >
                {rec.weatherSeverity === 'severe_storm'
                  ? 'Cảnh báo mưa dông · Ưu tiên tuyệt đối trong nhà'
                  : 'Đang thích ứng trời mưa · Ưu tiên điểm trong nhà'}
              </Text>
            </View>
          )}
        </View>

        <View style={styles.webGridRow}>
          {rec.items.map((item) => {
            const tr = item.site.translations[language] || item.site.translations.vi;
            const showBreakdown = expandedScoreId === item.site.id;
            const scorePct = Math.round(item.score * 100);
            return (
              <View
                key={`rec-${item.site.id}`}
                style={[styles.webGridItem, { width: webColWidth }]}
              >
                <View style={styles.webCard} {...webData({ digoArchCard: 'true' })}>
                  <Pressable
                    onPress={() => onSelectSite(item.site)}
                    style={styles.webMediaWrap}
                    {...webData({ digoMedia: 'true' })}
                  >
                    <Image
                      source={{ uri: item.site.coverImage }}
                      style={styles.webMediaImg}
                      resizeMode="cover"
                    />
                    <View style={styles.webVenueTag}>
                      <Text style={styles.webVenueTagText}>
                        {venueTypeLabelVi(item.venueType)}
                      </Text>
                    </View>
                    <View style={styles.webScoreTag}>
                      <Text style={styles.webScoreTagText}>Phù hợp {scorePct}%</Text>
                    </View>
                  </Pressable>

                  <View style={styles.webCardBody}>
                    <View style={styles.webMetaRow}>
                      <Text style={styles.webMetaText} numberOfLines={1}>
                        {item.site.city} · {formatDist(item.distanceMeters)}
                      </Text>
                      <View style={styles.webRatingInline}>
                        <Star
                          size={12}
                          color={COLORS.amberStar}
                          fill={COLORS.amberStar}
                          strokeWidth={1.8}
                        />
                        <Text style={styles.webRatingNum}>
                          {item.site.rating.toFixed(1)}
                        </Text>
                      </View>
                    </View>

                    <Pressable onPress={() => onSelectSite(item.site)}>
                      <Text style={styles.webCardTitle} numberOfLines={1}>
                        {tr.name}
                      </Text>
                    </Pressable>

                    <Text style={styles.webReasonText} numberOfLines={2}>
                      {item.primaryReason}
                    </Text>

                    {showBreakdown && (
                      <View style={styles.webBreakdownBox}>
                        <Text style={styles.webBreakdownText}>
                          Khoảng cách: {Math.round(item.breakdown.distance * 100)}% · Hành trình:{' '}
                          {Math.round(item.breakdown.similarity * 100)}% · Thời tiết:{' '}
                          {Math.round(item.breakdown.weather * 100)}%
                        </Text>
                      </View>
                    )}

                    <View style={styles.webCardActions}>
                      <Pressable
                        onPress={() => onSelectSite(item.site)}
                        style={styles.webCardMainBtn}
                        {...webData({ digoBtn: 'primary' })}
                      >
                        <Text style={styles.webCardMainBtnText}>Khám phá ngay</Text>
                        <View {...webData({ digoArrow: 'true' })}>
                          <ArrowRight size={14} color={COLORS.onAccent} strokeWidth={2.2} />
                        </View>
                      </Pressable>

                      <Pressable
                        onPress={() =>
                          setExpandedScoreId((prev) =>
                            prev === item.site.id ? null : item.site.id
                          )
                        }
                        style={styles.webIconSquare}
                        accessibilityLabel="Xem giải thích điểm đề xuất"
                        {...webData({ digoBtn: 'outline' })}
                      >
                        <Info size={14} color={COLORS.accentDeep} strokeWidth={2} />
                      </Pressable>

                      <Pressable
                        onPress={() => onNavigateToSite(item.site)}
                        style={styles.webIconSquare}
                        accessibilityLabel={`Chỉ đường tới ${tr.name}`}
                        {...webData({ digoBtn: 'outline' })}
                      >
                        <Navigation size={14} color={COLORS.accentDeep} strokeWidth={2} />
                      </Pressable>
                    </View>
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      </View>
    );
  }

  // Mobile Native Variant (Compact horizontal carousel above distance-sorted list)
  return (
    <View style={styles.mobileWrap}>
      <View style={styles.mobileHeader}>
        <View style={styles.mobileTitleRow}>
          <Compass size={14} color={COLORS.accentDeep} strokeWidth={2.2} />
          <Text style={styles.mobileTitle}>Đề xuất dành cho bạn</Text>
          {rec.weatherAdapted && (
            <View style={styles.mobileIndoorPill}>
              <CloudRain size={11} color={COLORS.accentDeep} strokeWidth={2.2} />
              <Text style={styles.mobileIndoorPillText}>Ưu tiên trong nhà</Text>
            </View>
          )}
        </View>
        <Text style={styles.mobileSubtitle} numberOfLines={2}>
          {rec.headlineReason}
        </Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.mobileScrollContent}
      >
        {rec.items.map((item) => {
          const tr = item.site.translations[language] || item.site.translations.vi;
          return (
            <TouchableOpacity
              key={`mrec-${item.site.id}`}
              activeOpacity={0.86}
              onPress={() => onSelectSite(item.site)}
              style={styles.mobileCard}
            >
              <View style={styles.mobileImgWrap}>
                <Image
                  source={{ uri: item.site.coverImage }}
                  style={styles.mobileImg}
                  resizeMode="cover"
                />
                <View style={styles.mobileBadge}>
                  <Text style={styles.mobileBadgeText}>
                    {venueTypeLabelVi(item.venueType)}
                  </Text>
                </View>
                <View style={styles.mobileScoreBadge}>
                  <Text style={styles.mobileScoreText}>
                    {Math.round(item.score * 100)}%
                  </Text>
                </View>
              </View>

              <View style={styles.mobileBody}>
                <Text style={styles.mobileMeta} numberOfLines={1}>
                  {formatDist(item.distanceMeters)} · {item.site.rating.toFixed(1)} sao
                </Text>
                <Text style={styles.mobileCardTitle} numberOfLines={1}>
                  {tr.name}
                </Text>
                <Text style={styles.mobileReason} numberOfLines={2}>
                  {item.primaryReason}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  // ===== WEB SHARP 0px STYLES =====
  webWrap: {
    marginBottom: 32,
    paddingBottom: 28,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  webHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 16,
    marginBottom: 20,
  },
  webHeaderLeft: {
    flex: 1,
    minWidth: 260,
  },
  webEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  webEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
    letterSpacing: 1.2,
  },
  webTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.4,
    marginBottom: 4,
  },
  webSubtitle: {
    fontSize: 13.5,
    lineHeight: 20,
    color: COLORS.inkSecondary,
  },
  webWeatherBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 0,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  webWeatherBadgeStorm: {
    backgroundColor: COLORS.dangerBg,
    borderColor: COLORS.danger,
  },
  webWeatherBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  webWeatherBadgeTextStorm: {
    color: COLORS.danger,
  },
  webGridRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -10,
  },
  webGridItem: {
    paddingHorizontal: 10,
    marginBottom: 16,
  },
  webCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 0,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  webMediaWrap: {
    width: '100%',
    height: 164,
    backgroundColor: COLORS.surfaceMuted,
    position: 'relative',
    overflow: 'hidden',
  },
  webMediaImg: {
    width: '100%',
    height: '100%',
  },
  webVenueTag: {
    position: 'absolute',
    top: 0,
    left: 0,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
  },
  webVenueTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.accentDeep,
    letterSpacing: 0.8,
  },
  webScoreTag: {
    position: 'absolute',
    top: 0,
    right: 0,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 0,
    backgroundColor: COLORS.accent,
  },
  webScoreTagText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  webCardBody: {
    padding: 16,
    gap: 8,
  },
  webMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  webMetaText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkMuted,
    flex: 1,
  },
  webRatingInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  webRatingNum: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  webCardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.ink,
  },
  webReasonText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.accentDeep,
    fontWeight: '600',
    minHeight: 36,
  },
  webBreakdownBox: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: 0,
  },
  webBreakdownText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  webCardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  webCardMainBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 0,
    backgroundColor: COLORS.accent,
  },
  webCardMainBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  webIconSquare: {
    width: 36,
    height: 36,
    borderRadius: 0,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // ===== MOBILE STYLES =====
  mobileWrap: {
    marginBottom: SPACING.md,
  },
  mobileHeader: {
    paddingHorizontal: SPACING.md,
    marginBottom: 10,
    gap: 4,
  },
  mobileTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  mobileTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  mobileIndoorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  mobileIndoorPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  mobileSubtitle: {
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.inkSecondary,
  },
  mobileScrollContent: {
    paddingHorizontal: SPACING.md,
    gap: 12,
  },
  mobileCard: {
    width: 230,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  mobileImgWrap: {
    width: '100%',
    height: 118,
    backgroundColor: COLORS.surfaceMuted,
    position: 'relative',
  },
  mobileImg: {
    width: '100%',
    height: '100%',
  },
  mobileBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADII.sm,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
  },
  mobileBadgeText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  mobileScoreBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.accent,
  },
  mobileScoreText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  mobileBody: {
    padding: 12,
    gap: 4,
  },
  mobileMeta: {
    fontSize: 11,
    color: COLORS.inkMuted,
    fontWeight: '600',
  },
  mobileCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  mobileReason: {
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.accentDeep,
    fontWeight: '600',
  },
});

export default RecommendedForYouSection;
