import React, { createContext, useContext, useEffect, useState } from 'react';
import type { SupportedLanguage, WalkingRouteResult } from '../types/heritage';
import { routeFor, tripInfo, tripLabel, type Place, type Point, type Preference } from '../services/trip';
import { Text } from './Typography';

export const TripContext = createContext<{
  origin: Point; preference: Preference; language: SupportedLanguage;
  change: (mode: Preference) => void; paused: boolean;
} | null>(null);

// Only request directions for mounted rows after scrolling settles.
const pending = new Set<() => Promise<unknown>>();
let running = 0;
function drain() {
  while (running < 2 && pending.size) {
    const next = pending.values().next().value!;
    pending.delete(next);
    running++;
    void next().finally(() => { running--; drain(); });
  }
}

export function TripText({ place, interactive = false, preview = true }: {
  place: Place; interactive?: boolean; preview?: boolean;
}) {
  const ctx = useContext(TripContext);
  const [result, setResult] = useState<{ key: string; route: WalkingRouteResult }>();
  const info = ctx && tripInfo(ctx.origin, place, ctx.preference);
  const key = info?.key;
  useEffect(() => {
    if (!ctx || !key || !preview || ctx.paused || !info || info.straight > 50000) return;
    let live = true;
    const job = async () => {
      try {
        const route = await routeFor(ctx.origin, place, ctx.preference);
        if (live) setResult({ key, route });
      } catch { /* Keep the labelled local estimate. */ }
    };
    const timer = setTimeout(() => { pending.add(job); drain(); }, 350);
    return () => { live = false; clearTimeout(timer); pending.delete(job); };
  }, [key, preview, ctx?.paused]);
  if (!ctx || !info) return null;
  const route = result?.key === key ? result?.route : undefined;
  const label = tripLabel(route?.totalDistanceMeters ?? info.meters,
    route?.estimatedDurationSeconds ?? info.seconds, info.mode, !route || !!route.approximate, ctx.language);
  if (!interactive) return <Text>{label}</Text>;
  return <Text accessibilityRole="button" accessibilityLabel={label + '. Đổi phương tiện'}
    onPress={event => {
      event.stopPropagation();
      const next = { auto: 'walking', walking: 'motorbike', motorbike: 'car', car: 'auto' } as const;
      ctx.change(next[ctx.preference]);
    }}>{label} ▾</Text>;
}
