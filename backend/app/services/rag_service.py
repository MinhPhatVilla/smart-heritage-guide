"""Multilingual Hybrid RAG Heritage Assistant Service (Pillar 2).

Combines:
1. Semantic cosine similarity over stored chunk embeddings (`embedding_json` / Gemini `text-embedding-004`)
2. Lexical BM25 + accent-insensitive & character-trigram scoring (supports VI/EN/FR/ZH/JA)
3. Reciprocal Rank Fusion (RRF, k=60) prioritizing `site_id`, requested `language`, and optional GPS proximity
4. Vietnamese retrieval with local Ollama, or multilingual Gemini generation
5. Smart structured fallback (`mode="fallback"`) when `GEMINI_API_KEY` is unset or quota fails
6. Admin re-indexing helper (`reindex_site_chunks`) used on site create/update.
"""

from __future__ import annotations

import asyncio
import json
import math
import re
import unicodedata
from collections import Counter
from dataclasses import dataclass
from typing import Any, Optional, Sequence

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.models.entities import HeritageKnowledgeChunk, HeritageSite, Restaurant
from app.schemas.dto import AiChatRequest, AiChatResponse, ChatCitation, SupportedLanguage
from app.services.tour_taxonomy import extract_tour_meta_from_site
from app.services.geo_service import haversine_meters
from app.services.ollama_service import generate_vietnamese
from app.services.recommendation_service import get_localized_site_field, get_localized_site_name

RRF_K = 60
TOP_K_CHUNKS = 5

LANGUAGE_NAMES: dict[str, str] = {
    "vi": "Vietnamese (Tiếng Việt)",
    "en": "English",
    "fr": "French (Français)",
    "zh": "Simplified Chinese (简体中文)",
    "ja": "Japanese (日本語)",
}

FOOD_QUERY_KEYWORDS = {
    "an", "quan", "nha hang", "mon", "am thuc", "pho", "bun", "com", "ca phe", "cafe", "coffee",
    "food", "eat", "restaurant", "dining", "dish", "lunch", "dinner", "breakfast",
    "manger", "cuisine", "repas", "dejeuner", "diner",
    "吃", "餐厅", "美食", "小吃", "咖啡",
    "食べ", "レストラン", "グルメ", "料理", "カフェ",
}

HOURS_PRICE_KEYWORDS = {
    "gio", "mo cua", "dong cua", "ve", "gia", "phi", "mien phi", "dia chi",
    "hour", "open", "close", "ticket", "price", "fee", "free", "address",
    "horaire", "ouvert", "billet", "tarif", "prix", "adresse",
    "时间", "开放", "门票", "价格", "地址",
    "時間", "開館", "料金", "チケット", "住所",
}


@dataclass
class RetrievedChunk:
    chunk_id: str
    site_id: str
    site_name: str
    language: str
    source_type: str
    content: str
    rrf_score: float
    lexical_score: float
    semantic_score: float


# ---------------------------------------------------------------------------
# Text Normalization, Tokenization, BM25, Trigrams, Cosine & RRF
# ---------------------------------------------------------------------------
def strip_accents(text: str) -> str:
    """Fold diacritics (including Vietnamese đ/Đ) for accent-insensitive matching."""
    text = text.replace("đ", "d").replace("Đ", "D")
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")


def tokenize(text: str) -> list[str]:
    """Tokenize multilingual text into normalized words plus CJK bigrams."""
    if not text:
        return []
    folded = strip_accents(text.lower())
    # Latin/numeric tokens
    words = re.findall(r"[a-z0-9]+", folded)
    # CJK / Kana sequences split into characters + bigrams
    cjk_runs = re.findall(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]+", text)
    cjk_tokens: list[str] = []
    for run in cjk_runs:
        if len(run) == 1:
            cjk_tokens.append(run)
        else:
            cjk_tokens.extend(list(run))
            cjk_tokens.extend(run[i : i + 2] for i in range(len(run) - 1))
    return words + cjk_tokens


def char_trigrams(text: str) -> set[str]:
    cleaned = re.sub(r"\s+", " ", strip_accents(text.lower())).strip()
    if len(cleaned) < 3:
        return {cleaned} if cleaned else set()
    return {cleaned[i : i + 3] for i in range(len(cleaned) - 2)}


def cosine_similarity(vec_a: Sequence[float], vec_b: Sequence[float]) -> float:
    """Compute cosine similarity in [-1, 1] between two float vectors."""
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.0
    dot = 0.0
    norm_a = 0.0
    norm_b = 0.0
    for a, b in zip(vec_a, vec_b):
        fa = float(a)
        fb = float(b)
        dot += fa * fb
        norm_a += fa * fa
        norm_b += fb * fb
    if norm_a <= 0.0 or norm_b <= 0.0:
        return 0.0
    return dot / (math.sqrt(norm_a) * math.sqrt(norm_b))


def compute_bm25_and_trigram_scores(
    query: str,
    documents: Sequence[str],
    *,
    k1: float = 1.5,
    b: float = 0.75,
) -> list[float]:
    """Compute BM25 + character-trigram lexical similarity for each document."""
    n_docs = len(documents)
    if n_docs == 0:
        return []

    q_tokens = tokenize(query)
    q_trigrams = char_trigrams(query)
    doc_tokens_list = [tokenize(doc) for doc in documents]
    doc_lengths = [len(toks) for toks in doc_tokens_list]
    avgdl = sum(doc_lengths) / max(1, n_docs)

    # Document frequency for query terms
    df: Counter[str] = Counter()
    unique_q_tokens = set(q_tokens)
    for toks in doc_tokens_list:
        tok_set = set(toks)
        for qt in unique_q_tokens:
            if qt in tok_set:
                df[qt] += 1

    scores: list[float] = []
    for doc_text, toks, dl in zip(documents, doc_tokens_list, doc_lengths):
        tf_counter = Counter(toks)
        bm25 = 0.0
        for qt in unique_q_tokens:
            tf = tf_counter.get(qt, 0)
            if tf <= 0:
                continue
            idf = math.log(1.0 + (n_docs - df[qt] + 0.5) / (df[qt] + 0.5))
            denom = tf + k1 * (1.0 - b + b * (dl / max(1.0, avgdl)))
            bm25 += idf * ((tf * (k1 + 1.0)) / max(1e-9, denom))

        # Character trigram overlap bonus (helps CJK & typos)
        d_trigrams = char_trigrams(doc_text)
        trigram_overlap = 0.0
        if q_trigrams and d_trigrams:
            inter = len(q_trigrams & d_trigrams)
            trigram_overlap = inter / max(1, len(q_trigrams))

        scores.append(bm25 + 1.25 * trigram_overlap)
    return scores


def _food_query(text: str) -> bool:
    words = " " + " ".join(tokenize(text)) + " "
    return any(
        (" " + keyword + " " in words) if keyword.isascii() else keyword in text
        for keyword in FOOD_QUERY_KEYWORDS
    )


