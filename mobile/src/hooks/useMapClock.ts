import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { subscribeDemoState } from '../services/demoSimService';
import { resolveMapClock } from '../services/mapTiles';

export function useMapClock() {
  const [clock, setClock] = useState(() => resolveMapClock(null));
  useEffect(() => {
    let fixed: string | null = null;
    const sync = () => {
      const next = resolveMapClock(fixed);
      setClock(prev => prev.clockLabel === next.clockLabel && prev.fixed === next.fixed ? prev : next);
    };
    const unsubscribe = subscribeDemoState(state => {
      fixed = state.active ? state.simulated_time_hhmm : null;
      sync();
    });
    const timer = setInterval(sync, 30000);
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') sync();
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsubscribe();
      clearInterval(timer);
      appState.remove();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return clock;
}
