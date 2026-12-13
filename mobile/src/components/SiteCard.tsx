import { Text } from './Typography';
import React, { memo, useRef } from 'react';
import {
  Animated,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ArrowRight,
  Bike,
  Camera,
  Check,
  Footprints,
  Navigation,
  Star,
} from 'lucide-react-native';
import {
  HeritageSite,
  NearbyRestaurant,
  SupportedLanguage,
  VisitedSiteRecord,
} from '../types/heritage';
import {
  estimateTravelSeconds,
  formatDistance,
  formatTravelDuration,
  formatWalkingDuration,
} from '../utils/geoUtils';
import { COLORS, RADII, SERIF_FONT, SHADOWS, SPACING } from '../theme';

export interface SiteCardProps {
  site: HeritageSite;
  index: number;
  distanceMeters: number;
  estimatedWalkingSeconds: number;
  selectedLanguage: SupportedLanguage;
  visitedRecord?: VisitedSiteRecord;
  isActiveRouteTarget?: boolean;
  isGridItem?: boolean;
  onOpenDetail: (site: HeritageSite) => void;
  onStartNavigation: (site: HeritageSite) => void;
  onNavigateToRestaurant?: (
    restaurant: NearbyRestaurant,
    parentSite: HeritageSite
  ) => void;
  onOpenPhotoCapture: (site: HeritageSite) => void;
}

const MOTORBIKE_THRESHOLD_METERS = 3500;

const CATEGORY_VI_LABELS: Record<string, string> = {
  monument: 'DI TÍCH LỊCH SỬ',
  museum: 'BẢO TÀNG',
  temple: 'ĐỀN CHÙA',
  imperial: 'DINH THỰ',
  ancient_town: 'KHÔNG GIAN DI SẢN',
};

