from unittest.mock import patch

import httpx
import pytest

from app.schemas.dto import AiChatRequest
from app.services.ollama_service import generate_vietnamese
from app.services.rag_service import _food_query


@pytest.mark.parametrize("data", [
    {},
    {"done": True, "message": None},
    {"done": False, "message": {"content": "Đang trả lời"}},
    {"done": True, "message": {"content": "  "}},
    {"done": True, "message": {"content": "Đ. Đ. Đ. Đ. Đ. Đ. Đ. Đ."}},
    {"done": True, "message": {"content": "Giá vé 900.000đ"}},
    {"done": True, "done_reason": "length", "message": {"content": "Dinh"}},
])
async def test_bad_response_reverts_to_catalog(data):
    response = httpx.Response(200, request=httpx.Request("POST", "http://localhost"), json=data)
    with patch.object(httpx.AsyncClient, "post", return_value=response):
        assert await generate_vietnamese(
            AiChatRequest(question="Giá vé?"), ["Dinh Độc Lập. Giá vé 40.000đ."]
        ) is None


async def test_no_context_or_non_vietnamese_skips_ollama():
    with patch.object(httpx.AsyncClient, "post") as post:
        assert await generate_vietnamese(AiChatRequest(question="Giá vé?"), []) is None
        assert await generate_vietnamese(AiChatRequest(question="Hours?", language="en"), ["Test"]) is None
        post.assert_not_called()


def test_food_query_word_boundaries():
    assert _food_query("Có quán ăn nào gần đây?")
    assert not _food_query("Bảo tàng Chứng tích Chiến tranh có gì nổi bật?")


async def test_greeting_avoids_arbitrary_site(monkeypatch):
    from app.core.config import settings
    from app.services.rag_service import answer_heritage_question
    from unittest.mock import AsyncMock

    monkeypatch.setattr(settings, "OLLAMA_ENABLED", True)
    db = AsyncMock()
    with patch("app.services.rag_service.generate_vietnamese", return_value="Xin chào bạn!"):
        result = await answer_heritage_question(db, AiChatRequest(question="Xin chào!"))
    assert result.mode == "ollama" and not result.citations
    db.execute.assert_not_called()


@pytest.mark.parametrize("question", [
    "Tại sao bầu trời có màu xanh?", "12 nhân 8 bằng bao nhiêu?",
    "Thủ đô Nhật Bản là gì?", "Cảm ơn bạn!", "Viết một đoạn code Python",
    "Kiến trúc máy tính là gì?", "Giá vé máy bay Hà Nội?",
    "Lộ trình học lập trình", "Gần đây có tin gì mới?",
])
def test_new_topic_does_not_inherit_map_pin(question):
    from app.services.rag_service import _local_topic

    req = AiChatRequest(question=question, site_id="dinh-doc-lap", history=[
        {"role": "user", "content": "Địa chỉ Chợ Bến Thành?"}
    ])
    assert _local_topic(req, {"dinh-doc-lap": "dinh doc lap", "cho-ben-thanh": "cho ben thanh"}) == ("outside", set())


@pytest.mark.parametrize("question,topic,ids", [
    ("Giá vé bao nhiêu?", "catalog", {"dinh-doc-lap"}),
    ("Chợ Bến Thành ở đâu?", "catalog", {"cho-ben-thanh"}),
    ("Nha tho Duc Ba co gi noi bat?", "catalog", {"nha-tho-duc-ba-sai-gon"}),
    ("Quán ăn gần đây?", "catalog", {"dinh-doc-lap"}),
    ("Bảo tàng nào gần tôi?", "catalog", set()),
    ("Quanh Dinh Độc Lập và Chợ Bến Thành", "catalog", {"dinh-doc-lap", "cho-ben-thanh"}),
])
def test_catalog_topic(question, topic, ids):
    from app.services.rag_service import _local_topic

    req = AiChatRequest(question=question, site_id="dinh-doc-lap")
    assert _local_topic(req, {
        "dinh-doc-lap": "dinh doc lap", "cho-ben-thanh": "cho ben thanh",
        "nha-tho-duc-ba-sai-gon": "vuong cung thanh duong",
    }) == (topic, ids)


def test_missing_place_after_topic_change_asks_for_clarification():
    from app.services.rag_service import _local_topic

    req = AiChatRequest(question="Giá vé?", history=[
        {"role": "user", "content": "Dinh Độc Lập"},
        {"role": "user", "content": "Python là gì?"},
    ])
    assert _local_topic(req, {"dinh-doc-lap": "dinh doc lap"}) == ("clarify", set())


def test_rephrasing_cannot_reopen_an_unrelated_topic():
    from app.services.rag_service import _local_topic

    req = AiChatRequest(question="Giải thích ngắn gọn hơn", site_id="dinh-doc-lap", history=[
        {"role": "user", "content": "Dinh Độc Lập do ai thiết kế?"},
        {"role": "assistant", "content": "Ngô Viết Thụ."},
        {"role": "user", "content": "Tại sao bầu trời có màu xanh?"},
        {"role": "assistant", "content": "Do ánh sáng bị tán xạ."},
    ])
    assert _local_topic(req, {"dinh-doc-lap": "dinh doc lap"}) == ("clarify", set())
    req.history = req.history[:2]
    assert _local_topic(req, {"dinh-doc-lap": "dinh doc lap"}) == ("catalog", {"dinh-doc-lap"})