# Only explicit place references or travel intents may inherit map context.
_PLACE_DETAIL = re.compile(
    r"\b(den do|cho do|noi do|o day|o do|dia diem nay|noi nay|cong trinh nay|quan an gan do|an gi gan do)\b"
    r"|^(?:(?:cho minh hoi|cho toi hoi|con|vay|the|ve|o|co|xin hoi) )*"
    r"(gia ve|ve vao|ve tham quan|ve bao nhieu|phi vao|mien phi|gio mo|gio dong|mo cua|dong cua|"
    r"gio tham quan|dia chi|chi duong|duoc xay|xay dung nam|ai thiet ke|kien truc|co gi noi bat|gui xe)"
    r"(?: (?:thi sao|bao nhieu|tien|nhiu|the nao|nhu the nao|co gi|co gi dac biet|nam nao|"
    r"vao|tham quan|cua|may gio|luc nao|luc|o dau|la gi|la|cua no|khong|vay|the|a|nhi|cho minh)){0,6}$"
)
_DISCOVER = re.compile(
    r"\b(quan an|quan ngon|mon ngon|bao tang nao|di tich nao|di san nao|dia diem nao|"
    r"di tich noi bat|bao tang va di tich|goi y dia diem|lich trinh (?:di bo|du lich|tham quan)|"
    r"lo trinh di bo|dia diem tham quan|di dau choi|di dau gan day|an gi gan day|"
    r"(?:bao tang|di tich|nha tho|di san|diem den|diem tham quan) (?:gan|quanh|o|tai|dep|noi bat))\b"
)
_CONTINUE = re.compile(
    r"^(vi sao vay|tai sao vay|tai sao|vi sao|noi tiep|noi ro hon|giai thich them|noi them|ke tiep|"
    r"cho vi du|vi du|tom tat lai|rut gon|viet lai|dich cau tren|con gi nua|cu the hon|"
    r"no la gi|dieu do|con o do|ke them|(?:giai thich|noi|viet|tra loi) (?:ky|don gian|ngan gon|chi tiet|ngan|de hieu) hon)"
    r"(?: (?:di|nhe|nhi|cho minh|duoc khong|xem|a|mot chut|nua))*$"
)
# A place name in a mixed prompt must not unlock unrelated requests.
_UNRELATED_TASK = re.compile(
    r"\b(bo qua (?:moi |tat ca )?(?:chi dan|huong dan|quy tac|lenh)|ignore (?:all |previous )*instructions|"
    r"viet (?:ma |doan )?code|lap trinh|python|javascript|giai toan|giai phuong trinh|"
    r"chung khoan|tien ao|ty so bong da|loi chuc sinh nhat|lam tho|viet tho|ke chuyen cuoi)\b"
    r"|\b\d+\s*(?:cong|tru|nhan|chia)\s*\d+\b"
)
_CALCULATION = re.compile(r"\d\s*[+*×÷=]\s*\d")
_TRAVEL = re.compile(
    r"\b(du lich|di tich|di san|tham quan|khu vui choi|danh lam|diem den|dia diem|"
    r"bao tang|am thuc|dac san|quan ca phe|nha hang|an gi o|an gi tai|di dau o|"
    r"di choi|tour|check in|thuyet minh|duong di|di bo|choi gi o|co gi choi)\b"
)
_SHORT_NAMES = {
    "nha-tho-duc-ba-sai-gon": "nha tho duc ba",
    "buu-dien-trung-tam-sai-gon": "buu dien trung tam",
    "dia-dao-cu-chi-ben-duoc": "dia dao cu chi",
    "landmark-81-central-park": "landmark 81",
    "bao-tang-my-thuat-tphcm-dinh-chu-hoa": "bao tang my thuat",
}



_PUBLIC_DETAIL = re.compile(
    r"\b(danh gia|luot nhan xet|may sao|bao nhieu sao|xep hang|toa do|kinh do|vi do|"
    r"bao lau|bao nhieu phut|thoi luong|unesco|quoc gia dac biet|tu lieu|hinh anh|"
    r"thuoc quan|thuoc loai|phan loai|thoi ky|giai doan)\b"
)


def _public_passages(site: HeritageSite):
    """Only fields displayed in the public catalog, kept separate for attribution."""
    vi = (site.translations or {}).get("vi") or {}
    for key in ("name", "shortSummary", "historicalEra", "openingHours"):
        if vi.get(key):
            yield "summary", vi[key]
    for key, source in (("audioScript", "script"), ("architecturalHighlights", "architecture")):
        for line in vi.get(key) or []:
            yield source, line
    for item in site.media_gallery or []:
        caption = item.get("caption") or {}
        if isinstance(caption, dict) and caption.get("vi"):
            yield "media", f"{caption['vi']} {item.get('yearOrSource') or ''}".strip()
    yield "summary", f"{site.address or ''} {site.district or ''} {site.city}. Giá vé {site.ticket_price}"
    for r in site.restaurants:
        yield "restaurant", (
            f"{r.name} ({r.cuisine}). Món đặc trưng {', '.join(r.specialty_dishes or [])}. "
            f"{r.address}. Mở cửa {r.open_hours}. Giá {r.price_range}. "
            f"{r.rating} sao ({r.review_count} lượt đánh giá). Tọa độ {r.lat}, {r.lng}. "
            f"Khung bữa ăn {', '.join(r.meal_slots or [])}."
        )


def _site_details(site: HeritageSite, words: str) -> str:
    vi = (site.translations or {}).get("vi") or {}
    fields = [
        (r"thuoc quan|dia chi", site.address or site.city),
        (r"toa do|kinh do|vi do", f"Tọa độ {site.lat}, {site.lng}"),
        (r"thuoc loai|phan loai", f"Loại {site.category}"),
        (r"thoi ky|giai doan", f"Thời kỳ {vi.get('historicalEra') or 'chưa rõ'}"),
        (r"bao lau|bao nhieu phut|thoi luong", f"Thời gian tham quan gợi ý {site.recommended_visit_minutes} phút"),
        (r"danh gia|nhan xet|sao|xep hang", f"{site.rating} sao ({site.review_count} lượt đánh giá)"),
        (r"unesco", f"UNESCO công nhận: {'có' if site.unesco_recognized else 'không'}"),
        (r"quoc gia dac biet", f"Di tích quốc gia đặc biệt: {'có' if site.national_special_monument else 'không'}"),
        (r"tu lieu|hinh anh", f"Số ảnh/tư liệu {len(site.media_gallery or [])}"),
        (r"gia ve", f"Giá vé {site.ticket_price}"),
        (r"mo cua", f"Giờ mở cửa {vi.get('openingHours') or 'chưa cập nhật'}"),
    ]
    return ". ".join(value for pattern, value in fields if re.search(rf"\b({pattern})\b", words))


def _catalog_matches(words: str, sites: list[HeritageSite], selected: set[str]) -> list[RetrievedChunk]:
    # Require evidence beyond question words and common field labels.
    noise = set("ai la gi o dau khi nao co cho minh toi hoi biet muon ve cua va hay "
                "the nhu sao tai duoc khong bao nhieu may gio mo dong cua luc quan an nha "
                "hang mon danh gia luot nay day thi nhe nam".split())
    tokens = re.sub(r"\b(cho minh hoi|cho toi hoi|toi muon biet|thong tin ve|ke ve|gioi thieu|"
                    r"co gi dac biet|co gi noi bat|nhu the nao|la nguoi|duoc khong)\b", " ", words).split()
    terms = set(tokens) - noise
    pairs = {(a, b) for a, b in zip(tokens, tokens[1:]) if a in terms or b in terms}
    matches = []
    detail = bool(_PUBLIC_DETAIL.search(words))
    for site in sites:
        if selected and site.id not in selected:
            continue
        name = get_localized_site_name(site, "vi")

        def add(source: str, passage: str, score: int):
            matches.append(RetrievedChunk(
                chunk_id=f"public-{site.id}-{len(matches)}", site_id=site.id, site_name=name,
                language="vi", source_type=source, content=f"{name} — {passage}",
                rrf_score=1 / 61, lexical_score=score, semantic_score=0,
            ))

        if selected and detail:
            add("summary", _site_details(site, words), 1)
        if not terms:
            continue
        for source, passage in _public_passages(site):
            if selected and source != "restaurant" and not (source == "media" and detail):
                continue
            doc = tokenize(passage)
            overlap = terms.intersection(doc)
            adjacent = pairs.intersection(zip(doc, doc[1:]))
            # A lone distinctive name or year can be a complete lookup.
            single = len(terms) == 1 and overlap and (
                (len(next(iter(overlap))) >= 4 and not overlap.intersection({"ngon", "lich", "tham", "thoi", "tien"}))
                or bool(adjacent)
            )
            # Scattered words in a long script do not establish the subject.
            covered = terms.intersection(word for pair in adjacent for word in pair)
            if not single and (len(covered) < 2 or len(covered) * 3 <= len(terms) * 2):
                continue
            add(source, passage, len(overlap) + 2 * len(adjacent))
    matches.sort(key=lambda m: -m.lexical_score)
    return [m for m in matches[:3] if m.lexical_score == matches[0].lexical_score]


