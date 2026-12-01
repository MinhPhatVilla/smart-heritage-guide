"""Idempotent seeder for realistic community explorer accounts to populate the Global Leaderboard.

Creates 15 diverse user accounts (password: `Explorer@2026`) with verified walking journeys,
authentic site reviews, and unlocked achievement badges across Greater HCMC.

Usage:
    python -m scripts.seed_leaderboard_users
"""

from __future__ import annotations

import asyncio
import json
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy import select

from app.core.database import AsyncSessionLocal, init_db
from app.core.security import hash_password
from app.models.entities import Badge, HeritageSite, Profile, UserBadge, VisitedJourney

DEFAULT_EXPLORER_PASSWORD = "Explorer@2026"

COMMUNITY_EXPLORERS: list[dict[str, Any]] = [
    {
        "email": "hoangnam@smartheritage.vn",
        "display_name": "Nguyễn Hoàng Nam",
        "preferred_language": "vi",
        "preferred_categories": ["monument", "museum", "imperial"],
        "walking_seconds": 19450,
        "walking_meters": 22680,
        "sites": [
            ("dinh-doc-lap", "Không gian lịch sử hào hùng, hướng dẫn âm thanh rất chi tiết.", 5),
            ("bao-tang-chung-tich-chien-tranh", "Xúc động và nhiều tư liệu quý hiếm.", 5),
            ("nha-tho-duc-ba-sai-gon", "Kiến trúc Pháp cổ điển nổi bật giữa trung tâm Quận 1.", 5),
            ("buu-dien-trung-tam-sai-gon", "Mái vòm và bản đồ cổ tuyệt đẹp.", 5),
            ("ben-nha-rong", "Gió sông mát rượi, trưng bày rất trang trọng.", 5),
            ("nha-hat-thanh-pho-hcm", "Chụp hình buổi tối lên đèn cực kỳ lộng lẫy.", 5),
            ("bao-tang-my-thuat-tphcm", "Gạch bông cổ và kiến trúc Đông Dương rất nghệ.", 5),
            ("cho-ben-thanh", "Nhộn nhịp, nhiều món ăn truyền thống ngon.", 4),
            ("chua-ba-thien-hau", "Kiến trúc Chợ Lớn cổ kính và thanh tịnh.", 5),
            ("dia-dao-cu-chi", "Trải nghiệm chui địa đạo thực tế không thể quên.", 5),
            ("bach-dinh-vung-tau", "View biển Bãi Trước từ đồi Lớn quá đẹp!", 5),
            ("hai-dang-vung-tau", "Đường lên hải đăng mát rượi, ngắm trọn thành phố biển.", 5),
        ],
        "badges": ["first_step", "district1_master", "museum_lover", "walking_marathon", "saigon_explorer", "heritage_photographer"],
    },
    {
        "email": "khanhlinh@smartheritage.vn",
        "display_name": "Trần Khánh Linh",
        "preferred_language": "vi",
        "preferred_categories": ["museum", "temple", "imperial"],
        "walking_seconds": 16820,
        "walking_meters": 19340,
        "sites": [
            ("bao-tang-my-thuat-tphcm", "Góc nào chụp ảnh cũng đẹp như phim điện ảnh.", 5),
            ("dinh-doc-lap", "Khuôn viên rộng, nên đi buổi sáng mát mẻ.", 5),
            ("buu-dien-trung-tam-sai-gon", "Gửi bưu thiếp ngay tại Bưu điện rất thú vị.", 5),
            ("bao-tang-lich-su-tphcm", "Bộ sưu tập Óc Eo và Champa cực kỳ giá trị.", 5),
            ("chua-ngoc-hoang", "Không gian linh thiêng, chạm khắc gỗ tinh xảo.", 5),
            ("lang-ong-ba-chieu", "Kiến trúc triều Nguyễn rất cổ kính giữa Bình Thạnh.", 5),
            ("chua-ba-thien-hau", "Khói hương trầm ấm và các tiểu tượng gốm sứ tuyệt đẹp.", 5),
            ("nha-hat-thanh-pho-hcm", "Tối dạo quanh công trường Lam Sơn rất chill.", 5),
            ("ben-nha-rong", "Nên ghé cuối chiều ngắm hoàng hôn sông Sài Gòn.", 5),
            ("tuong-chua-kito-vua-vung-tau", "Leo bậc thang hơi mệt nhưng lên tới đỉnh gió biển cực đã!", 5),
        ],
        "badges": ["first_step", "district1_master", "museum_lover", "walking_marathon", "saigon_explorer"],
    },
    {
        "email": "quocbao@smartheritage.vn",
        "display_name": "Lê Quốc Bảo",
        "preferred_language": "vi",
        "preferred_categories": ["monument", "ancient_town", "museum"],
        "walking_seconds": 14900,
        "walking_meters": 17650,
        "sites": [
            ("dinh-doc-lap", "Đi bộ từ Nguyễn Huệ qua rất tiện.", 5),
            ("bao-tang-chung-tich-chien-tranh", "Nên dành ít nhất 90 phút để đọc hết hiện vật.", 5),
            ("cho-ben-thanh", "Ăn bún mọc và chè ở đây siêu ngon.", 4),
            ("cho-binh-tay", "Kiến trúc tháp đồng hồ rất ấn tượng.", 5),
            ("ben-nha-rong", "Điểm dừng chân đầy ý nghĩa lịch sử.", 5),
            ("nha-tho-duc-ba-sai-gon", "Buổi sáng cuối tuần cực kỳ dễ chịu.", 5),
            ("buu-dien-trung-tam-sai-gon", "Kiến trúc vòm cổ điển hiếm có.", 5),
            ("dia-dao-cu-chi", "Rất xứng đáng đi trọn 1 ngày ngoại thành.", 5),
            ("chua-hoi-khanh-thu-dau-mot", "Bình Dương yên bình, tượng Phật nằm rất lớn.", 5),
        ],
        "badges": ["first_step", "district1_master", "museum_lover", "walking_marathon", "saigon_explorer"],
    },
    {
        "email": "thuha@smartheritage.vn",
        "display_name": "Phạm Thu Hà",
        "preferred_language": "vi",
        "preferred_categories": ["museum", "monument"],
        "walking_seconds": 12480,
        "walking_meters": 14220,
        "sites": [
            ("bao-tang-ao-dai", "Không gian miệt vườn Thủ Đức thanh bình, áo dài đẹp xuất sắc.", 5),
            ("bao-tang-my-thuat-tphcm", "Trưng bày nghệ thuật hiện đại và cổ điển hài hòa.", 5),
            ("dinh-doc-lap", "Kiến trúc hiện đại giữa thế kỷ 20 vẫn rất sang trọng.", 5),
            ("nha-tho-duc-ba-sai-gon", "Điểm check-in không thể thiếu khi tới Sài Gòn.", 5),
            ("buu-dien-trung-tam-sai-gon", "Thích nhất khung cửa sổ và quầy bưu chính cổ.", 5),
            ("nha-hat-thanh-pho-hcm", "Mặt tiền chạm khắc tinh tế.", 5),
            ("bao-tang-lich-su-tphcm", "Gần Thảo Cầm Viên nên đi kết hợp rất tiện.", 5),
            ("nha-co-tran-van-ho-thu-dau-mot", "Nhà cổ gỗ quý giữ gìn cực kỳ tốt.", 5),
        ],
        "badges": ["first_step", "district1_master", "museum_lover", "walking_marathon", "saigon_explorer"],
    },
    {
        "email": "kenjisato@smartheritage.vn",
        "display_name": "Kenji Sato · Tokyo",
        "preferred_language": "ja",
        "preferred_categories": ["museum", "imperial", "ancient_town"],
        "walking_seconds": 11200,
        "walking_meters": 13150,
        "sites": [
            ("dinh-doc-lap", "日本語音声ガイドがとても分かりやすかったです！", 5),
            ("buu-dien-trung-tam-sai-gon", "歴史ある建築が素晴らしい。", 5),
            ("bao-tang-chung-tich-chien-tranh", "深い学びがありました。", 5),
            ("cho-ben-thanh", "活気があって楽しい市場です。", 4),
            ("nha-hat-thanh-pho-hcm", "夜のライトアップが最高でした。", 5),
            ("ben-nha-rong", "川沿いの景色がきれいでした。", 5),
            ("bach-dinh-vung-tau", "海が見える素敵な歴史建築です。", 5),
        ],
        "badges": ["first_step", "district1_master", "museum_lover", "walking_marathon", "saigon_explorer"],
    },
    {
        "email": "giahuy@smartheritage.vn",
        "display_name": "Võ Gia Huy",
        "preferred_language": "vi",
        "preferred_categories": ["monument", "temple"],
        "walking_seconds": 9850,
        "walking_meters": 11640,
        "sites": [
            ("dinh-doc-lap", "Đi cùng nhóm bạn cuối tuần, rất đáng trải nghiệm.", 5),
            ("nha-tho-duc-ba-sai-gon", "Uống cà phê bệt ngay bên cạnh cực kỳ đúng chất Sài Gòn.", 5),
            ("buu-dien-trung-tam-sai-gon", "Rất đông khách quốc tế nhưng vẫn giữ được nét cổ.", 5),
            ("bao-tang-chung-tich-chien-tranh", "Khu trưng bày ngoài trời rất ấn tượng.", 5),
            ("ben-nha-rong", "Bãi đậu xe rộng, tham quan nhanh gọn.", 4),
            ("hai-dang-vung-tau", "Lên đây ăn sữa chua cô Tiên chuẩn bài!", 5),
        ],
        "badges": ["first_step", "district1_master", "walking_marathon", "saigon_explorer"],
    },
    {
        "email": "clairemartin@smartheritage.vn",
        "display_name": "Claire Martin · Paris",
        "preferred_language": "fr",
        "preferred_categories": ["imperial", "museum", "monument"],
        "walking_seconds": 8940,
        "walking_meters": 10480,
        "sites": [
            ("buu-dien-trung-tam-sai-gon", "Architecture coloniale magnifique, audio guide très fluide.", 5),
            ("nha-tho-duc-ba-sai-gon", "Superbe cathédrale en briques rouges au cœur de Saïgon.", 5),
            ("nha-hat-thanh-pho-hcm", "Très élégant en fin d'après-midi.", 5),
            ("dinh-doc-lap", "Visite incontournable, jardins très agréables.", 5),
            ("bao-tang-my-thuat-tphcm", "Superbe bâtiment jaune et très belle collection.", 5),
            ("chua-ba-thien-hau", "Atmosphère authentique dans Cholon.", 5),
        ],
        "badges": ["first_step", "district1_master", "museum_lover", "walking_marathon"],
    },
    {
        "email": "ngocmai@smartheritage.vn",
        "display_name": "Đặng Ngọc Mai",
        "preferred_language": "vi",
        "preferred_categories": ["temple", "ancient_town", "museum"],
        "walking_seconds": 7620,
        "walking_meters": 8920,
        "sites": [
            ("chua-ngoc-hoang", "Đi lễ đầu tuần rất bình an.", 5),
            ("chua-ba-thien-hau", "Kiến trúc gỗ và gốm cổ tuyệt mỹ.", 5),
            ("lang-ong-ba-chieu", "Gần chợ Bà Chiểu ăn xôi gà rồi ghé tham quan.", 5),
            ("dinh-doc-lap", "Bản đồ 3D dẫn đường rất chuẩn.", 5),
            ("bao-tang-my-thuat-tphcm", "Rất nhiều góc sống ảo vintage.", 5),
        ],
        "badges": ["first_step", "district1_master", "saigon_explorer"],
    },
    {
        "email": "thanhtung@smartheritage.vn",
        "display_name": "Bùi Thanh Tùng",
        "preferred_language": "vi",
        "preferred_categories": ["monument", "museum"],
        "walking_seconds": 6740,
        "walking_meters": 7850,
        "sites": [
            ("dinh-doc-lap", "Rất thích phần thuyết minh lịch sử chi tiết.", 5),
            ("bao-tang-chung-tich-chien-tranh", "Nên đi buổi sáng để đỡ đông.", 5),
            ("buu-dien-trung-tam-sai-gon", "Gần nhiều quán ăn ngon trung tâm.", 4),
            ("cho-ben-thanh", "Mua quà lưu niệm tiện lợi.", 4),
            ("nha-hat-thanh-pho-hcm", "Khu vực đi bộ sạch đẹp.", 5),
        ],
        "badges": ["first_step", "district1_master", "saigon_explorer"],
    },
    {
        "email": "phuongthao@smartheritage.vn",
        "display_name": "Hoàng Phương Thảo",
        "preferred_language": "vi",
        "preferred_categories": ["museum", "imperial"],
        "walking_seconds": 5890,
        "walking_meters": 6710,
        "sites": [
            ("bao-tang-my-thuat-tphcm", "Trời mưa ghé bảo tàng vừa mát vừa hay.", 5),
            ("bao-tang-lich-su-tphcm", "Kiến trúc cổ kính, không gian yên tĩnh.", 5),
            ("nha-tho-duc-ba-sai-gon", "Chụp hình sáng sớm nắng đẹp.", 5),
            ("buu-dien-trung-tam-sai-gon", "Ngay đối diện nhà thờ, đi bộ 1 phút.", 5),
        ],
        "badges": ["first_step", "museum_lover"],
    },
    {
        "email": "minhkhoi@smartheritage.vn",
        "display_name": "Ngô Minh Khôi",
        "preferred_language": "vi",
        "preferred_categories": ["monument", "ancient_town"],
        "walking_seconds": 4950,
        "walking_meters": 5640,
        "sites": [
            ("ben-nha-rong", "Đi bộ dọc Bến Bạch Đằng sang rất thoáng.", 5),
            ("dinh-doc-lap", "Không gian xanh mát ngay trung tâm.", 5),
            ("cho-ben-thanh", "Chợ đêm bên hông rất vui.", 4),
            ("nha-hat-thanh-pho-hcm", "Gần tuyến Metro số 1 siêu tiện.", 5),
        ],
        "badges": ["first_step", "district1_master"],
    },
    {
        "email": "thuyduong@smartheritage.vn",
        "display_name": "Đỗ Thùy Dương",
        "preferred_language": "vi",
        "preferred_categories": ["temple", "museum"],
        "walking_seconds": 4120,
        "walking_meters": 4680,
        "sites": [
            ("chua-ba-thien-hau", "Rất linh thiêng và cổ kính.", 5),
            ("cho-binh-tay", "Ghé mua mứt và thưởng thức dimsum.", 5),
            ("bao-tang-my-thuat-tphcm", "Mê mẩn kiến trúc cầu thang gỗ ở đây.", 5),
        ],
        "badges": ["first_step"],
    },
    {
        "email": "anhtuan@smartheritage.vn",
        "display_name": "Lý Anh Tuấn",
        "preferred_language": "vi",
        "preferred_categories": ["monument"],
        "walking_seconds": 3180,
        "walking_meters": 3620,
        "sites": [
            ("dinh-doc-lap", "Lần đầu dùng app đi bộ xác thực GPS rất mượt.", 5),
            ("buu-dien-trung-tam-sai-gon", "Kiến trúc đẹp vượt thời gian.", 5),
            ("nha-tho-duc-ba-sai-gon", "Trung tâm Q.1 đi bộ quá tiện.", 5),
        ],
        "badges": ["first_step", "district1_master"],
    },
    {
        "email": "baongoc@smartheritage.vn",
        "display_name": "Phan Bảo Ngọc",
        "preferred_language": "vi",
        "preferred_categories": ["museum", "temple"],
        "walking_seconds": 2150,
        "walking_meters": 2480,
        "sites": [
            ("bao-tang-chung-tich-chien-tranh", "Rất nhiều câu chuyện lịch sử đáng nhớ.", 5),
            ("dinh-doc-lap", "Điểm dừng chân đầu tiên trong hành trình khám phá Sài Gòn.", 5),
        ],
        "badges": ["first_step"],
    },
    {
        "email": "giakiet@smartheritage.vn",
        "display_name": "Trương Gia Kiệt",
        "preferred_language": "vi",
        "preferred_categories": ["ancient_town", "monument"],
        "walking_seconds": 1320,
        "walking_meters": 1540,
        "sites": [
            ("cho-ben-thanh", "Mới bắt đầu trải nghiệm đi bộ khám phá di sản!", 5),
        ],
        "badges": ["first_step"],
    },
]


