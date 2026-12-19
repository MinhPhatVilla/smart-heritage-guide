"""Smart AI Router (`/api/v1/ai/*`) exposing the 3 Intelligent System Pillars & Dual-Engine TTS.

Endpoints:
  - POST /api/v1/ai/recommendations   — Explainable Context-Aware Site & Food Ranking
  - POST /api/v1/ai/tour-plan         — Time-Constrained 2-Opt Walking Tour + Meal Stop Planner
  - POST /api/v1/ai/chat              — Multilingual Hybrid RAG Assistant (5 languages + fallback)
  - POST /api/v1/ai/vision/identify   — Gemini Vision Landmark Recognition + GPS Fallback
  - GET  /api/v1/ai/tts/voices        — Curated & 140+ Dynamic Neural + Offline ONNX Voice Catalog
  - POST /api/v1/ai/tts               — Zero-Disk RAM Streaming TTS (140+ Neural + Offline ONNX)
  - GET  /api/v1/ai/tts               — Direct Audio Stream URL for Native/Web Players
"""

from __future__ import annotations

import io
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_optional_user
from app.models.entities import HeritageSite, Profile, Restaurant, VisitedJourney
from app.schemas.dto import (
    AiChatRequest,
    AiChatResponse,
    ItineraryReplanRequest,
    ItineraryReplanResponse,
    MultiDayItineraryRequest,
    MultiDayItineraryResponse,
    RecommendationRequest,
    RecommendationResponse,
    TourPlanRequest,
    TourPlanResponse,
    TtsProviderMode,
    TtsSynthesizeRequest,
    VisionIdentifyRequest,
    VisionIdentifyResponse,
)
from app.services.itinerary_planner import (
    plan_multi_day_itinerary,
    replan_multi_day_itinerary,
)
from app.services.map_hazards_service import list_active_hazards
from app.services.rag_service import answer_heritage_question
from app.services.recommendation_service import get_recommendations, plan_walking_tour
from app.services.tts_service import (
    get_tts_voices_catalog,
    synthesize_speech_stream,
)
from app.services.vision_service import identify_site_from_request

router = APIRouter(prefix="/ai", tags=["Smart AI"])


@router.post(
    "/recommendations",
    response_model=RecommendationResponse,
    summary="Gợi ý di tích & quán ăn theo ngữ cảnh (Explainable Context-Aware Scoring)",
)
async def ai_recommendations(
    payload: RecommendationRequest,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[Profile] = Depends(get_optional_user),
) -> RecommendationResponse:
    """Rank heritage sites using the 5-factor explainable scoring model S(i) and return localized reasons."""
    return await get_recommendations(db, payload, user=current_user)


@router.post(
    "/tour-plan",
    response_model=TourPlanResponse,
    summary="Lập lịch trình đi bộ tối ưu nhiều điểm (Nearest-Neighbor + 2-Opt + Điểm dừng ẩm thực)",
)
async def ai_tour_plan(
    payload: TourPlanRequest,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[Profile] = Depends(get_optional_user),
) -> TourPlanResponse:
    """Build a time-constrained 2-Opt optimized walking itinerary with optional automatic meal stop."""
    return await plan_walking_tour(db, payload, user=current_user)