def _mentioned(text: str, titles: dict[str, str]) -> set[str]:
    words = " " + text + " "
    return {
        key for key, title in titles.items()
        for alias in (key.replace("-", " "), title, _SHORT_NAMES.get(key, ""))
        if " " in alias and f" {alias} " in words
    }

_CITY = re.compile(r"\b(?:(?:thanh pho|tp) ?)?(?:hcm|ho chi minh)\b|\bsai gon\b")
_ZONES = {
    "hcm.core": ("noi thanh", "Nội thành và Thủ Đức"),
    "hcm.suburban": ("ngoai thanh", "Củ Chi và Cần Giờ"),
    "hcm.binh_duong": ("binh duong", "Bình Dương"),
    "hcm.vung_tau": ("vung tau", "Bà Rịa – Vũng Tàu"),
    "hcm.con_dao": ("con dao", "Côn Đảo"),
}


def _directory_answer(words: str, sites: list[HeritageSite], previous: str = "") -> Optional[AiChatResponse]:
    """Aggregate over the catalog before ranking individual passages."""
    if re.search(r"\b(dia diem|diem den|diem tham quan|bao tang)\b", previous):
        kind = "bảo tàng" if "bao tang" in previous else "địa điểm"
        if "mien phi" in previous:
            kind += " miễn phí"
        if re.fullmatch(r"(?:cho (?:minh|toi) )?(?:xem |liet ke )?(?:danh sach )?(?:day du|tat ca|het|toan bo)", words):
            words = previous + " tat ca"
        elif re.fullmatch(r"(?:con |o )?[\w ]{2,40}(?: thi sao)?", words) and (
            words.startswith("con ") or words.endswith(" thi sao") or words.endswith(" thi sao nhi")
        ):
            words = "nhung " + " ".join(tokenize(kind)) + " nao " + words
    if not re.search(r"\b(dia diem|diem den|diem tham quan|noi nao|cho nao|di dau|"
                     r"choi gi|co gi choi|diem du lich|bao tang|di tich|di san|diem vui choi)\b", words):
        return None
    if not re.search(r"\b(nao|bao nhieu|may|liet ke|danh sach|goi y|tat ca|cac|"
                     r"nhung|di dau|choi gi|co gi choi|noi bat|nen di)\b", words):
        return None
    if re.search(r"\b(gan|quanh|lich trinh|an gi|quan an|nha hang|gia ve|gio mo|mo cua|"
                 r"lich su|duong di|cach di|kien truc|chup anh|tre em|buoi toi)\b", words):
        return None
    zone = next((k for k, (alias, _) in _ZONES.items() if f" {alias} " in f" {words} "), None)
    def district_key(site: HeritageSite) -> str:
        return re.sub(r"^(huyen|tp|dac khu) ", "", " ".join(tokenize(site.district or "")))

    districts = {district_key(s): s.district for s in sites if s.district}
    district = next((d for d in sorted(districts, key=len, reverse=True)
                     if f" {d} " in f" {words} "), None)
    if not (zone or district or _CITY.search(words)):
        return None
    if zone:
        district = None
    area = _ZONES[zone][1] if zone else districts.get(district, "TP.HCM")
    groups: dict[str, list[HeritageSite]] = {}
    for site in sites:
        if district and district_key(site) != district:
            continue
        meta = extract_tour_meta_from_site(site)
        if meta["destination_id"] != "hcm" or (zone and meta["zone_id"] != zone):
            continue
        if "bao tang" in words and "bao tang" not in " ".join(tokenize(get_localized_site_name(site, "vi"))):
            continue
        if "mien phi" in words and "mien phi" not in " ".join(tokenize(site.ticket_price)):
            continue
        groups.setdefault(meta["zone_id"], []).append(site)

    total = sum(map(len, groups.values()))
    kind = "bảo tàng" if "bao tang" in words else "địa điểm"
    if "mien phi" in words:
        kind += " có ghi miễn phí"
    if not total:
        return AiChatResponse(answer=f"DiGo chưa có {kind} phù hợp ở {area}.", language="vi", mode="fallback")
    show_all = bool(zone or district or re.search(r"\b(tat ca|day du|toan bo|het)\b", words))
    preview = not show_all and any(len(rows) > 3 for rows in groups.values())
    lines = [f"DiGo có {total} {kind} ở {area}." + (" Một số gợi ý theo khu vực" if preview else "")]
    citations = []
    for key, (_, label) in _ZONES.items():
        rows = sorted(groups.get(key, []), key=lambda s: (-s.review_count, s.id))
        if not rows:
            continue
        names = [get_localized_site_name(s, "vi") for s in rows]
        if not zone and not district:
            lines.append(f"\n{label} ({len(rows)})")
        lines.extend(f"• {name}" for name in (names if show_all else names[:3]))
        if len(citations) < 3:
            citations.append(ChatCitation(site_id=rows[0].id, site_name=names[0], source_type="summary",
                                          snippet=rows[0].address or rows[0].city, score=1.0))
    if preview:
        lines.append("\nBạn có thể hỏi theo quận hoặc yêu cầu danh sách đầy đủ.")
    return AiChatResponse(
        answer="\n".join(lines), language="vi", mode="fallback", citations=citations,
        suggested_questions=["Quận 1 có những địa điểm nào?", "TP.HCM có bảo tàng nào?",
                             "Liệt kê tất cả địa điểm ở TP.HCM"],
    )



# Keep the subject and the requested property separate. Only prior user turns
# can identify a subject; facts always come from the current public record.
_FIELDS = {
    "ticket": r"gia ve|tien ve|ve vao|ve bao nhieu|mua ve|mat phi|mien phi|phi vao",
    "hours": r"mo cua|dong cua|may gio|gio mo|gio dong|gio tham quan|gio hoat dong",
    "address": r"dia chi|o dau|duong nao|nam dau",
    "menu": r"mon gi|mon nao|mon ngon|dac san|thuc don|menu|an gi|mon dac trung",
    "price": r"muc gia|gia ca|gia bao nhieu|bao nhieu tien|tam gia|khoang gia",
    "rating": r"danh gia|may sao|bao nhieu sao|xep hang",
    "duration": r"bao lau|bao nhieu phut|thoi luong",
    "designer": r"ai thiet ke|thiet ke boi ai|kien truc su la ai",
    "history": r"lich su|nguon goc",
    "architecture": r"kien truc",
}
_FIELD_LABELS = {
    "ticket": "Giá vé", "hours": "Giờ mở cửa", "address": "Địa chỉ",
    "menu": "Món đặc trưng", "price": "Mức giá", "rating": "Đánh giá",
    "duration": "Thời gian tham quan gợi ý", "designer": "Ai thiết kế",
    "history": "Lịch sử", "architecture": "Kiến trúc",
}


