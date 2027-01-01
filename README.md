# Smart Heritage Guide (DiGo) — Mobile App (React Native / Expo) & AI Backend (FastAPI + Supabase)

Hệ thống hướng dẫn viên du lịch di sản thông minh **DiGo** cho **TP. Hồ Chí Minh mở rộng** (Nội thành & Thủ Đức, Củ Chi & Cần Giờ, Bình Dương, Bà Rịa – Vũng Tàu, Côn Đảo): danh mục **115 điểm đến**, thuyết minh 5 ngôn ngữ (`VI/EN/FR/ZH/JA`), bản đồ cảnh báo thời tiết/ngập lụt/ùn tắc, gợi ý thích nghi theo ngữ cảnh, lập & điều chỉnh lịch trình 1–7 ngày, hỏi đáp RAG và xác minh hành trình đi bộ.

## Cấu trúc dự án

```text
smart-heritage-guide/
├── .github/workflows/ci.yml   # GitHub Actions CI kiểm tra tự động (Standards, Backend, Mobile)
├── scripts/                   # Script khởi chạy đồng thời Backend & Expo (npm run dev / dev:ai)
├── mobile/                    # Ứng dụng React Native (Expo SDK 58 + TypeScript, Offline-first)
├── backend/                   # Máy chủ FastAPI + SQLAlchemy / Supabase + AI (RAG, Vision, TTS)
├── docs/                      # Tài liệu kiến trúc, CSDL, thuật toán & đặc tả API (Markdown)
└── CONTRIBUTING.md            # Bộ quy tắc kiến trúc, bảo mật & quy trình GitHub Flow
```

> **Dành cho thành viên trong nhóm:** Vui lòng đọc [CONTRIBUTING.md](./CONTRIBUTING.md) và bộ tài liệu kỹ thuật tại [docs/README.md](./docs/README.md) trước khi tạo nhánh mới hoặc mở Pull Request.

## Tính năng nổi bật

- **Dữ liệu TP.HCM mở rộng & đồng bộ Backend ↔ Mobile**:
  - **115 điểm đến** thuộc 5 khu vực (Nội thành & Thủ Đức `54`, Bà Rịa – Vũng Tàu `35`, Bình Dương `12`, Côn Đảo `8`, Củ Chi & Cần Giờ `6`), tách riêng tuyến đảo Côn Đảo khỏi đất liền.
  - Quán ăn đặc sản gắn theo từng điểm đến (**406 lượt liên kết** trên thiết bị, **160 bản ghi** trong CSDL cục bộ `local_dev.db`, đã chuẩn hóa không còn trùng mã quán `res-vt-btr-1`).
  - Hoạt động **Offline-first** trên Expo Go (Android/iOS) và Expo Web, có bộ nhớ đệm RAM & nén ảnh/GZip.
- **Ba thuật toán thông minh cốt lõi** (đồng bộ logic giữa `backend/app/services/` và `mobile/src/`):
  1. **Xếp hạng điểm đến theo ngữ cảnh & MMR**: Kết hợp 6 tiêu chí chuẩn hóa (khoảng cách, độ mới, tương đồng sở thích/lịch sử, đánh giá Bayes, trạng thái mở cửa & phân hạng di sản, thời tiết 3 chế độ), trọng số thích nghi theo người dùng (gồm hành trình trung bình `≥ 5.000 m`), hệ số an toàn cảnh báo `h_safe` (không nhân lặp) và đa dạng hóa **MMR** (`λ_MMR = 0,78`).
  2. **Lập lịch trình nhiều ngày (1–7 ngày)**: Phân cụm **K-Medoids** (8 vòng lặp), xét **nhiều ca mở cửa** (`W_max = 20 phút`), ước lượng di chuyển có hệ số đường vòng `1,32`, giờ cao điểm & vùng cảnh báo theo đoạn (`1,85/1,45` ngập/phong tỏa, `1,65/1,35` ùn tắc, `1,40` bão), tối ưu **TOPTW + ILS** (6 vòng), phân bổ ngân sách (`45%` vé / `55%` ăn uống, hoặc `95%` vé khi không kèm bữa ăn) và chèn bữa ăn không chồng lấn giờ.
  3. **Tính lại lịch giữa chuyến (Mid-trip Replanning)**: Theo dõi độ lệch tiến độ `Δt`, giữ nguyên điểm đã hoàn thành/khóa/bỏ, dùng **vùng trễ (hysteresis)** cho ngưỡng mưa (`70%/60%`) và giao thông (`1,65/1,55`), đề xuất 4 nhánh điều chỉnh (*thêm điểm khi đi sớm/còn trống*, *nén thời lượng* `0,78×` sàn `0,68`, *dời toàn bộ sang ngày kế tiếp* khi chưa khởi hành, *đổi ngày theo thời tiết*).
