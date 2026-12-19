import { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, Platform, type ViewStyle } from 'react-native';

export interface SheetDragGestureOptions {
  /** Bật/tắt cử chỉ kéo (ví dụ tắt ở dialog Desktop) */
  enabled?: boolean;
  onDrag?: (dy: number) => void;
  onSettle?: (dy: number, velocity: number) => void;
  /** Gọi khi người dùng trượt xuống vượt ngưỡng */
  onSwipeDown?: () => void;
  /** Gọi khi người dùng trượt lên vượt ngưỡng */
  onSwipeUp?: () => void;
  /** Gọi khi người dùng chạm nhẹ vào thanh gạt (không kéo) */
  onTap?: () => void;
  /** Cho phép trượt xuống theo tay (mặc định tự bật nếu có onSwipeDown) */
  allowDragDown?: boolean;
  /** Cho phép trượt lên theo tay (mặc định tự bật nếu có onSwipeUp) */
  allowDragUp?: boolean;
  /** Khi trượt xuống thành công, có trượt thẻ ra khỏi đáy màn hình trước khi gọi onSwipeDown không */
  dismissOnSwipeDown?: boolean;
  /** Quãng kéo tối thiểu (px) để kích hoạt (mặc định 44px) */
  threshold?: number;
  /** Vận tốc vẩy tối thiểu để kích hoạt nhanh (mặc định 0.42) */
  velocityThreshold?: number;
  /** Reset vị trí translateY về 0 mỗi khi giá trị này thay đổi */
  resetKey?: string | number | boolean;
}

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

type WebIframeSnapshot = {
  el: { style: { pointerEvents: string } };
  prevPointerEvents: string;
};

/**
 * Trên Web, khi kéo thanh gạt đi qua vùng bản đồ <iframe>, trình duyệt sẽ để <iframe>
 * nuốt mất mousemove/mouseup. Tạm tắt pointer-events trên iframe trong lúc kéo giúp
 * PanResponder theo sát con trỏ mượt 100% ở mọi hướng (lên & xuống).
 */
function disableWebIframesDuringDrag(): () => void {
  if (Platform.OS !== 'web') return () => {};
  const doc = (
    globalThis as unknown as {
      document?: {
        querySelectorAll?: (sel: string) => ArrayLike<{
          style: { pointerEvents: string };
        }>;
        body?: { style?: { cursor?: string; userSelect?: string } };
      };
    }
  ).document;
  if (!doc?.querySelectorAll) return () => {};

  const snapshots: WebIframeSnapshot[] = [];
  const iframes = doc.querySelectorAll('iframe');
  for (let i = 0; i < iframes.length; i += 1) {
    const el = iframes[i];
    if (el?.style) {
      snapshots.push({ el, prevPointerEvents: el.style.pointerEvents || '' });
      el.style.pointerEvents = 'none';
    }
  }

  const prevCursor = doc.body?.style?.cursor ?? '';
  const prevSelect = doc.body?.style?.userSelect ?? '';
  if (doc.body?.style) {
    doc.body.style.cursor = 'grabbing';
    doc.body.style.userSelect = 'none';
  }

  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    for (const item of snapshots) {
      item.el.style.pointerEvents = item.prevPointerEvents;
    }
    if (doc.body?.style) {
      doc.body.style.cursor = prevCursor;
      doc.body.style.userSelect = prevSelect;
    }
  };
}