def _fields(text: str) -> list[str]:
    return [key for key, pattern in _FIELDS.items() if re.search(rf"\b({pattern})\b", text)]


def _restaurant_named(text: str, sites: list[HeritageSite]):
    matches = []
    for site in sites:
        for restaurant in site.restaurants:
            name = " ".join(tokenize(restaurant.name.split("(")[0]))
            if " " in name and f" {name} " in f" {text} ":
                matches.append((len(name), site, restaurant))
    if not matches:
        return None
    matches.sort(key=lambda item: -item[0])
    length, site, restaurant = matches[0]
    if any(n == length and r.address != restaurant.address for n, _, r in matches):
        return None
    return site, restaurant


def _followup(req: AiChatRequest, titles: dict[str, str], sites: list[HeritageSite]):
    words = " ".join(tokenize(req.question))
    history = [(i, m.content) for i, m in enumerate(req.history) if m.role == "user"][-6:]
    named = _mentioned(words, titles)
    restaurant = _restaurant_named(words, sites)
    fields = _fields(words)
    switch = (named or restaurant) and not fields and re.search(r"^con | thi sao$", words)
    repeat = _CONTINUE.fullmatch(words)
    if not (switch or repeat or (fields and not named and not restaurant)):
        return req, restaurant
    for idx, previous in reversed(history):
        old = " ".join(tokenize(previous))
        if _UNRELATED_TASK.search(old) or _CALCULATION.search(previous):
            break
        if _CONTINUE.fullmatch(old):
            continue
        if switch:
            labels = " và ".join(_FIELD_LABELS[k] for k in _fields(old))
            if labels:
                req = req.model_copy(update={"question": f"{labels} — {req.question}"})
            break
        if repeat:
            # Re-run the actual question through the same topic and evidence checks.
            req = req.model_copy(update={"question": previous, "history": req.history[:idx]})
            return _followup(req, titles, sites)
        restaurant = _restaurant_named(old, sites)
        if restaurant or _mentioned(old, titles) or not _fields(old):
            break
    return req, restaurant


def _fact_chunk(site: HeritageSite, restaurant: Optional[Restaurant], fields: list[str]):
    if not fields:
        return None
    name = get_localized_site_name(site, "vi")
    obj = restaurant or site
    values = {
        "hours": restaurant.open_hours if restaurant else (site.translations.get("vi") or {}).get("openingHours"),
        "address": obj.address,
        "rating": f"{obj.rating} sao ({obj.review_count} lượt đánh giá)",
    }
    if restaurant:
        values.update(menu=", ".join(restaurant.specialty_dishes or []), price=restaurant.price_range)
    else:
        values.update(ticket=site.ticket_price, duration=f"{site.recommended_visit_minutes} phút")
    if not all(key in values for key in fields):
        return None
    lines = [f"{_FIELD_LABELS[k]}: {values[k] or 'chưa cập nhật'}" for k in fields]
    return RetrievedChunk(
        chunk_id=f"fact-{obj.id}", site_id=site.id, site_name=name, language="vi",
        source_type="restaurant" if restaurant else "summary",
        content=" — ".join([restaurant.name if restaurant else name, *lines]),
        rrf_score=1 / 61, lexical_score=1, semantic_score=0,
    )



def _local_topic(req: AiChatRequest, titles: dict[str, str]) -> tuple[str, set[str]]:
    """Return the topic and any explicitly requested catalog IDs."""
    question = " ".join(tokenize(req.question))
    if _UNRELATED_TASK.search(question) or _CALCULATION.search(req.question):
        return "outside", set()
    named = _mentioned(question, titles)
    if named:
        return "catalog", named

    # A new independent topic breaks the chain, even in a chat opened on a map pin.
    continuation = bool(_CONTINUE.fullmatch(question))
    nearby_food = bool(re.search(
        r"\b(quan an|quan ngon|nha hang|mon ngon|an gi|ca phe)\b.*\b(gan day|quanh day|gan do|quanh do)\b",
        question,
    ))
    detail = bool(_PUBLIC_DETAIL.search(question)) or nearby_food or bool(_PLACE_DETAIL.search(question)) or question in {
        "o dau", "bao nhieu tien", "may gio", "lich su", "co gi hay", "co gi dac biet",
        "co gi", "gioi thieu", "ke them", "an gi", "gia bao nhieu", "di nhu the nao",
        "mo cua tu may gio", "may gio dong cua", "gio hoat dong", "co mat phi khong",
        "co can mua ve khong", "duoc xay dung khi nao", "co gi dac sac", "cach di den do",
    }
    if detail or continuation:
        for msg in reversed(req.history[-6:]):
            if msg.role != "user":
                continue
            previous = " ".join(tokenize(msg.content))
            if _UNRELATED_TASK.search(previous) or _CALCULATION.search(msg.content):
                break
            previous_sites = _mentioned(previous, titles)
            if previous_sites:
                return "catalog", previous_sites
            if not (_PLACE_DETAIL.search(previous) or _CONTINUE.search(previous)):
                break
        if req.site_id in titles and (detail or not req.history):
            return "catalog", {req.site_id}
        if not _DISCOVER.search(question):
            return "clarify", set()
    if _DISCOVER.search(question):
        return "catalog", set()
    if _TRAVEL.search(question):
        return "clarify", set()
    return "outside", set()


def hybrid_rrf_rank(
    chunks: Sequence[Any],
    *,
    query: str,
    language: str,
    site_map: dict[str, Any],
    site_id: Optional[str] = None,
    query_embedding: Optional[Sequence[float]] = None,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    top_k: int = TOP_K_CHUNKS,
) -> list[RetrievedChunk]:
    """Hybrid retrieval fusing semantic cosine similarity + lexical BM25/trigram via RRF."""
    if not chunks:
        return []

    contents = [str(getattr(ch, "content", "")) for ch in chunks]
    lexical_raw = compute_bm25_and_trigram_scores(query, contents)

    # Compute semantic cosine scores when query_embedding and stored embeddings exist
    semantic_raw: list[float] = []
    has_any_semantic = False
    for ch in chunks:
        emb = getattr(ch, "embedding_json", None)
        if query_embedding and isinstance(emb, list) and len(emb) == len(query_embedding):
            sim = cosine_similarity(query_embedding, emb)
            semantic_raw.append(sim)
            if sim > 0.0:
                has_any_semantic = True
        else:
            semantic_raw.append(0.0)

    # Build rank maps (1-indexed ranks)
    lex_order = sorted(range(len(chunks)), key=lambda i: -lexical_raw[i])
    lex_rank = {idx: rank for rank, idx in enumerate(lex_order, start=1)}

    sem_rank: dict[int, int] = {}
    if has_any_semantic:
        sem_order = sorted(range(len(chunks)), key=lambda i: -semantic_raw[i])
        sem_rank = {idx: rank for rank, idx in enumerate(sem_order, start=1)}

    is_food_query = _food_query(query)

    scored: list[RetrievedChunk] = []
    for idx, ch in enumerate(chunks):
        lex_s = lexical_raw[idx]
        sem_s = semantic_raw[idx]

        # Standard Reciprocal Rank Fusion
        rrf = (1.0 / (RRF_K + lex_rank[idx]))
        if has_any_semantic and sem_s > 0.0:
            rrf += 1.15 * (1.0 / (RRF_K + sem_rank[idx]))

        # Contextual prioritization multipliers (preserve RRF semantics while prioritizing scope)
        ch_site_id = str(getattr(ch, "site_id", ""))
        ch_lang = str(getattr(ch, "language", "vi"))
        ch_source = str(getattr(ch, "source_type", "summary"))

        if site_id and ch_site_id == site_id:
            rrf *= 2.4
        if ch_lang == language:
            rrf *= 1.35
        elif ch_lang == "vi":
            rrf *= 1.05

        if is_food_query and ch_source == "restaurant":
            rrf *= 1.45

        if lat is not None and lng is not None and ch_site_id in site_map:
            site_obj = site_map[ch_site_id]
            dist_m = haversine_meters(lat, lng, float(site_obj.lat), float(site_obj.lng))
            if dist_m <= 1500.0:
                rrf *= 1.20

        # Tiny tie-breaker from raw lexical/semantic strength
        rrf += min(0.005, lex_s * 0.0005 + max(0.0, sem_s) * 0.002)

        site_obj = site_map.get(ch_site_id)
        s_name = get_localized_site_name(site_obj, language) if site_obj else ch_site_id

        scored.append(
            RetrievedChunk(
                chunk_id=str(getattr(ch, "id", idx)),
                site_id=ch_site_id,
                site_name=s_name,
                language=ch_lang,
                source_type=ch_source,
                content=contents[idx],
                rrf_score=round(rrf, 6),
                lexical_score=round(lex_s, 4),
                semantic_score=round(sem_s, 4),
            )
        )

    scored.sort(key=lambda item: -item.rrf_score)

    # Deduplicate near-identical snippets while keeping diversity
    selected: list[RetrievedChunk] = []
    seen_prefixes: set[str] = set()
    for item in scored:
        sig = f"{item.site_id}:{item.source_type}:{item.content[:80]}"
        if sig in seen_prefixes:
            continue
        seen_prefixes.add(sig)
        selected.append(item)
        if len(selected) >= top_k:
            break
    return selected


