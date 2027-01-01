"""Multi-objective Pareto dominance filtering for mid-trip replanning alternatives."""

from __future__ import annotations

from typing import Any


def filter_pareto_alternatives(
    recommended_plan: dict[str, Any],
    alternatives: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Multi-objective Pareto dominance filter on (sites↑, total_duration↓, travel_min↓, cost↓).

    Always preserves qualitatively distinct strategy families (`shift_schedule_next_day`,
    `upgrade_transport_to_car`, `cross_day_weather_swap`) while pruning strictly dominated
    or duplicate alternatives.
    """
    distinct_strategies = {
        "shift_schedule_next_day",
        "upgrade_transport_to_car",
        "cross_day_weather_swap",
    }

    def _metrics(plan: dict[str, Any]) -> tuple[int, int, int, int, tuple[str, ...]]:
        sm = plan.get("summary") or {}
        sites_cnt = int(sm.get("total_sites", 0))
        cost_vnd = int(sm.get("estimated_total_vnd", 0))
        days = plan.get("days") or []
        travel_m = sum(int(d.get("total_travel_minutes", 0)) for d in days)
        visit_m = sum(int(d.get("total_visit_minutes", 0)) for d in days)
        ids = tuple(
            str(it.get("site_id"))
            for d in days
            for it in (d.get("timeline") or [])
            if it.get("item_type") == "site" and it.get("site_id")
        )
        return sites_cnt, travel_m + visit_m, travel_m, cost_vnd, ids

    rec_s, rec_dur, rec_t, rec_c, rec_ids = _metrics(recommended_plan)
    kept: list[dict[str, Any]] = []
    kept_metrics: list[tuple[str, int, int, int, int, tuple[str, ...]]] = []

    for alt in alternatives:
        sid = str(alt.get("strategy_id") or "")
        s, dur, t, c, ids = _metrics(alt.get("plan") or {})
        if sid not in distinct_strategies:
            if (
                s <= rec_s
                and dur >= rec_dur
                and t >= rec_t
                and c >= rec_c
                and (s < rec_s or dur > rec_dur or t > rec_t or c > rec_c)
            ):
                continue
            dominated = any(
                (
                    ks >= s
                    and kdur <= dur
                    and kt <= t
                    and kc <= c
                    and (ks > s or kdur < dur or kt < t or kc < c or kids == ids)
                )
                for ksid, ks, kdur, kt, kc, kids in kept_metrics
                if ksid not in distinct_strategies
            )
            if dominated:
                continue
        kept.append(alt)
        kept_metrics.append((sid, s, dur, t, c, ids))
    return kept