export function useSheetDragGesture(options: SheetDragGestureOptions) {
  const {
    enabled = true,
    onSwipeDown,
    onSwipeUp,
    onTap,
    allowDragDown = Boolean(onSwipeDown),
    allowDragUp = Boolean(onSwipeUp),
    dismissOnSwipeDown = true,
    threshold = 44,
    velocityThreshold = 0.42,
    resetKey,
  } = options;

  const callbacks = useRef(options);
  callbacks.current = options;
  const translateY = useRef(new Animated.Value(0)).current;
  const restoreWebDragRef = useRef<(() => void) | null>(null);

  const restoreWebDrag = () => {
    if (restoreWebDragRef.current) {
      restoreWebDragRef.current();
      restoreWebDragRef.current = null;
    }
  };

  const latestRef = useRef({
    enabled,
    onSwipeDown,
    onSwipeUp,
    onTap,
    allowDragDown,
    allowDragUp,
    dismissOnSwipeDown,
    threshold,
    velocityThreshold,
  });

  latestRef.current = {
    enabled,
    onSwipeDown,
    onSwipeUp,
    onTap,
    allowDragDown,
    allowDragUp,
    dismissOnSwipeDown,
    threshold,
    velocityThreshold,
  };

  useEffect(() => {
    translateY.stopAnimation();
    translateY.setValue(0);
    restoreWebDrag();
  }, [resetKey, enabled, translateY]);

  useEffect(() => {
    return () => {
      restoreWebDrag();
    };
  }, []);

  const springBack = () => {
    Animated.spring(translateY, {
      toValue: 0,
      tension: 130,
      friction: 15,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => latestRef.current.enabled,
        onMoveShouldSetPanResponder: (_, g) =>
          latestRef.current.enabled &&
          Math.abs(g.dy) > 4 &&
          Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          restoreWebDrag();
          restoreWebDragRef.current = disableWebIframesDuringDrag();
        },
        onPanResponderMove: (_, g) => {
          const cfg = latestRef.current;
          if (!cfg.enabled) return;

          if (callbacks.current.onDrag) {
            callbacks.current.onDrag(g.dy);
            return;
          }
          if (g.dy > 0) {
            const next = cfg.allowDragDown
              ? Math.min(280, g.dy)
              : Math.min(20, g.dy * 0.16);
            translateY.setValue(next);
          } else if (g.dy < 0) {
            const next = cfg.allowDragUp
              ? Math.max(-96, g.dy * 0.58)
              : Math.max(-18, g.dy * 0.14);
            translateY.setValue(next);
          }
        },
        onPanResponderRelease: (_, g) => {
          restoreWebDrag();
          const cfg = latestRef.current;
          if (!cfg.enabled) return;

          // Chạm nhẹ (không kéo) -> gọi onTap
          if (Math.abs(g.dy) < 6 && Math.abs(g.dx) < 6) {
            translateY.setValue(0);
            cfg.onTap?.();
            return;
          }

          if (callbacks.current.onSettle) {
            callbacks.current.onSettle(g.dy, g.vy);
            return;
          }
          // Trượt xuống vượt ngưỡng hoặc vẩy nhanh xuống
          if (
            cfg.allowDragDown &&
            cfg.onSwipeDown &&
            (g.dy > cfg.threshold ||
              (g.dy > 16 && g.vy > cfg.velocityThreshold))
          ) {
            if (cfg.dismissOnSwipeDown) {
              Animated.timing(translateY, {
                toValue: 240,
                duration: 145,
                useNativeDriver: USE_NATIVE_DRIVER,
              }).start(() => {
                cfg.onSwipeDown?.();
                translateY.setValue(0);
              });
            } else {
              springBack();
              cfg.onSwipeDown();
            }
            return;
          }

          // Trượt lên vượt ngưỡng hoặc vẩy nhanh lên
          if (
            cfg.allowDragUp &&
            cfg.onSwipeUp &&
            (g.dy < -cfg.threshold ||
              (g.dy < -16 && g.vy < -cfg.velocityThreshold))
          ) {
            springBack();
            cfg.onSwipeUp();
            return;
          }

          // Chưa đủ ngưỡng -> đàn hồi trả về chỗ cũ
          springBack();
        },
        onPanResponderTerminate: () => {
          callbacks.current.onSettle?.(0, 0);
          restoreWebDrag();
          springBack();
        },
      }),
    [translateY]
  );

  const animatedSheetStyle = useMemo(
    () => ({
      transform: [{ translateY }],
    }),
    [translateY]
  );

  const grabberWebStyle = useMemo<ViewStyle>(
    () =>
      Platform.OS === 'web'
        ? ({
            cursor: 'grab',
            touchAction: 'none',
            userSelect: 'none',
          } as unknown as ViewStyle)
        : {},
    []
  );

  return {
    panHandlers: panResponder.panHandlers,
    animatedSheetStyle,
    grabberWebStyle,
  };
}