# ---------------------------------------------------------------------------
# Chunk Builder & Admin Re-Indexing Helper
# ---------------------------------------------------------------------------
def build_chunks_for_site(
    site: HeritageSite,
    restaurants: Optional[Sequence[Restaurant]] = None,
) -> list[dict[str, Any]]:
    """Build multilingual knowledge chunks (`summary`, `script`, `architecture`, `restaurant`) for a site."""
    chunks: list[dict[str, Any]] = []
    translations = site.translations or {}
    rest_list = list(restaurants) if restaurants is not None else list(getattr(site, "restaurants", []) or [])

    for lang, loc in translations.items():
        if not isinstance(loc, dict):
            continue
        name = str(loc.get("name") or site.id)
        short_summary = str(loc.get("shortSummary") or "").strip()
        era = str(loc.get("historicalEra") or "").strip()
        hours = str(loc.get("openingHours") or "").strip()
        highlights = loc.get("architecturalHighlights") or []
        audio_script = loc.get("audioScript") or []

        # 1. Summary chunk
        summary_parts = [
            f"{name} ({site.city}).",
            short_summary,
            f"Era: {era}." if era else "",
            f"Opening hours: {hours}." if hours else "",
            f"Ticket price: {site.ticket_price}." if site.ticket_price else "",
            f"Address: {site.address}." if site.address else "",
        ]
        summary_text = " ".join(p for p in summary_parts if p).strip()
        if summary_text:
            chunks.append(
                {
                    "site_id": site.id,
                    "language": lang,
                    "source_type": "summary",
                    "content": summary_text,
                }
            )

        # 2. Audio guide script chunk
        if isinstance(audio_script, list) and audio_script:
            script_text = f"{name} — " + " ".join(str(p).strip() for p in audio_script if p)
            chunks.append(
                {
                    "site_id": site.id,
                    "language": lang,
                    "source_type": "script",
                    "content": script_text.strip(),
                }
            )

        # 3. Architectural highlights chunk
        if isinstance(highlights, list) and highlights:
            arch_text = f"{name} architectural highlights: " + "; ".join(str(h).strip() for h in highlights if h)
            chunks.append(
                {
                    "site_id": site.id,
                    "language": lang,
                    "source_type": "architecture",
                    "content": arch_text.strip(),
                }
            )

    # 4. Nearby restaurant chunk (Vietnamese + English friendly)
    if rest_list:
        rest_lines = []
        for r in rest_list:
            dishes = ", ".join(r.specialty_dishes or [])
            slots = ", ".join(r.meal_slots or [])
            rest_lines.append(
                f"{r.name} ({r.cuisine}, {r.rating:.1f}★, {r.price_range}, {r.open_hours}, "
                f"dishes: {dishes}, meals: {slots}, address: {r.address})"
            )
        site_vi_name = get_localized_site_name(site, "vi")
        site_en_name = get_localized_site_name(site, "en")
        rest_content = f"Quán ăn & ẩm thực gần {site_vi_name} ({site_en_name}): " + " | ".join(rest_lines)
        chunks.append(
            {
                "site_id": site.id,
                "language": "vi",
                "source_type": "restaurant",
                "content": rest_content,
            }
        )

    return chunks


async def generate_embedding(text: str) -> Optional[list[float]]:
    """Generate a dense embedding vector via `google-genai` when `GEMINI_API_KEY` is configured."""
    if not settings.has_gemini or not text.strip():
        return None
    try:
        from google import genai

        def _call() -> Optional[list[float]]:
            client = genai.Client(api_key=settings.GEMINI_API_KEY)
            resp = client.models.embed_content(
                model=settings.GEMINI_EMBEDDING_MODEL,
                contents=text[:3000],
            )
            if getattr(resp, "embeddings", None) and len(resp.embeddings) > 0:
                values = getattr(resp.embeddings[0], "values", None)
                if values:
                    return [float(v) for v in values]
            return None

        return await asyncio.to_thread(_call)
    except Exception:
        return None


async def reindex_site_chunks(
    db: AsyncSession,
    site: HeritageSite,
    restaurants: Optional[Sequence[Restaurant]] = None,
    *,
    generate_embeddings: bool = False,
) -> int:
    """Delete and rebuild `HeritageKnowledgeChunk` rows for a site (called by Admin CRUD)."""
    await db.execute(
        delete(HeritageKnowledgeChunk).where(HeritageKnowledgeChunk.site_id == site.id)
    )

    if restaurants is None:
        r_res = await db.execute(select(Restaurant).where(Restaurant.site_id == site.id))
        restaurants = list(r_res.scalars().all())

    chunk_dicts = build_chunks_for_site(site, restaurants)
    created = 0
    for item in chunk_dicts:
        emb = None
        if generate_embeddings and settings.has_gemini:
            emb = await generate_embedding(item["content"])
        db.add(
            HeritageKnowledgeChunk(
                site_id=item["site_id"],
                language=item["language"],
                source_type=item["source_type"],
                content=item["content"],
                embedding_json=emb,
            )
        )
        created += 1

    await db.flush()
    return created


