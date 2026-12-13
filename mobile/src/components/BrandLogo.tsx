import React from 'react';
import { Image, StyleSheet, View, ViewStyle } from 'react-native';
import { Text } from './Typography';
import { ADMIN_SANS_FONT, COLORS, SERIF_FONT } from '../theme';

export type BrandLogoVariant = 'mark' | 'lockup' | 'hero';

export interface BrandLogoProps {
  variant?: BrandLogoVariant;
  size?: number;
  subtitle?: string;
  useSansFont?: boolean;
  inverted?: boolean;
  style?: ViewStyle;
}

// Original supplied artwork: preserve backgrounds, details and aspect ratios.
const LIGHT_MARK = require('../../assets/brand/digo-mark-light.png');
const DARK_MARK = require('../../assets/brand/digo-app-icon.png');
const DARK_LOCKUP = require('../../assets/brand/digo-lockup-dark.png');

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'lockup',
  size,
  subtitle = 'KHÁM PHÁ DI SẢN VIỆT',
  useSansFont = false,
  inverted = false,
  style,
}) => {
  const markSize = size ?? (variant === 'hero' ? 96 : 48);
  const fontFamily = useSansFont ? ADMIN_SANS_FONT : SERIF_FONT;

  if (inverted && variant === 'lockup') {
    const lockupWidth = Math.round(markSize * 3.4);
    const lockupHeight = Math.round(lockupWidth * (1536 / 2752));
    return (
      <View style={style}>
        <Image
          source={DARK_LOCKUP}
          accessibilityLabel="DiGo"
          resizeMode="contain"
          style={{ width: lockupWidth, height: lockupHeight }}
        />
      </View>
    );
  }

  const mark = (
    <Image
      source={inverted ? DARK_MARK : LIGHT_MARK}
      accessibilityLabel="Biểu tượng DiGo"
      resizeMode="contain"
      style={{ width: markSize, height: markSize }}
    />
  );

  if (variant === 'mark') return <View style={style}>{mark}</View>;

  const hero = variant === 'hero';
  return (
    <View style={[hero ? styles.hero : styles.lockup, style]}>
      {mark}
      <View style={[styles.text, hero && styles.heroText]}>
        <Text
          numberOfLines={1}
          style={[
            styles.title,
            hero && styles.heroTitle,
            { fontFamily, color: inverted ? COLORS.onDark : COLORS.ink },
          ]}
        >
          DiGo
        </Text>
        {!!subtitle && (
          <Text
            numberOfLines={1}
            style={[styles.subtitle, { fontFamily, color: inverted ? COLORS.onDark : COLORS.accentDeep }]}
          >
            {subtitle}
          </Text>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  lockup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  text: { justifyContent: 'center', flexShrink: 1 },
  title: { fontSize: 21, fontWeight: '700', letterSpacing: -0.4, lineHeight: 28 },
  subtitle: { fontSize: 9, fontWeight: '600', letterSpacing: 0.5, lineHeight: 15 },
  hero: { alignItems: 'center', gap: 4 },
  heroText: { alignItems: 'center' },
  heroTitle: { fontSize: 28, lineHeight: 36 },
});

export default BrandLogo;