export const SiteCard: React.FC<SiteCardProps> = memo(
  ({
    site,
    distanceMeters,
    estimatedWalkingSeconds,
    selectedLanguage,
    visitedRecord,
    isActiveRouteTarget = false,
    isGridItem = false,
    onOpenDetail,
    onStartNavigation,
    onOpenPhotoCapture,
  }) => {
    const scaleAnim = useRef(new Animated.Value(1)).current;
    const arrowAnim = useRef(new Animated.Value(0)).current;

    const handlePressIn = () => {
      Animated.spring(scaleAnim, {
        toValue: 0.985,
        useNativeDriver: Platform.OS !== 'web',
        speed: 34,
        bounciness: 0,
      }).start();
    };

    const handlePressOut = () => {
      Animated.spring(scaleAnim, {
        toValue: 1,
        useNativeDriver: Platform.OS !== 'web',
        speed: 26,
        bounciness: 4,
      }).start();
    };

    const slideArrowOut = () => {
      Animated.spring(arrowAnim, {
        toValue: 3,
        useNativeDriver: Platform.OS !== 'web',
        speed: 40,
        bounciness: 0,
      }).start();
    };

    const slideArrowBack = () => {
      Animated.spring(arrowAnim, {
        toValue: 0,
        useNativeDriver: Platform.OS !== 'web',
        speed: 30,
        bounciness: 3,
      }).start();
    };

    const local = site.translations?.[selectedLanguage] ||
      site.translations?.vi || {
        name: site.id,
        shortSummary: '',
        historicalEra: '',
        openingHours: '07:00 – 18:00',
        architecturalHighlights: [],
        audioScript: [],
      };

    const userReviewedStars =
      visitedRecord && Number.isFinite(visitedRecord.userRating)
        ? Math.max(1, Math.min(5, Math.round(visitedRecord.userRating)))
        : null;

    const statusTag = visitedRecord
      ? userReviewedStars
        ? `Bạn đánh giá ${userReviewedStars}★`
        : 'Đã check-in'
      : site.nationalSpecialMonument
        ? 'Di tích QG Đặc biệt'
        : site.unescoRecognized
          ? 'Di sản UNESCO'
          : CATEGORY_VI_LABELS[site.category] || 'DI SẢN';

    const safeRating = Number.isFinite(site.rating) ? site.rating : 4.7;
    const useMotorbikeEstimate = distanceMeters > MOTORBIKE_THRESHOLD_METERS;
    const travelTimeLabel = useMotorbikeEstimate
      ? `~${formatTravelDuration(
          estimateTravelSeconds(distanceMeters, 'motorbike'),
          'motorbike'
        )}`
      : `~${formatWalkingDuration(estimatedWalkingSeconds)}`;

    const shortDistrict = site.district || site.city.split('·')[0].trim();

    const webCardAttr =
      Platform.OS === 'web'
        ? ({ dataSet: { shgCard: 'true' } } as Record<string, unknown>)
        : {};
    const webMediaAttr =
      Platform.OS === 'web'
        ? ({ dataSet: { shgMedia: 'true' } } as Record<string, unknown>)
        : {};

    return (
      <Animated.View
        {...webCardAttr}
        style={[
          styles.card,
          isGridItem && styles.cardGrid,
          isActiveRouteTarget && styles.cardActive,
          { transform: [{ scale: scaleAnim }] },
        ]}
      >
        <Pressable
          onPress={() => onOpenDetail(site)}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          accessibilityRole="button"
          accessibilityLabel={`Xem chi tiết và thuyết minh ${local.name}`}
          style={styles.cardMainPressable}
        >
          {/* 16:10 Museum Exhibition Framed Photo */}
          <View
            {...webMediaAttr}
            style={[styles.heroWrap, isGridItem && styles.heroWrapGrid]}
          >
            <Image
              source={{ uri: site.coverImage }}
              style={styles.heroImage}
              resizeMode="cover"
            />
            <View style={styles.heroInnerFrame} pointerEvents="none" />

            <View style={styles.heroTopRow}>
              <View
                style={[
                  styles.statusPill,
                  visitedRecord && styles.statusPillVisited,
                ]}
              >
                {visitedRecord ? (
                  <Check size={11} color={COLORS.visited} strokeWidth={2.8} />
                ) : (
                  <View style={styles.statusGoldDot} />
                )}
                <Text
                  style={[
                    styles.statusPillText,
                    visitedRecord && styles.statusPillTextVisited,
                  ]}
                  numberOfLines={1}
                >
                  {statusTag}
                </Text>
              </View>

              <View style={styles.ratingPill}>
                <Star
                  size={11}
                  color={COLORS.amberStar}
                  fill={COLORS.amberStar}
                />
                <Text style={styles.ratingPillText}>
                  {safeRating.toFixed(1)}
                </Text>
              </View>
            </View>
          </View>

          {/* Editorial Content Block */}
          <View style={styles.body}>
            <View style={styles.eyebrowRow}>
              <Text style={styles.eyebrowDistrict} numberOfLines={1}>
                {shortDistrict}
              </Text>
              <View style={styles.distanceWrap}>
                {useMotorbikeEstimate ? (
                  <Bike size={12} color={COLORS.accentDeep} strokeWidth={2} />
                ) : (
                  <Footprints
                    size={11.5}
                    color={COLORS.accentDeep}
                    strokeWidth={2}
                  />
                )}
                <Text style={styles.walkText} numberOfLines={1}>
                  {travelTimeLabel} · {formatDistance(distanceMeters)}
                </Text>
              </View>
            </View>

            <Text style={styles.title} numberOfLines={2}>
              {local.name}
            </Text>

            {Boolean(local.shortSummary) && (
              <Text style={styles.summary} numberOfLines={2}>
                {local.shortSummary}
              </Text>
            )}
          </View>
        </Pressable>

        {/* Sunlit Exhibition Action Row: Bright Emerald CTA + Crisp Circular Utility Icons */}
        <View style={styles.actionRow}>
          <Pressable
            onPress={() => onOpenDetail(site)}
            onPressIn={slideArrowOut}
            onPressOut={slideArrowBack}
            onHoverIn={Platform.OS === 'web' ? slideArrowOut : undefined}
            onHoverOut={Platform.OS === 'web' ? slideArrowBack : undefined}
            style={styles.primaryBtn}
            accessibilityRole="button"
            accessibilityLabel={`Chi tiết và thuyết minh ${local.name}`}
          >
            <Animated.View
              style={[
                styles.primaryArrowBadge,
                { transform: [{ translateX: arrowAnim }] },
              ]}
            >
              <ArrowRight
                size={13}
                color={COLORS.accent}
                strokeWidth={2.5}
              />
            </Animated.View>
            <Text style={styles.primaryBtnText} numberOfLines={1}>
              Chi tiết &amp; Thuyết minh
            </Text>
          </Pressable>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => onStartNavigation(site)}
            style={[
              styles.iconActionBtn,
              styles.iconActionBtnNav,
              isActiveRouteTarget && styles.iconActionBtnActive,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Dẫn đường tới ${local.name}`}
          >
            <Navigation
              size={15}
              color={isActiveRouteTarget ? COLORS.onAccent : COLORS.accentDeep}
              strokeWidth={2.1}
            />
          </TouchableOpacity>

          {visitedRecord ? (
            <View
              style={[styles.iconActionBtn, styles.iconActionBtnReviewed]}
              accessibilityLabel={`Đã đánh giá ${local.name}`}
            >
              <Check size={15} color={COLORS.visited} strokeWidth={2.5} />
            </View>
          ) : (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => onOpenPhotoCapture(site)}
              style={styles.iconActionBtn}
              accessibilityRole="button"
              accessibilityLabel={`Đánh giá và check-in tại ${local.name}`}
            >
              <Camera size={15} color={COLORS.inkSecondary} strokeWidth={1.9} />
            </TouchableOpacity>
          )}
        </View>
      </Animated.View>
    );
  }
);

SiteCard.displayName = 'SiteCard';

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginHorizontal: SPACING.lg,
    marginBottom: 16,
    overflow: 'hidden',
    ...SHADOWS.card,
  },
  cardGrid: {
    flex: 1,
    marginHorizontal: 0,
    marginBottom: 0,
    justifyContent: 'space-between',
  },
  cardActive: {
    borderColor: COLORS.accent,
    borderWidth: 1.5,
  },
  cardMainPressable: {
    flexGrow: 1,
  },
  heroWrap: {
    width: '100%',
    height: 186,
    backgroundColor: COLORS.surfaceMuted,
    position: 'relative',
    overflow: 'hidden',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  heroWrapGrid: {
    height: 172,
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  heroInnerFrame: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 1,
    borderColor: 'rgba(20, 46, 38, 0.05)',
  },
  heroTopRow: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(20, 46, 38, 0.10)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    maxWidth: '72%',
  },
  statusPillVisited: {
    backgroundColor: 'rgba(231, 246, 238, 0.96)',
    borderColor: COLORS.visitedBorder,
  },
  statusGoldDot: {
    width: 6,
    height: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.amberStar,
  },
  statusPillText: {
    color: COLORS.ink,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  statusPillTextVisited: {
    color: COLORS.visited,
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderWidth: 1,
    borderColor: 'rgba(20, 46, 38, 0.10)',
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: RADII.pill,
  },
  ratingPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  body: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
    gap: 6,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  eyebrowDistrict: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    color: COLORS.inkMuted,
    flexShrink: 1,
  },
  distanceWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  walkText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
    fontVariant: ['tabular-nums'],
  },
  title: {
    fontFamily: SERIF_FONT,
    fontSize: 17.5,
    fontWeight: '700',
    lineHeight: 23,
    letterSpacing: -0.2,
    color: COLORS.ink,
  },
  summary: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.inkSecondary,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 15,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  primaryBtn: {
    flex: 1,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: COLORS.accent,
    paddingLeft: 6,
    paddingRight: 14,
    borderRadius: RADII.pill,
  },
  primaryArrowBadge: {
    width: 28,
    height: 28,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: COLORS.onAccent,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.25,
    flexShrink: 1,
  },
  iconActionBtn: {
    width: 40,
    height: 40,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconActionBtnNav: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accentBorder,
  },
  iconActionBtnActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  iconActionBtnReviewed: {
    backgroundColor: COLORS.visitedBg,
    borderColor: COLORS.visitedBorder,
  },
});

export default SiteCard;
