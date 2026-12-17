"""Compare two installed Ollama models on an isolated DiGo catalog."""
import asyncio
import sys
from time import perf_counter

import httpx
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import settings
from app.core.database import Base
from app.schemas.dto import AiChatRequest
from app.services.rag_service import answer_heritage_question
from scripts.seed_supabase import seed_database

MODELS = ("qwen3.5:2b-q4_K_M", "qwen3.5:0.8b")
QUESTIONS = (
    "Dinh Độc Lập do ai thiết kế?",
    "Giờ mở cửa và giá vé Dinh Độc Lập?",
    "Quanh Chợ Bến Thành có quán ăn nào?",
    "Dinh Độc Lập đón chính xác bao nhiêu khách hôm qua?",
)


async def main():
    url = settings.OLLAMA_BASE_URL.rstrip("/")
    async with httpx.AsyncClient(trust_env=False, timeout=120) as client:
        try:
            response = await client.get(url + "/api/tags", timeout=3)
            response.raise_for_status()
        except httpx.HTTPError as exc:
            sys.exit(f"Không kết nối được Ollama tại {url} ({type(exc).__name__}).")
        names = {entry["name"].lower() for entry in response.json()["models"]}
        missing = [model for model in MODELS if model.lower() not in names]
        if missing:
            sys.exit("Chưa có đủ model. Chạy các lệnh sau trước khi so sánh\n" +
                     "\n".join("ollama pull " + model for model in missing))
        engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        try:
            async with engine.begin() as connection:
                await connection.run_sync(Base.metadata.create_all)
            async with async_sessionmaker(engine, expire_on_commit=False)() as db:
                await seed_database(session=db, generate_embeddings=False, seed_demo_users=False)
                settings.OLLAMA_ENABLED = True
                for model in MODELS:
                    settings.OLLAMA_CHAT_MODEL = model
                    print("\n", model)
                    warmup = await client.post(url + "/api/generate", json={
                        "model": model, "stream": False, "options": {"num_ctx": 4096},
                    })
                    warmup.raise_for_status()
                    for question in QUESTIONS:
                        start = perf_counter()
                        reply = await answer_heritage_question(db, AiChatRequest(question=question))
                        print(f"\n{question} [{reply.mode}, {perf_counter() - start:.2f}s]")
                        print(reply.answer)
                        print("Nguồn", ", ".join(dict.fromkeys(c.site_name for c in reply.citations)))
        finally:
            await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