async def seed_leaderboard_users() -> dict[str, Any]:
    await init_db()
    now = datetime.now(timezone.utc)
    pw_hash = hash_password(DEFAULT_EXPLORER_PASSWORD)

    created_users = 0
    updated_users = 0
    created_journeys = 0
    created_badges = 0

    async with AsyncSessionLocal() as session:
        valid_site_ids = set((await session.execute(select(HeritageSite.id))).scalars().all())
        valid_badge_codes = set((await session.execute(select(Badge.code))).scalars().all())

        for rank_idx, spec in enumerate(COMMUNITY_EXPLORERS):
            email = spec["email"].strip().lower()
            existing = (
                await session.execute(select(Profile).where(Profile.email == email))
            ).scalar_one_or_none()

            valid_visits = [s for s in spec["sites"] if s[0] in valid_site_ids]
            sites_count = len(valid_visits)

            if existing is None:
                user_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, email))
                profile = Profile(
                    id=user_id,
                    email=email,
                    password_hash=pw_hash,
                    display_name=spec["display_name"],
                    role="user",
                    preferred_language=spec["preferred_language"],
                    preferred_categories=spec["preferred_categories"],
                    total_verified_walking_seconds=int(spec["walking_seconds"]),
                    total_verified_walking_meters=int(spec["walking_meters"]),
                    verified_sites_count=sites_count,
                )
                session.add(profile)
                await session.flush()
                created_users += 1
            else:
                profile = existing
                profile.display_name = spec["display_name"]
                profile.total_verified_walking_seconds = max(
                    int(profile.total_verified_walking_seconds or 0),
                    int(spec["walking_seconds"]),
                )
                profile.total_verified_walking_meters = max(
                    int(profile.total_verified_walking_meters or 0),
                    int(spec["walking_meters"]),
                )
                profile.verified_sites_count = max(
                    int(profile.verified_sites_count or 0),
                    sites_count,
                )
                updated_users += 1

            # Seed missing VisitedJourney records cleanly (idempotent per user + site)
            existing_site_ids = set(
                (
                    await session.execute(
                        select(VisitedJourney.site_id).where(VisitedJourney.user_id == profile.id)
                    )
                ).scalars().all()
            )
            per_sec = max(480, int(spec["walking_seconds"] // max(1, sites_count)))
            per_m = max(600, int(spec["walking_meters"] // max(1, sites_count)))

            for v_idx, (site_id, note, rating) in enumerate(valid_visits):
                if site_id in existing_site_ids:
                    continue
                session.add(
                    VisitedJourney(
                        id=str(uuid.uuid5(uuid.NAMESPACE_URL, f"seed-journey:{email}:{site_id}")),
                        user_id=profile.id,
                        site_id=site_id,
                        visited_at=now - timedelta(days=v_idx + 1, hours=rank_idx),
                        walking_duration_seconds=per_sec,
                        walking_distance_meters=per_m,
                        route_coordinates=[[10.7750, 106.6960], [10.7769, 106.6953]],
                        user_note=note,
                        user_rating=rating,
                        verification_status="verified",
                        verification_score=92.0,
                        verification_details={
                            "geofence_ok": True,
                            "speed_ok": True,
                            "continuity_ok": True,
                            "seed_leaderboard": True,
                        },
                    )
                )
                created_journeys += 1

            # Seed missing UserBadge rows cleanly
            existing_badges = set(
                (
                    await session.execute(
                        select(UserBadge.badge_code).where(UserBadge.user_id == profile.id)
                    )
                ).scalars().all()
            )
            for b_code in spec["badges"]:
                if b_code in valid_badge_codes and b_code not in existing_badges:
                    session.add(
                        UserBadge(
                            id=str(uuid.uuid5(uuid.NAMESPACE_URL, f"seed-badge:{email}:{b_code}")),
                            user_id=profile.id,
                            badge_code=b_code,
                            unlocked_at=now - timedelta(days=1),
                        )
                    )
                    created_badges += 1

        await session.commit()

        # Verify total ranked users in DB
        total_ranked = len(
            (
                await session.execute(
                    select(Profile.id).where(Profile.verified_sites_count > 0)
                )
            ).scalars().all()
        )

    return {
        "created_users": created_users,
        "updated_users": updated_users,
        "created_journeys": created_journeys,
        "created_badges": created_badges,
        "total_ranked_users_in_db": total_ranked,
        "default_password": DEFAULT_EXPLORER_PASSWORD,
    }


def main() -> None:
    stats = asyncio.run(seed_leaderboard_users())
    print(json.dumps(stats, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
