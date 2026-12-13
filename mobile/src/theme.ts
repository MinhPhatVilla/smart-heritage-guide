import { Platform, TextStyle, ViewStyle } from 'react-native';

/**
 * Sunlit Indochine Gallery Design System (Bright & Airy Light Theme)
 * 60% Sunlit Pearl Ivory (#FAF9F5) & Pure White Cards (#FFFFFF)
 * 30% Crisp Botanical Ink (#142E26 — typography only, never heavy dark blocks)
 * 10% Luminous Heritage Emerald (#166E53) & Sunlit Gold (#D99B26)
 * Engineered to WCAG 2.1 AA/AAA contrast ratios.
 */
export const COLORS = {
  // 60% — Bright, Airy Surfaces (Sunlit Pearl Ivory + Pure White Cards)
  bg: '#FAF9F5',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#F1F4F1',
  surfaceTint: '#F5F7F4',

  // 30% — Crisp Botanical Typography Ink (14.3:1 AAA on #FFFFFF)
  ink: '#142E26',
  inkPressed: '#1D4035',
  inkSecondary: '#3E564E',
  inkMuted: '#5B7068',
  onDark: '#FFFFFF',

  // Light, Airy Architectural Borders & Hairlines (no harsh black borders)
  border: '#E2E8E4',
  borderStrong: '#BFD0C7',
  hairline: 'rgba(20, 46, 38, 0.07)',

  // 10% — Luminous Heritage Emerald (#166E53 -> 6.20:1 WCAG AA+ with #FFFFFF!)
  accent: '#166E53',
  onAccent: '#FFFFFF',
  accentDeep: '#115740',
  accentSoft: '#E8F5EF',
  accentSoftStrong: '#D3ECE1',
  accentBorder: '#B4DFCD',
  accentGlow: 'rgba(22, 110, 83, 0.14)',
  accentGlowStrong: 'rgba(22, 110, 83, 0.24)',

  // Sunlit Gold & Semantic Tokens
  visited: '#157347',
  visitedDot: '#1EA366',
  visitedBg: '#E7F6EE',
  visitedBorder: '#B7E2CC',

  amber: '#94620A',
  amberStar: '#D99B26',
  amberBg: '#FDF6E7',
  amberBorder: '#F2DCAD',

  danger: '#C92A2A',
  dangerBg: '#FFF0F0',
  dangerBorder: '#FFC9C9',

  gpsBlue: '#1D63B8',
  gpsBlueSoft: '#EBF3FC',

  // Pure Whites & Soft Scrims
  white: '#FFFFFF',
  pureWhite: '#FFFFFF',
  overlayDark: 'rgba(20, 46, 38, 0.78)',
  overlayScrim: 'rgba(20, 46, 38, 0.36)',
} as const;

export const SPACING = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const RADII = {
  xs: 4,
  sm: 6,
  md: 10,
  lg: 14,
  xl: 18,
  xxl: 24,
  pill: 999,
} as const;

export const APP_FONT = Platform.select({
  web: '"Be Vietnam Pro", system-ui, sans-serif',
  default: 'Be Vietnam Pro',
});

// Compatibility alias for existing guest components.
export const SERIF_FONT = APP_FONT;

export const ADMIN_SANS_FONT = Platform.select({
  ios: 'System',
  android: 'Roboto',
  web: "'Be Vietnam Pro', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  default: 'System',
});

export const TYPOGRAPHY: Record<string, TextStyle> = {
  brandTitle: {
    fontFamily: APP_FONT,
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: COLORS.ink,
  },
  editorialTitle: {
    fontFamily: APP_FONT,
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 23,
    letterSpacing: -0.2,
    color: COLORS.ink,
  },
  sectionHeading: {
    fontFamily: APP_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: 0.2,
    color: COLORS.ink,
  },
  eyebrow: {
    fontFamily: APP_FONT,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.0,
    textTransform: 'uppercase',
    color: COLORS.inkMuted,
  },
  body: {
    fontFamily: APP_FONT,
    fontSize: 13.5,
    lineHeight: 20,
    color: COLORS.inkSecondary,
  },
  caption: {
    fontFamily: APP_FONT,
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.inkMuted,
  },
  badge: {
    fontFamily: APP_FONT,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
};

export const SHADOWS: Record<'card' | 'floating' | 'bar' | 'accentGlow', ViewStyle> = {
  card: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#142E26',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.05,
      shadowRadius: 10,
    },
    android: {
      elevation: 2,
    },
    default: {
      shadowColor: '#142E26',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.05,
      shadowRadius: 12,
    },
  })!,
  floating: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#142E26',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.10,
      shadowRadius: 22,
    },
    android: {
      elevation: 7,
    },
    default: {
      shadowColor: '#142E26',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.11,
      shadowRadius: 24,
    },
  })!,
  bar: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#142E26',
      shadowOffset: { width: 0, height: -2 },
      shadowOpacity: 0.04,
      shadowRadius: 8,
    },
    android: {
      elevation: 5,
    },
    default: {
      shadowColor: '#142E26',
      shadowOffset: { width: 0, height: -2 },
      shadowOpacity: 0.04,
      shadowRadius: 8,
    },
  })!,
  accentGlow: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#166E53',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.22,
      shadowRadius: 16,
    },
    android: {
      elevation: 5,
    },
    default: {
      shadowColor: '#166E53',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.22,
      shadowRadius: 16,
    },
  })!,
};

/**
 * Compute WCAG 2.1 relative luminance for a 6-digit `#RRGGBB` hex color.
 */
export function getRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return 0;
  const channels = [0, 2, 4].map((offset) => {
    const srgb = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/**
 * Compute WCAG 2.1 contrast ratio (1.0 – 21.0) between two `#RRGGBB` colors.
 */
export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export const theme = {
  colors: COLORS,
  spacing: SPACING,
  radii: RADII,
  typography: TYPOGRAPHY,
  shadows: SHADOWS,
  serifFont: SERIF_FONT,
} as const;

export default theme;