@router.post(
    "/itinerary/plan",
    response_model=MultiDayItineraryResponse,
    summary="Lập lịch trình du lịch đa ngày thông minh (TOPTW + ILS + Ẩm thực + Né ngập/kẹt xe)",
)
async def ai_multi_day_itinerary_plan(
    payload: MultiDayItineraryRequest,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[Profile] = Depends(get_optional_user),
) -> MultiDayItineraryResponse:
    """Build a 1–7 day context-aware itinerary with hierarchical geo-zones, meal anchoring & hazard avoidance."""
    stmt = select(HeritageSite)
    if hasattr(HeritageSite, "is_deleted"):
        stmt = stmt.where(HeritageSite.is_deleted.is_(False))
    sites = list((await db.execute(stmt)).scalars().all())
    restaurants = list((await db.execute(select(Restaurant))).scalars().all())

    visited_ids: list[str] = []
    if current_user is not None:
        rows = (
            await db.execute(
                select(VisitedJourney.site_id).where(VisitedJourney.user_id == current_user.id)
            )
        ).scalars().all()
        visited_ids = [str(sid) for sid in rows if sid]

    day0_weather = payload.weather_by_day[0] if payload.weather_by_day else "clear"
    hazards, _, _ = await list_active_hazards(
        db,
        zone_path=None if payload.zone_path == "auto" else payload.zone_path,
        weather_condition=day0_weather if day0_weather in ("rain", "storm") else None,
        live_sync=payload.live_hazard_sync,
    )

    result = plan_multi_day_itinerary(
        sites,
        restaurants,
        num_days=payload.num_days,
        zone_path=payload.zone_path,
        start_lat=payload.start_lat,
        start_lng=payload.start_lng,
        transport_mode=payload.transport_mode,
        pace=payload.pace,
        preferred_tags=payload.preferred_tags,
        day_start_time=payload.day_start_time,
        day_end_time=payload.day_end_time,
        budget_vnd=payload.budget_vnd,
        include_meals=payload.include_meals,
        weather_by_day=payload.weather_by_day,
        exclude_visited=payload.exclude_visited,
        visited_site_ids=visited_ids,
        allow_island_transfer=payload.allow_island_transfer,
        must_include_site_ids=payload.must_include_site_ids,
        excluded_site_ids=payload.excluded_site_ids,
        active_hazards=hazards,
        traffic_delay_factor=payload.traffic_delay_factor,
        language=payload.language,
    )
    return MultiDayItineraryResponse(**result)


@router.post(
    "/itinerary/replan",
    response_model=ItineraryReplanResponse,
    summary="Tái lập lịch trình giữa hành trình & ứng phó biến động realtime (Mưa/Nắng/Bão/Kẹt xe/Ngập)",
)
async def ai_multi_day_itinerary_replan(
    payload: ItineraryReplanRequest,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[Profile] = Depends(get_optional_user),
) -> ItineraryReplanResponse:
    """Re-optimize strictly the remaining horizon while preserving completed stops & proposing Before/After diffs."""
    _ = current_user
    stmt = select(HeritageSite)
    if hasattr(HeritageSite, "is_deleted"):
        stmt = stmt.where(HeritageSite.is_deleted.is_(False))
    sites = list((await db.execute(stmt)).scalars().all())
    restaurants = list((await db.execute(select(Restaurant))).scalars().all())

    live_today = (
        payload.live_weather_by_day[payload.current_day_index - 1]
        if payload.current_day_index - 1 < len(payload.live_weather_by_day)
        else "clear"
    )
    inferred_rain_mm = (
        25.0
        if live_today == "storm"
        else (14.0 if live_today == "rain" and payload.precipitation_prob >= 80 else None)
    )
    hazards, _, _ = await list_active_hazards(
        db,
        zone_path=None if payload.zone_path == "auto" else payload.zone_path,
        weather_condition=live_today if live_today in ("rain", "storm") else None,
        rain_mm=inferred_rain_mm,
        precipitation_prob=payload.precipitation_prob if payload.precipitation_prob >= 75 else None,
        wind_kmh=payload.wind_kmh if payload.wind_kmh >= 45 else None,
        live_sync=payload.live_hazard_sync,
    )

    result = replan_multi_day_itinerary(
        sites,
        restaurants,
        itinerary_id=payload.itinerary_id,
        zone_path=payload.zone_path,
        num_days=payload.num_days,
        current_day_index=payload.current_day_index,
        current_time=payload.current_time,
        current_lat=payload.current_lat,
        current_lng=payload.current_lng,
        transport_mode=payload.transport_mode,
        pace=payload.pace,
        preferred_tags=payload.preferred_tags,
        day_start_time=payload.day_start_time,
        day_end_time=payload.day_end_time,
        budget_vnd=payload.budget_vnd,
        include_meals=payload.include_meals,
        completed_site_ids=payload.completed_site_ids,
        locked_site_ids=payload.locked_site_ids,
        dropped_site_ids=payload.dropped_site_ids,
        force_add_site_ids=payload.force_add_site_ids,
        planned_weather_by_day=payload.planned_weather_by_day,
        live_weather_by_day=payload.live_weather_by_day,
        precipitation_prob=payload.precipitation_prob,
        wind_kmh=payload.wind_kmh,
        feels_like_c=payload.feels_like_c,
        traffic_delay_factor=payload.traffic_delay_factor,
        active_hazards=hazards,
        original_remaining_site_ids=payload.original_remaining_site_ids,
        original_indoor_ratio=payload.original_indoor_ratio,
        planned_current_time=payload.planned_current_time,
        previous_severity=payload.previous_severity,
        language=payload.language,
    )
    return ItineraryReplanResponse(**result)


