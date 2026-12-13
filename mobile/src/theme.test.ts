import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: {
    OS: 'web',
    select: (spec: Record<string, unknown>) => spec.web ?? spec.default,
  },
}));

import { COLORS, getContrastRatio } from './theme';

describe('Sunlit Indochine Bright Design System & WCAG 2.1 Contrast Compliance', () => {
  it('uses bright, airy brand primary swatches (#FAF9F5, #FFFFFF, #166E53, #D99B26)', () => {
    expect(COLORS.bg).toBe('#FAF9F5');
    expect(COLORS.surface).toBe('#FFFFFF');
    expect(COLORS.accent).toBe('#166E53');
    expect(COLORS.onAccent).toBe('#FFFFFF');
    expect(COLORS.amberStar).toBe('#D99B26');
  });

  it('meets WCAG AAA (>= 13.5:1) for crisp botanical ink on sunlit ivory & pure white surfaces', () => {
    const ratioOnBg = getContrastRatio(COLORS.ink, COLORS.bg);
    const ratioOnSurface = getContrastRatio(COLORS.ink, COLORS.surface);
    expect(ratioOnBg).toBeGreaterThanOrEqual(13.5);
    expect(ratioOnSurface).toBeGreaterThanOrEqual(14.0);
  });

  it('meets WCAG AA+ (>= 6.0:1) for pure white text on Luminous Heritage Emerald CTA (#166E53)', () => {
    const ctaRatio = getContrastRatio(COLORS.onAccent, COLORS.accent);
    expect(ctaRatio).toBeGreaterThanOrEqual(6.0);
  });

  it('meets WCAG AA (>= 4.5:1) for secondary, muted, and accentDeep text on light surfaces', () => {
    expect(getContrastRatio(COLORS.inkSecondary, COLORS.bg)).toBeGreaterThanOrEqual(7.0);
    expect(getContrastRatio(COLORS.inkMuted, COLORS.bg)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(COLORS.accentDeep, COLORS.bg)).toBeGreaterThanOrEqual(7.5);
    expect(getContrastRatio(COLORS.accentDeep, COLORS.surface)).toBeGreaterThanOrEqual(8.0);
  });
});
