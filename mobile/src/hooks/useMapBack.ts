import { useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';

// Mirror transient map layers in browser history without changing the page hash.
export function useMapBack(depth: number, back: () => void) {
  const handler = useRef(back);
  handler.current = back;
  const level = useRef(0);
  const syncing = useRef(false);
  useEffect(() => {
    if (Platform.OS !== 'web') {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!level.current) return false;
        handler.current();
        return true;
      });
      return () => sub.remove();
    }
    const pop = () => {
      if (syncing.current) { syncing.current = false; return; }
      if (!level.current) return;
      level.current--;
      handler.current();
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  useEffect(() => {
    const previous = level.current;
    level.current = depth;
    if (Platform.OS !== 'web') return;
    if (depth < previous && window.history.state?.digoLayer) {
      syncing.current = true;
      window.history.go(depth - previous);
    } else {
      for (let i = previous; i < depth; i++) {
        window.history.pushState({ digoLayer: i + 1 }, '');
      }
    }
  }, [depth]);
}
