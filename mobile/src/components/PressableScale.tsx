import { Text } from './Typography';
import React, { useRef } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  PressableProps,
  StyleProp,
  StyleSheet,
  ViewStyle,
} from 'react-native';
import { ArrowRight } from 'lucide-react-native';
import { COLORS, RADII, SHADOWS } from '../theme';

export interface PressableScaleProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  webHoverCard?: boolean;
  children: React.ReactNode;
}

/**
 * 60fps tactile spring press wrapper with Web CSS hardware-accelerated hover lift hook.
 */
export const PressableScale: React.FC<PressableScaleProps> = ({
  style,
  scaleTo = 0.985,
  webHoverCard = false,
  onPressIn,
  onPressOut,
  children,
  ...rest
}) => {
  const scaleAnim = useRef(new Animated.Value(1)).current;

  const handlePressIn: PressableProps['onPressIn'] = (e) => {
    Animated.spring(scaleAnim, {
      toValue: scaleTo,
      useNativeDriver: Platform.OS !== 'web',
      speed: 36,
      bounciness: 2,
    }).start();
    onPressIn?.(e);
  };

  const handlePressOut: PressableProps['onPressOut'] = (e) => {
    Animated.spring(scaleAnim, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 28,
      bounciness: 4,
    }).start();
    onPressOut?.(e);
  };

  const webDataSet =
    Platform.OS === 'web' && webHoverCard
      ? ({ dataSet: { shgCard: 'true' } } as Record<string, unknown>)
      : {};

  return (
    <Pressable
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      {...rest}
    >
      <Animated.View
        {...webDataSet}
        style={[style, { transform: [{ scale: scaleAnim }] }]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
};

export interface EditorialArrowButtonProps {
  label: string;
  onPress: () => void;
  tone?: 'emerald' | 'soft' | 'outline';
  compact?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Bright, airy `(→) LABEL` button with circular arrow affordance
 * and subtle +3px arrow slide on press/hover.
 */
export const EditorialArrowButton: React.FC<EditorialArrowButtonProps> = ({
  label,
  onPress,
  tone = 'emerald',
  compact = false,
  disabled = false,
  style,
}) => {
  const arrowTranslate = useRef(new Animated.Value(0)).current;

  const slideOut = () => {
    Animated.spring(arrowTranslate, {
      toValue: 3,
      useNativeDriver: Platform.OS !== 'web',
      speed: 40,
      bounciness: 0,
    }).start();
  };

  const slideBack = () => {
    Animated.spring(arrowTranslate, {
      toValue: 0,
      useNativeDriver: Platform.OS !== 'web',
      speed: 32,
      bounciness: 3,
    }).start();
  };

  const isSoft = tone === 'soft';
  const isOutline = tone === 'outline';

  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      onPressIn={slideOut}
      onPressOut={slideBack}
      onHoverIn={Platform.OS === 'web' ? slideOut : undefined}
      onHoverOut={Platform.OS === 'web' ? slideBack : undefined}
      style={[
        styles.btnBase,
        compact && styles.btnCompact,
        isSoft
          ? styles.btnSoft
          : isOutline
            ? styles.btnOutline
            : styles.btnEmerald,
        disabled && styles.btnDisabled,
        style,
      ]}
    >
      <Animated.View
        style={[
          styles.arrowCircle,
          compact && styles.arrowCircleCompact,
          isSoft
            ? styles.arrowCircleOnSoft
            : isOutline
              ? styles.arrowCircleOnOutline
              : styles.arrowCircleOnEmerald,
          { transform: [{ translateX: arrowTranslate }] },
        ]}
      >
        <ArrowRight
          size={compact ? 12 : 13.5}
          strokeWidth={2.3}
          color={
            isSoft
              ? COLORS.onAccent
              : isOutline
                ? COLORS.accentDeep
                : COLORS.accent
          }
        />
      </Animated.View>
      <Text
        style={[
          styles.btnText,
          compact && styles.btnTextCompact,
          isSoft
            ? styles.btnTextOnSoft
            : isOutline
              ? styles.btnTextOnOutline
              : styles.btnTextOnEmerald,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  btnBase: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    height: 42,
    paddingLeft: 7,
    paddingRight: 16,
    borderRadius: RADII.pill,
  },
  btnCompact: {
    height: 36,
    paddingLeft: 5,
    paddingRight: 13,
    gap: 7,
  },
  btnEmerald: {
    backgroundColor: COLORS.accent,
    borderWidth: 1,
    borderColor: COLORS.accent,
    ...SHADOWS.card,
  },
  btnSoft: {
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  btnOutline: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  btnDisabled: {
    opacity: 0.5,
  },
  arrowCircle: {
    width: 28,
    height: 28,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowCircleCompact: {
    width: 24,
    height: 24,
  },
  arrowCircleOnEmerald: {
    backgroundColor: COLORS.surface,
  },
  arrowCircleOnSoft: {
    backgroundColor: COLORS.accent,
  },
  arrowCircleOnOutline: {
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    backgroundColor: COLORS.accentSoft,
  },
  btnText: {
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  btnTextCompact: {
    fontSize: 11.5,
    letterSpacing: 0.3,
  },
  btnTextOnEmerald: {
    color: COLORS.onAccent,
  },
  btnTextOnSoft: {
    color: COLORS.accentDeep,
  },
  btnTextOnOutline: {
    color: COLORS.ink,
  },
});

export default PressableScale;
