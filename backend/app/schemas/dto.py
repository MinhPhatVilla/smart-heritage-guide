"""Pydantic v2 DTO definitions shared across all FastAPI routers and services."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field

SupportedLanguage = Literal["vi", "en", "fr", "zh", "ja"]
HeritageCategory = Literal["imperial", "temple", "museum", "monument", "ancient_town"]
MealSlot = Literal["breakfast", "lunch", "dinner", "cafe"]
VerificationStatus = Literal["verified", "simulated", "flagged"]
UserRole = Literal["user", "editor", "admin"]
TravelMode = Literal["walking", "motorbike", "car"]


class ORMBase(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)


# ---------------------------------------------------------------------------
# System / Health
# ---------------------------------------------------------------------------
class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    app_name: str
    version: str
    environment: str
    database: dict[str, Any]
    services: dict[str, Any]
    timestamp: datetime


# ---------------------------------------------------------------------------
# Auth & Profile
# ---------------------------------------------------------------------------
class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6, max_length=128)
    display_name: str = Field(default="Khách Du Lịch", min_length=1, max_length=128)
    preferred_language: SupportedLanguage = "vi"
    preferred_categories: list[HeritageCategory] = Field(default_factory=list)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)


class ProfileUpdateRequest(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    avatar_url: Optional[str] = Field(default=None, max_length=1000)
    preferred_language: Optional[SupportedLanguage] = None
    preferred_categories: Optional[list[HeritageCategory]] = None


class ProfileOut(ORMBase):
    id: str
    email: Optional[str] = None
    display_name: str
    avatar_url: Optional[str] = None
    role: str = "user"
    preferred_language: str = "vi"
    preferred_categories: list[str] = Field(default_factory=list)
    total_verified_walking_seconds: int = 0
    total_verified_walking_meters: int = 0
    verified_sites_count: int = 0
    created_at: datetime


class AuthTokenResponse(BaseModel):
    access_token: str
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    expires_in: int
    auth_provider: Literal["supabase", "local"] = "local"
    profile: ProfileOut


class RefreshTokenRequest(BaseModel):
    refresh_token: Optional[str] = Field(default=None, max_length=4096)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=6, max_length=128)


class ChangePasswordResponse(BaseModel):
    updated: bool = True
    message: str


# ---------------------------------------------------------------------------
# Heritage Sites & Nearby Restaurants
# ---------------------------------------------------------------------------
class RestaurantOut(ORMBase):
    id: str
    site_id: str
    name: str
    cuisine: str
    specialty_dishes: list[str] = Field(default_factory=list)
    rating: float
    review_count: int
    price_range: str
    lat: float
    lng: float
    address: str
    open_hours: str
    meal_slots: list[str] = Field(default_factory=list)
    image_url: str
    distance_meters: Optional[float] = None


class RestaurantCreateRequest(BaseModel):
    id: Optional[str] = Field(default=None, max_length=128)
    site_id: str = Field(..., min_length=1, max_length=128)
    name: str = Field(..., min_length=1, max_length=255)
    cuisine: str = Field(default="Ẩm thực Sài Gòn", max_length=255)
    specialty_dishes: list[str] = Field(default_factory=list)
    rating: float = Field(default=4.5, ge=0.0, le=5.0)
    review_count: int = Field(default=0, ge=0)
    price_range: str = Field(default="35.000đ – 120.000đ", max_length=128)
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    address: str = Field(default="", max_length=500)
    open_hours: str = Field(default="07:00 – 21:00", max_length=128)
    meal_slots: list[MealSlot] = Field(default_factory=lambda: ["lunch", "dinner"])
    image_url: str = ""


class RestaurantUpdateRequest(BaseModel):
    site_id: Optional[str] = Field(default=None, max_length=128)
    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    cuisine: Optional[str] = Field(default=None, max_length=255)
    specialty_dishes: Optional[list[str]] = None
    rating: Optional[float] = Field(default=None, ge=0.0, le=5.0)
    review_count: Optional[int] = Field(default=None, ge=0)
    price_range: Optional[str] = Field(default=None, max_length=128)
    lat: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    lng: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    address: Optional[str] = Field(default=None, max_length=500)
    open_hours: Optional[str] = Field(default=None, max_length=128)
    meal_slots: Optional[list[MealSlot]] = None
    image_url: Optional[str] = None


class HeritageSiteOut(ORMBase):
    id: str
    city: str
    district: Optional[str] = None
    lat: float
    lng: float
    category: str
    unesco_recognized: bool = False
    national_special_monument: bool = False
    rating: float
    review_count: int
    ticket_price: str
    address: Optional[str] = None
    cover_image: str
    recommended_visit_minutes: int = 45
    translations: dict[str, Any] = Field(default_factory=dict)
    media_gallery: list[dict[str, Any]] = Field(default_factory=list)
    nearby_restaurants: list[RestaurantOut] = Field(default_factory=list)
    distance_meters: Optional[float] = None
    updated_at: Optional[datetime] = None


class HeritageSiteListResponse(BaseModel):
    total: int
    items: list[HeritageSiteOut]
    deleted_ids: list[str] = Field(default_factory=list)


class SiteReviewPhotoOut(ORMBase):
    id: str
    public_url: str
    caption: str = ""
    taken_at: datetime


class SiteReviewOut(ORMBase):
    id: str
    site_id: str
    user_id: str
    author_name: str
    author_avatar_url: Optional[str] = None
    rating: int = Field(default=5, ge=1, le=5)
    comment: str = ""
    visited_at: datetime
    verification_status: VerificationStatus = "verified"
    photos: list[SiteReviewPhotoOut] = Field(default_factory=list)


class SiteReviewsResponse(BaseModel):
    site_id: str
    average_rating: float
    total_reviews: int
    items: list[SiteReviewOut] = Field(default_factory=list)


class HeritageSiteCreateRequest(BaseModel):
    id: str = Field(..., min_length=2, max_length=128)
    city: str = Field(..., min_length=1, max_length=128)
    district: Optional[str] = Field(default=None, max_length=128)
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    category: HeritageCategory
    unesco_recognized: bool = False
    national_special_monument: bool = False
    rating: float = Field(default=4.6, ge=0.0, le=5.0)
    review_count: int = Field(default=0, ge=0)
    ticket_price: str = Field(default="Miễn phí tham quan", max_length=255)
    address: Optional[str] = Field(default=None, max_length=500)
    cover_image: str = ""
    recommended_visit_minutes: int = Field(default=45, ge=10, le=300)
    translations: dict[str, Any] = Field(default_factory=dict)
    media_gallery: list[dict[str, Any]] = Field(default_factory=list)


class HeritageSiteUpdateRequest(BaseModel):
    city: Optional[str] = Field(default=None, max_length=128)
    district: Optional[str] = Field(default=None, max_length=128)
    lat: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    lng: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    category: Optional[HeritageCategory] = None
    unesco_recognized: Optional[bool] = None
    national_special_monument: Optional[bool] = None
    rating: Optional[float] = Field(default=None, ge=0.0, le=5.0)
    review_count: Optional[int] = Field(default=None, ge=0)
    ticket_price: Optional[str] = Field(default=None, max_length=255)
    address: Optional[str] = Field(default=None, max_length=500)
    cover_image: Optional[str] = None
    recommended_visit_minutes: Optional[int] = Field(default=None, ge=10, le=300)
    translations: Optional[dict[str, Any]] = None
    media_gallery: Optional[list[dict[str, Any]]] = None


class LocalizedSiteContentDTO(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    shortSummary: str = Field(default="", max_length=4000)
    historicalEra: str = Field(default="", max_length=255)
    openingHours: str = Field(default="", max_length=255)
    architecturalHighlights: list[str] = Field(default_factory=list)
    audioScript: list[str] = Field(default_factory=list)


class AdminTranslateSiteRequest(BaseModel):
    source_language: SupportedLanguage = "vi"
    target_languages: list[SupportedLanguage] = Field(default_factory=list)
    source_content: LocalizedSiteContentDTO
    city: str = Field(default="TP. Hồ Chí Minh", max_length=255)
    address: str = Field(default="", max_length=500)


class AdminTranslateSiteResponse(BaseModel):
    source_language: SupportedLanguage
    translations: dict[SupportedLanguage, LocalizedSiteContentDTO] = Field(default_factory=dict)
    mode: Literal["gemini", "fallback"] = "fallback"
    note: str = ""


# ---------------------------------------------------------------------------
# Smart AI Pillar 1: Explainable Recommendations & 2-Opt Walking Tour Planner
# ---------------------------------------------------------------------------
VenueType = Literal["indoor", "outdoor", "mixed"]
WeatherSeverity = Literal["normal", "rain_caution", "severe_storm"]


class WeatherContextDTO(BaseModel):
    temperature_c: float = 30.0
    apparent_temperature_c: float = 32.0
    humidity_percent: float = 70.0
    rain_probability_percent: float = 15.0
    next_3h_rain_max_percent: float = 15.0
    condition_kind: str = "partly_cloudy"
    condition_label: str = "Ít mây · Nắng nhẹ"
    indoor_preferred: bool = False
    uv_index: Optional[float] = None
    wind_speed_kmh: Optional[float] = None
    precipitation_mm: Optional[float] = None
    severity: Optional[WeatherSeverity] = None


class RecommendationRequest(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    language: SupportedLanguage = "vi"
    preferred_categories: list[HeritageCategory] = Field(default_factory=list)
    visited_site_ids: list[str] = Field(default_factory=list)
    max_results: int = Field(default=6, ge=1, le=50)
    current_hour: Optional[int] = Field(default=None, ge=0, le=23)
    radius_m: Optional[float] = Field(default=None, ge=100.0)
    weather_context: Optional[WeatherContextDTO] = None


class ScoreBreakdown(BaseModel):
    distance_score: float
    novelty_score: float
    category_score: float
    similarity_score: float = 0.0
    rating_score: float
    status_score: float
    weather_score: float = 0.9


class RecommendedSiteItem(BaseModel):
    site_id: str
    site_name: str
    city: str
    district: Optional[str] = None
    category: str
    venue_type: VenueType = "mixed"
    lat: float
    lng: float
    cover_image: str = ""
    rating: float
    review_count: int
    distance_meters: float
    estimated_walk_minutes: int
    recommended_visit_minutes: int
    score: float
    score_breakdown: ScoreBreakdown
    reasons: list[str] = Field(default_factory=list)
    nearest_restaurant: Optional[RestaurantOut] = None


class RecommendationResponse(BaseModel):
    items: list[RecommendedSiteItem]
    recommended_restaurants: list[RestaurantOut] = Field(default_factory=list)
    context_summary: str
    weather_adapted: bool = False
    weather_severity: WeatherSeverity = "normal"
    weather_advisory: Optional[str] = None


class TourPlanRequest(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    available_minutes: int = Field(default=120, ge=30, le=720)
    start_hour: int = Field(default=9, ge=0, le=23)
    preferred_categories: list[HeritageCategory] = Field(default_factory=list)
    visited_site_ids: list[str] = Field(default_factory=list)
    include_meal_stop: bool = True
    language: SupportedLanguage = "vi"
    max_stops: int = Field(default=5, ge=1, le=10)
    travel_mode: TravelMode = "walking"
    target_date: Optional[str] = None
    weather_context: Optional[WeatherContextDTO] = None


class TourStopItem(BaseModel):
    order: int
    stop_type: Literal["heritage", "meal"]
    site_id: str
    name: str
    category: str
    venue_type: VenueType = "mixed"
    lat: float
    lng: float
    cover_image: str = ""
    arrival_time: str
    departure_time: str
    stay_minutes: int
    walk_from_prev_meters: float
    walk_from_prev_minutes: int
    score: float = 0.0
    reasons: list[str] = Field(default_factory=list)
    meal_slot: Optional[str] = None
    specialty_dishes: list[str] = Field(default_factory=list)


class TourPlanResponse(BaseModel):
    stops: list[TourStopItem]
    total_sites: int
    total_walking_meters: float
    total_walking_minutes: int
    total_visit_minutes: int
    total_duration_minutes: int
    distance_saved_meters: float
    initial_distance_meters: float
    optimized_distance_meters: float
    optimization_method: str = "nearest_neighbor_2opt"
    route_polyline: list[list[float]] = Field(default_factory=list)
    meal_stop_included: bool = False
    travel_mode: TravelMode = "walking"
    target_date: Optional[str] = None
    weather_adapted: bool = False
    weather_severity: WeatherSeverity = "normal"
    weather_advisory: Optional[str] = None
    summary: str


# ---------------------------------------------------------------------------
# Smart AI Pillar 2: Multilingual RAG Heritage Chatbot
# ---------------------------------------------------------------------------
class ChatHistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class AiChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)
    language: SupportedLanguage = "vi"
    site_id: Optional[str] = None
    lat: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    lng: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    history: list[ChatHistoryMessage] = Field(default_factory=list)


class ChatCitation(BaseModel):
    site_id: str
    site_name: str
    source_type: str
    snippet: str
    score: float


class AiChatResponse(BaseModel):
    answer: str
    language: SupportedLanguage
    citations: list[ChatCitation] = Field(default_factory=list)
    suggested_questions: list[str] = Field(default_factory=list)
    mode: Literal["ollama", "gemini", "fallback"]


TtsProviderMode = Literal["auto", "neural", "offline"]


class TtsSynthesizeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=4500)
    language: str = Field(default="vi", min_length=2, max_length=16)
    voice_gender: Literal["female", "male"] = "female"
    provider: TtsProviderMode = "auto"


# ---------------------------------------------------------------------------
# Smart AI Pillar 3: Vision AI & Anti-Fake Verifier
# ---------------------------------------------------------------------------
class VisionIdentifyRequest(BaseModel):
    image_base64: str = Field(..., min_length=16)
    mime_type: str = "image/jpeg"
    lat: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    lng: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    language: SupportedLanguage = "vi"


class VisionIdentifyResponse(BaseModel):
    matched_site_id: Optional[str] = None
    matched_site_name: Optional[str] = None
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    architectural_cues: list[str] = Field(default_factory=list)
    auto_open_audio: bool = False
    candidate_count: int = 0
    mode: Literal["gemini_vision", "gps_fallback"]
    message: str = ""


class VerificationResult(BaseModel):
    status: VerificationStatus
    score: float = Field(..., ge=0.0, le=100.0)
    geofence_distance_meters: float
    average_speed_mps: float
    max_segment_jump_meters: float
    flags: list[str] = Field(default_factory=list)
    details: dict[str, Any] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# Routing Proxy
# ---------------------------------------------------------------------------
class WalkingRouteRequest(BaseModel):
    origin_lat: float = Field(..., ge=-90.0, le=90.0)
    origin_lng: float = Field(..., ge=-180.0, le=180.0)
    dest_lat: float = Field(..., ge=-90.0, le=90.0)
    dest_lng: float = Field(..., ge=-180.0, le=180.0)
    target_id: str = ""
    target_name: str = ""
    target_type: Literal["heritage", "restaurant"] = "heritage"
    language: SupportedLanguage = "vi"
    travel_mode: TravelMode = "walking"


class RouteStepDTO(BaseModel):
    instruction: str
    distance_meters: float
    duration_seconds: float
    maneuver_type: Literal["depart", "turn-left", "turn-right", "straight", "arrive"] = "straight"


class WalkingRouteResponse(BaseModel):
    origin: list[float]
    destination: list[float]
    target_id: str
    target_name: str
    target_type: Literal["heritage", "restaurant"]
    coordinates: list[list[float]]
    total_distance_meters: float
    estimated_duration_seconds: float
    steps: list[RouteStepDTO]
    provider: Literal["tomtom", "osrm", "goong", "fallback"]
    cached: bool = False
    travel_mode: TravelMode = "walking"
    traffic_delay_seconds: int = 0
    traffic_length_meters: int = 0


GeocodeMatchQuality = Literal["exact", "street", "place", "area"]


class GeocodeSuggestionItem(BaseModel):
    lat: float
    lng: float
    short_address: str
    display_name: str
    district_city: Optional[str] = None
    match_quality: GeocodeMatchQuality = "place"
    provider: str = "arcgis"


class GeocodeSuggestResponse(BaseModel):
    query: str
    provider: str = "arcgis"
    items: list[GeocodeSuggestionItem] = Field(default_factory=list)


class GeocodeReverseResponse(BaseModel):
    lat: float
    lng: float
    short_address: str
    district_city: Optional[str] = None
    provider: str = "arcgis"


# ---------------------------------------------------------------------------
# Journeys, Photos, Check-in & Badges
# ---------------------------------------------------------------------------
class JourneyPhotoOut(ORMBase):
    id: str
    journey_id: str
    site_id: str
    storage_path: str
    public_url: str
    caption: str = ""
    lat: float = 0.0
    lng: float = 0.0
    walking_duration_seconds_at_capture: int = 0
    vision_detected_site_id: Optional[str] = None
    vision_confidence: Optional[float] = None
    taken_at: datetime


class JourneyCheckInRequest(BaseModel):
    site_id: str = Field(..., min_length=1, max_length=128)
    checkin_lat: float = Field(..., ge=-90.0, le=90.0)
    checkin_lng: float = Field(..., ge=-180.0, le=180.0)
    walking_duration_seconds: int = Field(default=0, ge=0)
    walking_distance_meters: int = Field(default=0, ge=0)
    route_coordinates: list[list[float]] = Field(default_factory=list)
    user_note: str = Field(default="", max_length=2000)
    user_rating: int = Field(default=5, ge=1, le=5)
    is_simulated: bool = False
    travel_mode: TravelMode = "walking"
    vision_verified_site_id: Optional[str] = None
    vision_confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    visited_at: Optional[datetime] = None


class JourneyOut(ORMBase):
    id: str
    user_id: str
    site_id: str
    site_name: str = ""
    city: str = ""
    cover_image: str = ""
    visited_at: datetime
    walking_duration_seconds: int
    walking_distance_meters: int
    route_coordinates: list[list[float]] = Field(default_factory=list)
    user_note: str = ""
    user_rating: int = 5
    travel_mode: TravelMode = "walking"
    verification_status: VerificationStatus = "verified"
    verification_score: float = 100.0
    verification_details: dict[str, Any] = Field(default_factory=dict)
    photos: list[JourneyPhotoOut] = Field(default_factory=list)


class BadgeOut(ORMBase):
    code: str
    title_vi: str
    title_en: str
    description_vi: str
    icon_name: str
    rule_config: dict[str, Any] = Field(default_factory=dict)
    unlocked: bool = False
    unlocked_at: Optional[datetime] = None
    progress_percent: int = Field(default=0, ge=0, le=100)


class JourneyCheckInResponse(BaseModel):
    journey: JourneyOut
    verification: VerificationResult
    newly_unlocked_badges: list[BadgeOut] = Field(default_factory=list)
    profile_stats: dict[str, int] = Field(default_factory=dict)


class JourneyPhotoBase64Request(BaseModel):
    image_base64: str = Field(..., min_length=16)
    mime_type: str = "image/jpeg"
    caption: str = Field(default="", max_length=500)
    lat: float = 0.0
    lng: float = 0.0
    walking_duration_seconds_at_capture: int = Field(default=0, ge=0)
    vision_detected_site_id: Optional[str] = None
    vision_confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class JourneyBulkSyncRequest(BaseModel):
    journeys: list[JourneyCheckInRequest] = Field(..., min_length=1, max_length=50)


class JourneyBulkSyncResponse(BaseModel):
    synced_count: int
    journeys: list[JourneyOut]
    newly_unlocked_badges: list[BadgeOut] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Leaderboard
# ---------------------------------------------------------------------------
LeaderboardSortMetric = Literal[
    "sites_count", "heritage_score", "walking_distance", "walking_time"
]
LeaderboardPeriod = Literal["all", "month", "week"]


class LeaderboardEntryOut(BaseModel):
    rank: int
    user_id: str
    display_name: str
    avatar_url: Optional[str] = None
    total_verified_walking_seconds: int
    total_verified_walking_meters: int
    verified_sites_count: int
    unique_categories_visited: int = 0
    verified_reviews_count: int = 0
    badges_count: int = 0
    effort_score: int = 0
    heritage_score: int = 0
    tier_title: str = "Người Khởi Hành"


class GlobalLeaderboardResponse(BaseModel):
    sort_by: LeaderboardSortMetric
    period: LeaderboardPeriod = "all"
    total_users: int
    entries: list[LeaderboardEntryOut]


class MyLeaderboardResponse(BaseModel):
    profile: ProfileOut
    rank: Optional[int] = None
    total_users: int
    unlocked_badges: list[BadgeOut] = Field(default_factory=list)
    upcoming_badges: list[BadgeOut] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Admin Media Upload, Moderation, User Management & Live Analytics
# ---------------------------------------------------------------------------
class AdminMediaUploadRequest(BaseModel):
    image_base64: str = Field(..., min_length=16)
    mime_type: str = Field(default="image/jpeg", max_length=64)
    filename: Optional[str] = Field(default=None, max_length=255)
    entity_type: Literal["site", "restaurant"] = "site"


class AdminMediaUploadResponse(BaseModel):
    public_url: str
    storage_path: str
    provider: Literal["supabase", "local"]
    size_bytes: int
    mime_type: str


class AdminTopSiteStat(BaseModel):
    site_id: str
    site_name: str
    city: str
    rating: float
    review_count: int
    checkins_count: int


class AdminAnalyticsResponse(BaseModel):
    users_total: int
    users_by_role: dict[str, int] = Field(default_factory=dict)
    active_sites_count: int
    deleted_sites_count: int
    restaurants_count: int
    journeys_total: int
    verified_count: int
    pending_count: int
    flagged_count: int
    hidden_reviews_count: int
    average_rating: float
    top_sites: list[AdminTopSiteStat] = Field(default_factory=list)


class AdminReviewItemOut(BaseModel):
    id: str
    site_id: str
    site_name: str
    user_id: str
    author_name: str
    author_email: Optional[str] = None
    rating: int
    comment: str = ""
    visited_at: datetime
    verification_status: str = "verified"
    verification_score: float = 100.0
    is_hidden: bool = False
    photos: list[SiteReviewPhotoOut] = Field(default_factory=list)


class AdminReviewListResponse(BaseModel):
    total: int
    items: list[AdminReviewItemOut] = Field(default_factory=list)


class AdminReviewUpdateRequest(BaseModel):
    verification_status: Optional[Literal["verified", "pending", "flagged", "simulated"]] = None
    is_hidden: Optional[bool] = None


class AdminUserOut(ORMBase):
    id: str
    email: Optional[str] = None
    display_name: str
    avatar_url: Optional[str] = None
    role: str = "user"
    preferred_language: str = "vi"
    verified_sites_count: int = 0
    total_verified_walking_meters: int = 0
    journeys_count: int = 0
    created_at: datetime


class AdminUserListResponse(BaseModel):
    total: int
    items: list[AdminUserOut] = Field(default_factory=list)


class AdminUserRoleUpdateRequest(BaseModel):
    role: UserRole


# ---------------------------------------------------------------------------
# Map Hazards (Strictly Automated Realtime Feeds + Official Admin Overrides)
# ---------------------------------------------------------------------------
HazardTypeDTO = Literal["flood", "heavy_traffic", "storm", "road_closure"]
HazardSeverityDTO = Literal["low", "medium", "high", "critical"]
HazardSourceDTO = Literal["open_meteo_live", "gdacs_live", "tomtom_live", "admin"]


class MapHazardOut(BaseModel):
    id: str
    hazard_type: HazardTypeDTO
    severity: HazardSeverityDTO
    title: str
    description: str = ""
    zone_path: str = "hcm.core"
    center_lat: float
    center_lng: float
    radius_meters: int
    polygon_coords: list[list[float]] = Field(default_factory=list)
    source: HazardSourceDTO
    report_count: int = 1
    verified: bool = True
    created_at: str
    expires_at: str


class MapHazardCreateRequest(BaseModel):
    hazard_type: HazardTypeDTO = "flood"
    severity: HazardSeverityDTO = "high"
    title: str = Field(..., min_length=2, max_length=255)
    description: str = Field(default="", max_length=1000)
    center_lat: float = Field(..., ge=-90.0, le=90.0)
    center_lng: float = Field(..., ge=-180.0, le=180.0)
    radius_meters: int = Field(default=400, ge=100, le=5000)
    ttl_minutes: int = Field(default=240, ge=15, le=2880)


class MapHazardsResponse(BaseModel):
    total: int
    items: list[MapHazardOut] = Field(default_factory=list)
    geojson: dict[str, Any] = Field(default_factory=dict)
    sources_status: dict[str, str] = Field(default_factory=dict)
    last_synced_at: str = ""


# ---------------------------------------------------------------------------
# Multi-Day Context-Aware TOPTW + ILS Itinerary Planner & Mid-Trip Re-Plan
# ---------------------------------------------------------------------------
ItineraryPaceDTO = Literal["relaxed", "balanced", "packed"]
ItineraryTransportDTO = Literal["walking", "motorbike", "car", "transit"]
ItineraryWeatherDTO = Literal["clear", "cloudy", "rain", "storm", "extreme_heat"]


class MultiDayItineraryRequest(BaseModel):
    num_days: int = Field(default=1, ge=1, le=7)
    zone_path: str = Field(default="hcm", max_length=64)
    start_lat: float = Field(default=10.7769, ge=-90.0, le=90.0)
    start_lng: float = Field(default=106.6953, ge=-180.0, le=180.0)
    transport_mode: ItineraryTransportDTO = "motorbike"
    pace: ItineraryPaceDTO = "balanced"
    preferred_tags: list[str] = Field(default_factory=list)
    day_start_time: str = Field(default="08:00", max_length=8)
    day_end_time: str = Field(default="20:00", max_length=8)
    budget_vnd: Optional[int] = Field(default=None, ge=0)
    include_meals: bool = True
    weather_by_day: list[ItineraryWeatherDTO] = Field(default_factory=list)
    exclude_visited: bool = False
    allow_island_transfer: bool = False
    must_include_site_ids: list[str] = Field(default_factory=list)
    excluded_site_ids: list[str] = Field(default_factory=list)
    traffic_delay_factor: float = Field(default=1.0, ge=1.0, le=4.0)
    live_hazard_sync: bool = False
    language: SupportedLanguage = "vi"


class ItineraryTimelineItemDTO(BaseModel):
    order: int
    item_type: Literal["site", "meal"]
    site_id: Optional[str] = None
    restaurant_id: Optional[str] = None
    meal_slot: Optional[str] = None
    title: str
    subtitle: str = ""
    zone_path: str = "hcm.core"
    space_type: str = "outdoor"
    lat: float
    lng: float
    arrival_time: str
    departure_time: str
    duration_minutes: int
    travel_from_prev_minutes: int = 0
    travel_from_prev_meters: float = 0.0
    detour_meters: float = 0.0
    estimated_cost_vnd: int = 0
    score: float = 0.0
    image_url: str = ""
    reasons: list[str] = Field(default_factory=list)


class ItineraryDayDTO(BaseModel):
    day_index: int
    theme_title: str
    primary_zone_path: str
    weather_condition: ItineraryWeatherDTO
    total_distance_km: float
    total_travel_minutes: int
    total_visit_minutes: int
    timeline: list[ItineraryTimelineItemDTO] = Field(default_factory=list)


class ItinerarySummaryDTO(BaseModel):
    total_sites: int
    total_meals: int
    total_distance_km: float
    estimated_ticket_vnd: int
    estimated_food_vnd: int
    estimated_total_vnd: int
    solver_runtime_ms: float
    algorithm: str = "context-aware-toptw-ils-v1"


class MultiDayItineraryResponse(BaseModel):
    itinerary_id: str
    zone_path: str
    num_days: int
    transport_mode: ItineraryTransportDTO
    pace: ItineraryPaceDTO
    summary: ItinerarySummaryDTO
    warnings: list[str] = Field(default_factory=list)
    days: list[ItineraryDayDTO] = Field(default_factory=list)


class ItineraryReplanRequest(BaseModel):
    itinerary_id: str = Field(..., min_length=2, max_length=128)
    zone_path: str = Field(default="hcm", max_length=64)
    num_days: int = Field(default=1, ge=1, le=7)
    current_day_index: int = Field(default=1, ge=1, le=7)
    current_time: str = Field(default="11:00", max_length=8)
    current_lat: float = Field(default=10.7769, ge=-90.0, le=90.0)
    current_lng: float = Field(default=106.6953, ge=-180.0, le=180.0)
    transport_mode: ItineraryTransportDTO = "motorbike"
    pace: ItineraryPaceDTO = "balanced"
    preferred_tags: list[str] = Field(default_factory=list)
    day_start_time: str = Field(default="08:00", max_length=8)
    day_end_time: str = Field(default="20:00", max_length=8)
    budget_vnd: Optional[int] = Field(default=None, ge=0)
    include_meals: bool = True
    completed_site_ids: list[str] = Field(default_factory=list)
    locked_site_ids: list[str] = Field(default_factory=list)
    dropped_site_ids: list[str] = Field(default_factory=list)
    force_add_site_ids: list[str] = Field(default_factory=list)
    planned_weather_by_day: list[ItineraryWeatherDTO] = Field(default_factory=list)
    live_weather_by_day: list[ItineraryWeatherDTO] = Field(default_factory=list)
    precipitation_prob: int = Field(default=0, ge=0, le=100)
    wind_kmh: float = Field(default=0.0, ge=0.0)
    feels_like_c: float = Field(default=30.0)
    traffic_delay_factor: float = Field(default=1.0, ge=1.0, le=4.0)
    original_remaining_site_ids: list[str] = Field(default_factory=list)
    original_indoor_ratio: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    planned_current_time: Optional[str] = Field(default=None, max_length=8)
    previous_severity: Optional[str] = Field(default=None, max_length=20)
    live_hazard_sync: bool = False
    language: SupportedLanguage = "vi"


class DisruptionTriggerDTO(BaseModel):
    type: str
    title: str
    detail: str


class ItineraryDiffSummaryDTO(BaseModel):
    completed_frozen_ids: list[str] = Field(default_factory=list)
    kept_site_ids: list[str] = Field(default_factory=list)
    removed_site_ids: list[str] = Field(default_factory=list)
    added_site_ids: list[str] = Field(default_factory=list)
    indoor_ratio_before: float = 0.0
    indoor_ratio_after: float = 0.0


class ItineraryAlternativeDTO(BaseModel):
    strategy_id: str
    label: str
    plan: MultiDayItineraryResponse


class ItineraryReplanResponse(BaseModel):
    itinerary_id: str
    should_notify_user: bool
    severity: Literal["info", "opportunity", "warning", "critical"]
    triggers: list[DisruptionTriggerDTO] = Field(default_factory=list)
    diff_summary: ItineraryDiffSummaryDTO
    recommended_plan: MultiDayItineraryResponse
    alternatives: list[ItineraryAlternativeDTO] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Saved User Itineraries (Cloud Sync + Offline-First Persistence)
# ---------------------------------------------------------------------------
SavedItineraryStatusDTO = Literal["planned", "in_progress", "completed"]


class SavedItineraryCreateRequest(BaseModel):
    id: Optional[str] = Field(default=None, max_length=128)
    title: str = Field(..., min_length=1, max_length=255)
    zone_path: str = Field(default="hcm", max_length=64)
    num_days: int = Field(default=1, ge=1, le=7)
    transport_mode: ItineraryTransportDTO = "motorbike"
    pace: ItineraryPaceDTO = "balanced"
    preset_id: Optional[str] = Field(default=None, max_length=64)
    is_active: bool = True
    status: SavedItineraryStatusDTO = "in_progress"
    completed_at: Optional[str] = None
    plan_payload: dict[str, Any] = Field(default_factory=dict)
    completed_site_ids: list[str] = Field(default_factory=list)
    locked_site_ids: list[str] = Field(default_factory=list)
    dropped_site_ids: list[str] = Field(default_factory=list)
    planned_weather_by_day: list[str] = Field(default_factory=list)


class SavedItineraryUpdateRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    is_active: Optional[bool] = None
    status: Optional[SavedItineraryStatusDTO] = None
    completed_at: Optional[str] = None
    plan_payload: Optional[dict[str, Any]] = None
    completed_site_ids: Optional[list[str]] = None
    locked_site_ids: Optional[list[str]] = None
    dropped_site_ids: Optional[list[str]] = None
    planned_weather_by_day: Optional[list[str]] = None


class SavedItineraryOut(BaseModel):
    id: str
    title: str
    zone_path: str
    num_days: int
    transport_mode: str
    pace: str
    preset_id: Optional[str] = None
    is_active: bool = False
    status: SavedItineraryStatusDTO = "planned"
    completed_at: Optional[str] = None
    plan_payload: dict[str, Any] = Field(default_factory=dict)
    completed_site_ids: list[str] = Field(default_factory=list)
    locked_site_ids: list[str] = Field(default_factory=list)
    dropped_site_ids: list[str] = Field(default_factory=list)
    planned_weather_by_day: list[str] = Field(default_factory=list)
    created_at: str
    updated_at: str


class SavedItineraryListResponse(BaseModel):
    total: int
    items: list[SavedItineraryOut] = Field(default_factory=list)