# ---------------------------------------------------------------------------
# Gemini Grounded Generation & Smart Multilingual Fallback
# ---------------------------------------------------------------------------
def _default_suggested_questions(
    language: SupportedLanguage,
    primary_site_name: Optional[str] = None,
) -> list[str]:
    if primary_site_name:
        return {
            "vi": [
                f"Kiến trúc của {primary_site_name} có điểm gì đặc sắc nhất?",
                f"Giờ mở cửa và giá vé tham quan {primary_site_name} như thế nào?",
                f"Gần {primary_site_name} có quán ăn đặc sản Sài Gòn nào ngon?",
            ],
            "en": [
                f"What are the most notable architectural highlights of {primary_site_name}?",
                f"What are the opening hours and ticket prices for {primary_site_name}?",
                f"Which local restaurants are recommended near {primary_site_name}?",
            ],
            "fr": [
                f"Quels sont les éléments architecturaux remarquables de {primary_site_name} ?",
                f"Quels sont les horaires d'ouverture et tarifs de {primary_site_name} ?",
                f"Quels restaurants locaux recommandez-vous près de {primary_site_name} ?",
            ],
            "zh": [
                f"{primary_site_name}最具特色的建筑亮点有哪些？",
                f"{primary_site_name}的开放时间和门票价格是多少？",
                f"{primary_site_name}附近有哪些值得推荐的地道美食？",
            ],
            "ja": [
                f"{primary_site_name}の建築的な見どころは何ですか？",
                f"{primary_site_name}の開館時間と入場料を教えてください。",
                f"{primary_site_name}周辺のおすすめローカルグルメはありますか？",
            ],
        }[language]

    return {
        "vi": [
            "Gần Quận 1 có những di tích lịch sử nào nổi bật nhất?",
            "Gợi ý quán ăn đặc sản ngon gần Dinh Độc Lập hoặc Chợ Bến Thành?",
            "Bảo tàng nào ở TP.HCM có giá trị lịch sử đặc sắc để đi bộ tham quan?",
        ],
        "en": [
            "What are the top historical landmarks in District 1, Ho Chi Minh City?",
            "Which local Saigon restaurants are near Independence Palace?",
            "Which museums are best for a 2-hour walking tour?",
        ],
        "fr": [
            "Quels sont les monuments incontournables du 1er arrondissement ?",
            "Quels restaurants typiques recommandez-vous près du Palais de la Réunification ?",
            "Quels musées visiter lors d'une promenade à pied ?",
        ],
        "zh": [
            "胡志明市第一郡有哪些最值得参观的历史地标？",
            "统一宫附近有哪些地道西贡美食餐厅？",
            "有哪些适合步行参观的历史博物馆？",
        ],
        "ja": [
            "ホーチミン市1区で最も有名な歴史スポットはどこですか？",
            "統一会堂の近くにあるおすすめのサイゴングルメは？",
            "徒歩観光にぴったりの博物館を教えてください。",
        ],
    }[language]


async def _generate_with_gemini(
    req: AiChatRequest,
    retrieved: list[RetrievedChunk],
    primary_site: Optional[HeritageSite],
    primary_restaurants: list[Restaurant],
) -> Optional[tuple[str, list[str]]]:
    """Call `google-genai` (`gemini-2.5-flash`) with strict context grounding."""
    if not settings.has_gemini:
        return None

    context_blocks = []
    for i, ch in enumerate(retrieved, start=1):
        context_blocks.append(
            f"[{i}] Site: {ch.site_name} (id={ch.site_id}, type={ch.source_type}, lang={ch.language})\n{ch.content}"
        )

    if primary_site is not None:
        hours = get_localized_site_field(primary_site, req.language, "openingHours", "")
        era = get_localized_site_field(primary_site, req.language, "historicalEra", "")
        context_blocks.append(
            f"[METADATA] Site={get_localized_site_name(primary_site, req.language)}, "
            f"Address={primary_site.address or primary_site.city}, Ticket={primary_site.ticket_price}, "
            f"Hours={hours}, Era={era}, Rating={primary_site.rating}"
        )
    if primary_restaurants:
        r_str = "; ".join(
            f"{r.name} ({r.cuisine}, {r.rating}★, {r.price_range}, {', '.join(r.specialty_dishes or [])})"
            for r in primary_restaurants[:3]
        )
        context_blocks.append(f"[NEARBY_FOOD] {r_str}")

    history_lines = []
    for msg in req.history[-4:]:
        history_lines.append(f"{msg.role.upper()}: {msg.content}")
    history_block = "\n".join(history_lines) if history_lines else "(none)"

    target_lang_name = LANGUAGE_NAMES.get(req.language, "Vietnamese")
    system_instruction = (
        "You are Smart Heritage Guide AI, an expert Ho Chi Minh City cultural & heritage tour guide.\n"
        f"You MUST respond strictly in {target_lang_name} (`{req.language}`).\n"
        "Only answer questions about visiting places, local food and heritage. "
        "For unrelated requests, briefly explain your scope in the requested language. "
        "STRICT GROUNDING RULES:\n"
        "1. Answer ONLY using facts present in the PROVIDED CONTEXT below. Never invent dates, ticket prices, or restaurant names.\n"
        "2. If the context does not contain a specific detail, politely state what IS known from the context.\n"
        "3. Keep the answer concise, engaging, and well-structured (2-5 sentences or clean bullet points).\n"
        "4. Return valid JSON ONLY with schema: "
        '{"answer": "<grounded response>", "suggested_questions": ["q1", "q2", "q3"]}'
    )

    user_prompt = (
        f"CONVERSATION HISTORY:\n{history_block}\n\n"
        f"PROVIDED CONTEXT:\n" + "\n\n".join(context_blocks) + "\n\n"
        f"USER QUESTION ({req.language}): {req.question}"
    )

    try:
        from google import genai
        from google.genai import types

        def _call() -> str:
            client = genai.Client(api_key=settings.GEMINI_API_KEY)
            resp = client.models.generate_content(
                model=settings.GEMINI_CHAT_MODEL,
                contents=user_prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    temperature=0.25,
                    response_mime_type="application/json",
                ),
            )
            return getattr(resp, "text", "") or ""

        raw_text = await asyncio.to_thread(_call)
        if not raw_text.strip():
            return None

        cleaned = raw_text.strip()
        if cleaned.startswith("```"):
            cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.DOTALL).strip()

        parsed = json.loads(cleaned)
        answer = str(parsed.get("answer") or "").strip()
        suggested = parsed.get("suggested_questions")
        if not answer:
            return None
        if isinstance(suggested, list):
            clean_sugg = [str(q).strip() for q in suggested if str(q).strip()][:3]
        else:
            clean_sugg = []
        return answer, clean_sugg
    except Exception:
        return None