- **Trải nghiệm du lịch, bản đồ & quản trị**:
  - **Bản đồ cảnh báo (`GET /map/hazards`)** hiển thị ngập lụt/ùn tắc/sự cố từ nguồn tự động và quản trị viên (không cho người dùng tự báo cáo), kết hợp **Routing Proxy + Cache** (OSRM → Goong → Fallback).
  - **Quản lý lịch trình cá nhân (`saved_itineraries`)**, đổi thứ tự điểm tham quan (`↑/↓`) có kiểm tra lại ca mở cửa, **check-in xác minh lượt ghé (Anti-Fake)** kèm ảnh minh chứng (`POST /journeys/check-in`), 6 huy hiệu & bảng xếp hạng đi bộ.
  - **Hỏi–Đáp RAG đa ngôn ngữ**, thuyết minh giọng nói TTS (`expo-speech` / API), nhận diện ảnh di tích (`Vision AI`) và phân quyền 4 vai trò (Khách, Người dùng, Biên tập viên, Quản trị viên).

## Chat tiếng Việt với Qwen3.5 và Ollama

Chạy `npm run dev:ai` trong thư mục `smart-heritage-guide` khi máy đã có [Ollama](https://ollama.com/download) và các phụ thuộc của dự án. Lệnh dùng model `qwen3.5:2b-q4_K_M` trên máy chạy FastAPI, chỉ tải nếu chưa có. Khi đổi `OLLAMA_CHAT_MODEL` hoặc `OLLAMA_BASE_URL` trong `backend/.env`, trình chạy kiểm tra model mới trước khi thay FastAPI. Nếu kiểm tra thất bại, backend đang chạy vẫn dùng cấu hình trước đó. Sửa và lưu lại cấu hình để thử lại.

Chat tiếng Việt tra cứu dữ liệu công khai trong danh mục DiGo, gồm cả nhân vật, sự kiện trong bài thuyết minh, chú thích ảnh, thông tin tham quan, quán ăn và món ăn. Người dùng có thể hỏi trực tiếp bằng một cụm từ trong dữ liệu. Khi câu hỏi thiếu tên địa điểm, DiGo dùng ngữ cảnh phù hợp hoặc hỏi lại. Câu hỏi ngoài phạm vi nhận lời nhắc ngắn, không kèm nguồn địa điểm.

Trong **Hướng dẫn DiGo**, chọn tiếng Việt, tắt **Tra cứu ngoại tuyến** nếu có và hỏi “Dinh Độc Lập do ai thiết kế?”. Nhãn **Ollama · Tư liệu DiGo** cho biết mô hình đã trả lời. Nhãn **Tra cứu danh mục DiGo** cho biết ứng dụng trả lời trực tiếp từ danh mục. Ví dụ, hỏi “Thành phố HCM gồm những địa điểm nào?” để xem số lượng và gợi ý theo khu vực, rồi hỏi “Còn Quận 1 thì sao?” để thu hẹp danh sách. Hỏi “Liệt kê tất cả địa điểm ở TP.HCM” để xem toàn bộ. Điện thoại chỉ cần kết nối đến FastAPI, không cần mở cổng Ollama cho mạng LAN.

`npm run dev` vẫn chạy bình thường và không tự tải model. Với `APP_ENV=development`, FastAPI thử Ollama cho tiếng Việt và dùng danh mục nếu không kết nối được. Các ngôn ngữ khác giữ luồng Gemini và danh mục. Trong môi trường khác, đặt `OLLAMA_ENABLED=true` trong `backend/.env` để bật. Đặt `OLLAMA_ENABLED=false` để dùng lại luồng Gemini cho mọi ngôn ngữ với `npm run dev`. Lệnh `dev:ai` luôn bật Ollama và chỉ tự khởi động trên máy cục bộ.

Có thể đổi `OLLAMA_CHAT_MODEL` trong `backend/.env` thành `qwen3.5:0.8b` để thử cùng câu hỏi với model khác. `OLLAMA_BASE_URL` mặc định là `http://127.0.0.1:11434` trên máy chạy FastAPI. Máy chủ triển khai từ xa cần dịch vụ Ollama mà chính máy chủ đó truy cập được.

Để so sánh hai model đã tải, chạy `python -m scripts.compare_ollama` trong `backend` với môi trường Python của dự án. Công cụ dùng cùng bốn câu hỏi trên SQLite tạm, in câu trả lời, nguồn và thời gian sau khi nạp từng model. Chỉ đánh giá câu có nhãn `ollama`. Câu cuối kiểm tra cách model xử lý thông tin thiếu trong danh mục.

## Hướng dẫn chạy nhanh

### 0. Chạy đồng thời Backend & Mobile (khuyên dùng)
```bash
npm run dev        # Khởi chạy FastAPI + Expo
npm run dev:ai     # Khởi chạy kèm Ollama (qwen3.5:2b-q4_K_M) cho chat tiếng Việt
```

Giữ terminal mở trong lúc phát triển. Các lệnh trên tự theo dõi thay đổi, kể cả khi chỉ dùng `npm run dev:backend` hoặc `npm run dev:web` cho phần tương ứng.

| Khi lưu thay đổi | Cách cập nhật |
| --- | --- |
| Mã React Native, TypeScript và giao diện web | Expo Fast Refresh cập nhật ứng dụng đang kết nối. |
| Cấu hình Expo, Metro, Babel hoặc `mobile/.env` | Trình chạy khởi động lại Expo trên cổng 8081. |
| `backend/app`, `backend/scripts`, `backend/.env` | FastAPI đọc lại mã và cấu hình trên cổng 8000. |
| File trong `backend/models` hoặc thư mục `TTS_MODELS_DIR` đã tồn tại | Sau khi ngừng ghi file khoảng 2 giây, FastAPI khởi động lại để bỏ cache model và âm thanh. |
| `demo_control.html` | Trang đang mở tự tải lại trong môi trường development hoặc local. |

Khởi động lại FastAPI sẽ xóa trạng thái mô phỏng trong RAM. Thay đổi thư viện native, cấu trúc cơ sở dữ liệu hay dữ liệu seed vẫn cần bước cài đặt, build hoặc migration tương ứng. Trình chạy không tự huấn luyện model hay cập nhật trọng số của một tag Ollama đã cài.

### 1. Chạy riêng Backend (FastAPI)
```bash
cd backend
py -m venv .venv
.venv\Scripts\pip.exe install -r requirements.txt
.venv\Scripts\uvicorn.exe app.main:app --reload --host 0.0.0.0 --port 8000
```
- Swagger UI: `http://localhost:8000/docs`
- Kiểm thử: `.venv\Scripts\python.exe -m pytest tests/ -q` (**120/120 tests** trên 16 tệp; 6 mô-đun thuật toán/cảnh báo/lưu lịch/anti-fake: **33/33** khi chạy độc lập)

### 2. Chạy riêng Mobile App (Expo)
```bash
cd mobile
npm install
npx expo start        # Quét QR bằng ứng dụng Expo Go (Android/iOS)
# Hoặc chạy thử trên trình duyệt:
npm run web
```
- Kiểm tra kiểu & kiểm thử: `npm run typecheck && npm run test` (`tsc --noEmit` 0 lỗi, Vitest **19/19 tệp — 94/94 tests**)
