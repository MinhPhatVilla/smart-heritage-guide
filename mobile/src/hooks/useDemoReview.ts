import { useEffect, useState } from 'react';
import { apiRequest } from '../services/apiClient';
import { DemoSimState, subscribeDemoState } from '../services/demoSimService';
import { mapBackendPlan } from '../services/itineraryPlanner';
import type { MultiDayItineraryResponse } from '../types/itinerary';

export interface DemoStop {
  site_id: string | null;
  restaurant_id: string | null;
  title: string;
  day: number;
  shift?: number;
  arrival: string;
  departure: string;
  completed: boolean;
}

export interface DemoReview {
  id: string;
  version: number;
  token: string;
  label: string;
  variables: { planned_anchor: string; current_time_sim: string; delta_t_min: number; clock_adjusted?: boolean };
  triggers: Array<{ title: string; detail: string }>;
  day: number;
  completed: string[];
  before: DemoStop[];
  applied: boolean;
  options: Array<{ id: string; label: string; timeline: DemoStop[] }>;
  history: Array<{ id: string; strategy: string; at: string; actor: string }>;
  plan: MultiDayItineraryResponse | null;
}

type ApiReview = Omit<DemoReview, 'plan'> & { plan: Record<string, unknown> | null };

function decode(review: ApiReview): DemoReview {
  return { ...review, plan: review.plan ? mapBackendPlan(review.plan) : null };
}

export function useDemoReview(id: string | undefined) {
  const [review, setReview] = useState<DemoReview | null>(null);
  const [scenario, setScenario] = useState<DemoSimState | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    setReview(null);
    setScenario(null);
    setError('');
    if (!id) return;
    let generation = 0;
    const unsubscribe = subscribeDemoState(state => {
      const current = ++generation;
      setError('');
      if (!state.active || state.target_itinerary_id !== id) {
        setReview(null);
        setScenario(null);
        return;
      }
      setScenario(state);
      void apiRequest<ApiReview>('/api/v1/demo/review', {
        query: { itinerary_id: id }, timeoutMs: 20000, skipAuth: true,
      }).then(res => {
        if (current !== generation) return;
        if (!res.ok) {
          setError('Chưa đồng bộ được đề xuất. Hãy thử lại.');
          return;
        }
        if (res.data.version === state.version) setReview(decode(res.data));
      });
    });
    return () => { generation++; unsubscribe(); };
  }, [id, retry]);

  async function submit(strategyId: string | null, stopId?: string, time?: string) {
    if (pending || !id) return;
    if (strategyId && (!review || !scenario)) return;
    if (review && (review.id !== id || review.version !== scenario?.version)) return;
    setPending(true);
    setError('');
    try {
      const body = strategyId && review ? {
        itinerary_id: id, token: review.token, version: review.version, strategy_id: strategyId, actor: 'phone',
      } : {
        itinerary_id: id, token: review?.token, version: review?.version, site_id: stopId, time,
      };
      const res = await apiRequest<ApiReview | DemoSimState>('/api/v1/demo/' + (strategyId ? 'apply' : 'complete'), {
        method: 'POST', body, skipAuth: true, timeoutMs: 15000,
      });
      if (!res.ok) {
        setError(res.status === 422 ? 'Kiểm tra giờ rời điểm hoặc chọn phương án khác.' : 'Đề xuất đã thay đổi hoặc mất kết nối. Hãy đồng bộ lại.');
      } else if ('plan' in res.data) {
        const updated = decode(res.data);
        setReview(prev => prev?.id === id && prev.version <= updated.version ? updated : prev);
        setScenario(prev => prev && prev.version < updated.version ? { ...prev, version: updated.version } : prev);
      } else {
        setScenario(res.data);
      }
    } finally {
      setPending(false);
    }
  }

  async function swapStop(
    dropSiteId: string | null,
    addSiteId: string | null,
    dropSiteName?: string,
    addSiteName?: string
  ) {
    if (pending || !id) return;
    if (!dropSiteId && !addSiteId) return;
    setPending(true);
    setError('');
    try {
      const res = await apiRequest<DemoSimState>('/api/v1/demo/swap', {
        method: 'POST',
        body: {
          itinerary_id: id,
          token: review?.token,
          version: review?.version,
          drop_site_id: dropSiteId,
          add_site_id: addSiteId,
          drop_site_name: dropSiteName,
          add_site_name: addSiteName,
        },
        skipAuth: true,
        timeoutMs: 15000,
      });
      if (!res.ok) {
        setError('Không thể đổi điểm mô phỏng. Hãy đồng bộ lại.');
      } else {
        setScenario(res.data);
      }
    } finally {
      setPending(false);
    }
  }

  return {
    review: review?.id === id ? review : null,
    loading: pending || (!!scenario && !error && review?.version !== scenario.version),
    error, retry: () => setRetry(n => n + 1), submit, swapStop,
  };
}