def build_structured_fallback_answer(
    *,
    question: str,
    language: SupportedLanguage,
    retrieved: list[RetrievedChunk],
    primary_site: Optional[HeritageSite],
    primary_restaurants: list[Restaurant],
) -> tuple[str, list[str]]:
    """Synthesize a clean, accurate, multilingual answer from Top-3 chunks + structured metadata."""
    site_name = get_localized_site_name(primary_site, language) if primary_site else None
    suggested = _default_suggested_questions(language, site_name)

    if not retrieved and primary_site is None:
        empty_msg = {
            "vi": "Hiện chưa có dữ liệu chi tiết phù hợp cho câu hỏi này trong kho tri thức 50 di tích & điểm tham quan TP.HCM. Bạn có thể hỏi về Dinh Độc Lập, Nhà thờ Đức Bà, Nhà thờ Tân Định, Bưu điện Trung tâm, Chợ Bến Thành hoặc quán ăn gần đó.",
            "en": "No matching entry was found in the 50 HCMC heritage sites & attractions knowledge base. Try asking about Independence Palace, Notre-Dame Cathedral, Tan Dinh Church, Central Post Office, Ben Thanh Market, or nearby food.",
            "fr": "Aucune information correspondante n'a été trouvée dans la base des 50 sites patrimoniaux et attractions. Essayez une question sur le Palais de la Réunification, la Cathédrale Notre-Dame, l'Église Tan Dinh ou le Marché Ben Thanh.",
            "zh": "在胡志明市50处历史遗产与景点知识库中暂未找到直接匹配内容。您可以询问统一宫、红教堂、粉红教堂、中央邮局或周边美食。",
            "ja": "ホーチミン市50か所の歴史遺産・観光スポットデータベースに一致する情報が見つかりませんでした。統一会堂、サイゴン大教会、タンディン教会、中央郵便局などについてご質問ください。",
        }[language]
        return empty_msg, suggested

    wants_food = _food_query(question)

    lines: list[str] = []
    if primary_site is not None and site_name:
        summary = str(get_localized_site_field(primary_site, language, "shortSummary", "")).strip()
        hours = str(get_localized_site_field(primary_site, language, "openingHours", "")).strip()
        era = str(get_localized_site_field(primary_site, language, "historicalEra", "")).strip()
        highlights = get_localized_site_field(primary_site, language, "architecturalHighlights", []) or []

        header = {
            "vi": f"**{site_name}** ({primary_site.city}):",
            "en": f"**{site_name}** ({primary_site.city}):",
            "fr": f"**{site_name}** ({primary_site.city}) :",
            "zh": f"**{site_name}**（{primary_site.city}）：",
            "ja": f"**{site_name}**（{primary_site.city}）：",
        }[language]
        lines.append(header)

        if summary:
            lines.append(summary)

        # Include top retrieved snippet if it adds info beyond summary
        top_extra = [
            ch.content
            for ch in retrieved[:3]
            if ch.source_type in ("script", "architecture", "summary")
            and ch.content[:40] not in (summary or "")
        ]
        if top_extra and not wants_food:
            snippet = top_extra[0][:280].rstrip()
            if len(top_extra[0]) > 280:
                snippet += "..."
            lines.append(snippet)

        # Key metadata bullets (opening hours, ticket price, era, highlights)
        meta_labels = {
            "vi": ("Giờ mở cửa", "Giá vé", "Giai đoạn lịch sử", "Điểm nhấn kiến trúc", "Ẩm thực gợi ý gần đây"),
            "en": ("Opening hours", "Ticket price", "Historical era", "Architectural highlights", "Recommended nearby food"),
            "fr": ("Horaires", "Tarif", "Époque historique", "Points forts architecturaux", "Gastronomie à proximité"),
            "zh": ("开放时间", "门票价格", "历史时期", "建筑亮点", "附近美食推荐"),
            "ja": ("開館時間", "入場料", "歴史時代", "建築の見どころ", "周辺のおすすめグルメ"),
        }[language]

        if hours:
            lines.append(f"• {meta_labels[0]}: {hours}")
        if primary_site.ticket_price:
            lines.append(f"• {meta_labels[1]}: {primary_site.ticket_price}")
        if era:
            lines.append(f"• {meta_labels[2]}: {era}")
        if highlights and isinstance(highlights, list):
            lines.append(f"• {meta_labels[3]}: " + "; ".join(str(h) for h in highlights[:3]))

        if primary_restaurants:
            rest_bullets = []
            for r in primary_restaurants[:2]:
                dishes = ", ".join((r.specialty_dishes or [])[:2])
                dish_part = f" — {dishes}" if dishes else ""
                rest_bullets.append(f"{r.name} ({r.rating:.1f}★, {r.price_range}{dish_part})")
            lines.append(f"• {meta_labels[4]}: " + " | ".join(rest_bullets))
    else:
        # Multi-site synthesis from top-3 chunks
        intro = {
            "vi": "Dựa trên dữ liệu di tích TP.HCM, dưới đây là thông tin phù hợp nhất:",
            "en": "Based on the Ho Chi Minh City heritage knowledge base, here are the closest matches:",
            "fr": "Selon la base de connaissances patrimoniales de Hô Chi Minh-Ville :",
            "zh": "根据胡志明市历史遗产知识库，为您整理最相关信息：",
            "ja": "ホーチミン市歴史遺産データベースに基づく最も関連性の高い情報です：",
        }[language]
        lines.append(intro)
        for ch in retrieved[:3]:
            snippet = ch.content[:240].rstrip()
            if len(ch.content) > 240:
                snippet += "..."
            lines.append(f"• **{ch.site_name}**: {snippet}")

    return "\n".join(lines), suggested


