import React from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { ADMIN_SANS_FONT, COLORS, RADII, SERIF_FONT } from '../theme';

export type BrandLogoVariant = 'mark' | 'lockup' | 'hero';

export interface BrandLogoProps {
  variant?: BrandLogoVariant;
  size?: number;
  subtitle?: string;
  useSansFont?: boolean;
  inverted?: boolean;
  style?: ViewStyle;
}

/**
 * Brand Identity System — "Vòm Di Sản Nắng Sớm" (Sunlit Indochine Arch & Golden Compass)
 * Bright, luminous emerald-jade emblem (#166E53 -> #1E8A68) with pure white (#FFFFFF)
 * Indochine architectural arch and a radiant Sunlit Gold (#F6C453) compass star.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'lockup',
  size,
  subtitle = 'SÀI GÒN · DI SẢN',
  useSansFont = false,
  inverted = false,
  style,
}) => {
  const markSize =
    size ?? (variant === 'hero' ? 64 : variant === 'lockup' ? 36 : 34);

  const titleColor = inverted ? COLORS.onDark : COLORS.ink;
  const subColor = inverted ? 'rgba(255, 255, 255, 0.78)' : COLORS.accentDeep;
  const wordmarkFont = useSansFont ? ADMIN_SANS_FONT : SERIF_FONT;

  const renderMark = () => (
    <View
      style={[
        styles.markWrap,
        {
          width: markSize,
          height: markSize,
          borderRadius: Math.round(markSize * 0.27),
        },
      ]}
    >
      <Svg width={markSize} height={markSize} viewBox="0 0 64 64">
        <Defs>
          <LinearGradient id="emeraldSunBg" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#1F8A68" />
            <Stop offset="100%" stopColor="#14654B" />
          </LinearGradient>
          <LinearGradient id="sunlitGoldSpark" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#FFE082" />
            <Stop offset="55%" stopColor="#F4B942" />
            <Stop offset="100%" stopColor="#D99B26" />
          </LinearGradient>
        </Defs>

        {/* Luminous Heritage Emerald Squircle */}
        <Rect x="0" y="0" width="64" height="64" rx="17" fill="url(#emeraldSunBg)" />

        {/* Subtle Inner Sunlit Ivory Frame */}
        <Rect
          x="4.5"
          y="4.5"
          width="55"
          height="55"
          rx="13"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity={0.28}
          strokeWidth="1.2"
        />

        {/* Crisp Pure-White Indochine Architectural Arch */}
        <Path
          d="M17 50V30C17 21.7157 23.7157 15 32 15C40.2843 15 47 21.7157 47 30V50"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="3.3"
          strokeLinecap="round"
        />

        {/* Architectural Threshold Baseline */}
        <Path
          d="M13 50H51"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeOpacity={0.92}
        />

        {/* 4-Point Sunlit Gold Compass Star Focal Point */}
        <Path
          d="M32 21.5C33.6 27.6 36.4 30.4 42.5 32C36.4 33.6 33.6 36.4 32 42.5C30.4 36.4 27.6 33.6 21.5 32C27.6 30.4 30.4 27.6 32 21.5Z"
          fill="url(#sunlitGoldSpark)"
        />

        {/* Pure White Center Jewel Core */}
        <Circle cx="32" cy="32" r="2.2" fill="#FFFFFF" />
      </Svg>
    </View>
  );

  if (variant === 'mark') {
    return <View style={style}>{renderMark()}</View>;
  }

  if (variant === 'hero') {
    return (
      <View style={[styles.heroRoot, style]}>
        <View style={styles.heroAuraWrap}>
          <View style={styles.heroSunAura} />
          {renderMark()}
        </View>
        <Text
          style={[
            styles.heroEyebrow,
            { color: COLORS.accentDeep, fontFamily: wordmarkFont },
          ]}
        >
          {subtitle}
        </Text>
        <Text
          style={[
            styles.heroTitle,
            { color: titleColor, fontFamily: wordmarkFont },
          ]}
        >
          Smart Heritage
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.lockupRoot, style]}>
      {renderMark()}
      <View style={styles.lockupTextCol}>
        <View style={styles.eyebrowRow}>
          <View style={styles.goldDot} />
          <Text
            style={[
              styles.lockupEyebrow,
              { color: subColor, fontFamily: wordmarkFont },
            ]}
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        </View>
        <Text
          style={[
            styles.lockupTitle,
            { color: titleColor, fontFamily: wordmarkFont },
          ]}
          numberOfLines={1}
        >
          Smart Heritage
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  markWrap: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  lockupRoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lockupTextCol: {
    justifyContent: 'center',
    flexShrink: 1,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  goldDot: {
    width: 5.5,
    height: 5.5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.amberStar,
  },
  lockupEyebrow: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  lockupTitle: {
    fontSize: 17.5,
    fontWeight: '700',
    letterSpacing: -0.35,
    lineHeight: 21,
  },
  heroRoot: {
    alignItems: 'center',
    gap: 6,
  },
  heroAuraWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  heroSunAura: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: COLORS.accentSoft,
  },
  heroEyebrow: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.6,
    textTransform: 'uppercase',
  },
  heroTitle: {
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
});

export default BrandLogo;