@router.post(
    "/chat",
    response_model=AiChatResponse,
    summary="Trợ lý AI Hướng dẫn viên RAG đa ngôn ngữ (VI/EN/FR/ZH/JA)",
)
async def ai_chat(
    payload: AiChatRequest,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[Profile] = Depends(get_optional_user),
) -> AiChatResponse:
    """Answer heritage & culinary questions using RAG with Vietnamese Ollama, Gemini or catalog fallback."""
    _ = current_user  # Available for future personalization; Guests are fully supported
    return await answer_heritage_question(db, payload)


@router.post(
    "/vision/identify",
    response_model=VisionIdentifyResponse,
    summary="Nhận diện di tích qua ảnh Camera (Gemini Vision + GPS Fallback)",
)
async def ai_vision_identify(
    payload: VisionIdentifyRequest,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[Profile] = Depends(get_optional_user),
) -> VisionIdentifyResponse:
    """Identify a heritage landmark from a base64 photo, pre-filtering Top-8 nearest sites via GPS."""
    _ = current_user
    try:
        return await identify_site_from_request(db, payload)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.get(
    "/tts/voices",
    summary="Danh mục giọng đọc TTS (5 ngôn ngữ chuẩn · 140+ ngôn ngữ động · Offline ONNX)",
)
async def ai_tts_voices(
    all_languages: bool = Query(
        default=False,
        description="Bật true để trả về toàn bộ 140+ ngôn ngữ Neural và danh mục model offline sherpa-onnx",
    ),
) -> dict[str, Any]:
    """Return curated voices or the full 140+ dynamic languages + offline sherpa-onnx catalog."""
    return await get_tts_voices_catalog(include_all_languages=all_languages)


@router.post(
    "/tts",
    summary="Stream âm thanh thuyết minh trực tiếp trong RAM (0 file đĩa · 140+ ngôn ngữ & Offline ONNX)",
    responses={
        200: {
            "content": {
                "audio/mpeg": {},
                "audio/wav": {},
            }
        }
    },
)
async def ai_tts_post(payload: TtsSynthesizeRequest) -> StreamingResponse:
    """Stream natural speech directly from RAM with zero disk files (auto / neural / offline ONNX)."""
    try:
        result = await synthesize_speech_stream(
            text=payload.text,
            language=payload.language,
            gender=payload.voice_gender,
            provider=payload.provider,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    return StreamingResponse(
        io.BytesIO(result.audio_bytes),
        media_type=result.media_type,
        headers={
            "Cache-Control": "public, max-age=3600",
            "Content-Length": str(len(result.audio_bytes)),
            "X-TTS-Provider": result.provider,
            "X-TTS-Voice": result.voice_id,
            "X-TTS-Cache": "hit" if result.cache_hit else "miss",
            "X-TTS-Disk-Files": "0",
        },
    )


@router.get(
    "/tts",
    summary="Stream trực tiếp âm thanh thuyết minh qua URL (cho Native Audio & Web)",
    responses={
        200: {
            "content": {
                "audio/mpeg": {},
                "audio/wav": {},
            }
        }
    },
)
async def ai_tts_get(
    text: str = Query(..., min_length=1, max_length=4000),
    language: str = Query(default="vi", min_length=2, max_length=16),
    voice_gender: Literal["female", "male"] = Query(default="female"),
    provider: TtsProviderMode = Query(default="auto"),
) -> StreamingResponse:
    """GET variant allowing direct audio player URL streaming on iOS/Android/Web."""
    return await ai_tts_post(
        TtsSynthesizeRequest(
            text=text,
            language=language,
            voice_gender=voice_gender,
            provider=provider,
        )
    )