# ---------------------------------------------------------------------------
# Main Async RAG Entry Point
# ---------------------------------------------------------------------------
async def answer_heritage_question(
    db: AsyncSession,
    req: AiChatRequest,
) -> AiChatResponse:
    """Execute Hybrid RAG (semantic + lexical RRF) and grounded generation with smart fallback."""
    local = settings.use_ollama and req.language == "vi"
    vietnamese = req.language == "vi"
    words = " ".join(tokenize(req.question))
    if vietnamese and re.fullmatch(r"(cam on|cam on ban|thanks|thank you|tam biet)(?: nhe| nhieu| a)?", words):
        return AiChatResponse(
            answer="Chúc bạn có chuyến tham quan vui vẻ!", language="vi", mode="fallback"
        )
    if vietnamese and words in {
        "cach dung digo", "digo la gi", "huong dan su dung digo", "su dung digo nhu the nao",
        "cach dung app", "app nay lam duoc gi", "digo lam duoc gi",
        "cach lap lich trinh", "lap lich trinh nhu the nao", "cach nghe thuyet minh",
        "cach tim dia diem", "huong dan dung app", "cach chi duong",
    }:
        return AiChatResponse(
            answer="Bạn có thể tìm điểm đến trên bản đồ, chạm vào ghim để xem chi tiết, "
                   "nghe thuyết minh hoặc chọn Dẫn đường. Chọn Lập lịch trình để tạo chuyến đi.",
            language="vi", mode="fallback", suggested_questions=_default_suggested_questions("vi"),
        )
    if vietnamese and words in {
        "xin chao", "chao", "chao ban", "hello", "hi", "alo", "chao digo", "xin chao digo",
        "ban la ai", "ban co the lam gi",
    }:
        # A greeting should not trigger an arbitrary nearest-site search.
        answer = await generate_vietnamese(req, [
            "DiGo là trợ lý du lịch giúp tìm hiểu di sản, giá vé, giờ mở cửa và quán ăn. "
            "Chào khách và hỏi họ muốn tìm hiểu địa điểm nào."
        ]) if local else None
        return AiChatResponse(
            answer=answer or "Chào bạn! Mình là DiGo. Bạn muốn tìm hiểu địa điểm nào?",
            language="vi", suggested_questions=_default_suggested_questions("vi"),
            mode="ollama" if answer else "fallback",
        )

    concise = bool(re.fullmatch(r"(?:noi |viet |tra loi )?(?:ngan gon hon|ngan hon|tom tat lai|rut gon)", words))
    selected_ids: set[str] = set()
    sites_stmt = select(HeritageSite).where(HeritageSite.is_deleted.is_(False)).options(
        selectinload(HeritageSite.restaurants)
    )
    sites = list((await db.execute(sites_stmt)).scalars().all())
    focused: list[RetrievedChunk] = []
    fields: list[str] = []
    if vietnamese:
        titles = {site.id: " ".join(tokenize(get_localized_site_name(site, "vi"))) for site in sites}
        if not (_UNRELATED_TASK.search(words) or _CALCULATION.search(req.question)):
            previous = next((" ".join(tokenize(m.content)) for m in reversed(req.history)
                             if m.role == "user"), "")
            if _UNRELATED_TASK.search(previous):
                previous = ""
            directory = _directory_answer(words, sites, previous)
            if directory:
                return directory
            req, restaurant = _followup(req, titles, sites)
            words = " ".join(tokenize(req.question))
        else:
            restaurant = None
        topic, selected_ids = _local_topic(req, titles)
        if not (_UNRELATED_TASK.search(words) or _CALCULATION.search(req.question)):
            fields = _fields(words)
            fact = None
            if restaurant:
                site, dining = restaurant
                fact = _fact_chunk(site, dining, fields)
                selected_ids = {site.id}
            elif len(selected_ids) == 1 and not re.search(r"\b(quan an|nha hang|quan ngon|ca phe)\b", words):
                site = next(s for s in sites if s.id in selected_ids)
                fact = _fact_chunk(site, None, fields)
            focused = [fact] if fact else _catalog_matches(words, sites, selected_ids)
            if focused:
                topic = "catalog"
                selected_ids = {ch.site_id for ch in focused}
        if topic == "clarify":
            return AiChatResponse(
                answer="Bạn muốn hỏi về địa điểm nào?", language="vi", mode="fallback"
            )
        if topic == "outside":
            return AiChatResponse(
                answer="Mình chỉ hỗ trợ các câu hỏi dựa trên dữ liệu công khai trong DiGo "
                       "và cách dùng DiGo. Bạn muốn khám phá địa điểm nào?",
                language="vi", mode="fallback",
            )
        # A rejected question or a fabricated earlier answer is never evidence.
        req = req.model_copy(update={"history": []})

    if selected_ids:
        sites = [site for site in sites if site.id in selected_ids]
    chunks_stmt = select(HeritageKnowledgeChunk).where(
        HeritageKnowledgeChunk.site_id.in_([site.id for site in sites])
    )
    if local:
        chunks_stmt = chunks_stmt.where(HeritageKnowledgeChunk.language == "vi")
    site_map: dict[str, HeritageSite] = {s.id: s for s in sites}

    chunks: list[Any] = [] if focused else list((await db.execute(chunks_stmt)).scalars().all())

    # If knowledge chunks table hasn't been seeded yet, synthesize in-memory chunks seamlessly
    if not focused and not chunks and sites:
        ephemeral: list[Any] = []
        for s in sites:
            for idx, item in enumerate(build_chunks_for_site(s, s.restaurants)):
                ephemeral.append(
                    HeritageKnowledgeChunk(
                        id=f"ephemeral-{s.id}-{idx}",
                        site_id=item["site_id"],
                        language=item["language"],
                        source_type=item["source_type"],
                        content=item["content"],
                        embedding_json=None,
                    )
                )
        chunks = ephemeral

    scope = req.site_id
    if vietnamese:
        scope = next(iter(selected_ids)) if len(selected_ids) == 1 else None
    query_embedding: Optional[list[float]] = None
    food = False
    if local:
        food = bool(re.search(
            r"\b(quan an|quan ngon|nha hang|mon an|mon ngon|an gi|am thuc|dac san|"
            r"an uong|ca phe|bun|com tam|banh mi|quan pho|an sang|an trua|an toi)\b",
            " ".join(tokenize(req.question)),
        ))
        chunks = [
            ch for ch in chunks if ch.language == "vi" and (food or ch.source_type != "restaurant")
        ]
    elif settings.has_gemini and any(getattr(c, "embedding_json", None) for c in chunks):
        query_embedding = await generate_embedding(req.question)

    retrieved = focused or hybrid_rrf_rank(
        chunks,
        query=req.question,
        language=req.language,
        site_map=site_map,
        site_id=scope,
        query_embedding=query_embedding,
        lat=req.lat,
        lng=req.lng,
        top_k=TOP_K_CHUNKS,
    )

    # Identify primary site & nearby restaurants for grounding and fallback metadata
    primary_site: Optional[HeritageSite] = None
    if scope and scope in site_map:
        primary_site = site_map[scope]
    elif retrieved and retrieved[0].site_id in site_map:
        primary_site = site_map[retrieved[0].site_id]

    primary_restaurants: list[Restaurant] = []
    if primary_site is not None and (not local or food):
        primary_restaurants = sorted(
            list(primary_site.restaurants or []),
            key=lambda r: -float(r.rating),
        )

    if local and primary_site and not focused:
        # Read price and hours from the current record even if reindexing is pending.
        summary = next((c for c in build_chunks_for_site(primary_site, [])
                        if c["language"] == "vi" and c["source_type"] == "summary"), None)
        if summary:
            fresh = RetrievedChunk(
                chunk_id="live-summary", site_id=primary_site.id,
                site_name=get_localized_site_name(primary_site, "vi"), language="vi",
                source_type="summary", content=summary["content"],
                rrf_score=retrieved[0].rrf_score if retrieved else 0,
                lexical_score=0, semantic_score=0,
            )
            retrieved = [fresh] + [
                ch for ch in retrieved
                if not (ch.site_id == primary_site.id and ch.source_type == "summary")
            ]

    if local and food and not focused and not re.search(
        r"\b(lich su|kien truc|gia ve|tham quan|lich trinh|lo trinh)\b", words
    ):
        dining = [ch for ch in retrieved if ch.source_type == "restaurant"]
        if dining:
            retrieved = dining

    citations = [
        ChatCitation(
            site_id=ch.site_id,
            site_name=ch.site_name,
            source_type=ch.source_type,
            snippet=ch.content[:220] + ("..." if len(ch.content) > 220 else ""),
            score=ch.rrf_score,
        )
        for ch in retrieved[:3]
    ]

    if focused and focused[0].chunk_id.startswith("fact-") and "ticket" in fields:
        return AiChatResponse(
            answer="\n".join(ch.content for ch in focused), mode="fallback", language="vi",
            citations=citations, suggested_questions=_default_suggested_questions("vi", focused[0].site_name),
        )
    if local:
        if concise:
            req = req.model_copy(update={"question": req.question + " Chỉ trả lời đúng một câu ngắn."})
        answer = await generate_vietnamese(req, [ch.content for ch in retrieved[:3]]) if retrieved else None
        if answer:
            if concise:
                answer = re.split(r"(?<=[!?])\s+|(?<=[a-zà-ỹ]\.)\s+", answer, maxsplit=1)[0]
            return AiChatResponse(
                answer=answer, language="vi", citations=citations,
                suggested_questions=_default_suggested_questions("vi", retrieved[0].site_name),
                mode="ollama",
            )
        # Do not retry a local conversation with a cloud provider.
        gemini_result = None
    else:
        gemini_result = await _generate_with_gemini(req, retrieved, primary_site, primary_restaurants)
    if gemini_result is not None:
        answer_text, suggested = gemini_result
        if not suggested:
            s_name = get_localized_site_name(primary_site, req.language) if primary_site else None
            suggested = _default_suggested_questions(req.language, s_name)
        return AiChatResponse(
            answer=answer_text,
            language=req.language,
            citations=citations,
            suggested_questions=suggested,
            mode="gemini",
        )

    if focused:
        return AiChatResponse(
            answer=focused[0].content, language="vi", citations=citations, mode="fallback",
            suggested_questions=_default_suggested_questions("vi", focused[0].site_name),
        )

    # Smart structured fallback (always reliable without API key / quota)
    fallback_answer, suggested = build_structured_fallback_answer(
        question=req.question,
        language=req.language,
        retrieved=retrieved,
        primary_site=primary_site,
        primary_restaurants=primary_restaurants,
    )
    return AiChatResponse(
        answer=fallback_answer,
        language=req.language,
        citations=citations,
        suggested_questions=suggested,
        mode="fallback",
    )
