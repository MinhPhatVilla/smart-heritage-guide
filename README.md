# Smart Heritage Guide — Mobile App (React Native / Expo) & AI Backend (FastAPI + Supabase)

Hệ thống hướng dẫn viên di sản thông minh TP.HCM (thuyết minh 5 ngôn ngữ `VI/EN/FR/ZH/JA`, định vị GPS, bản đồ & dẫn đường đi bộ, chụp ảnh lưu niệm, bảng xếp hạng thời gian đi bộ và 3 trụ cột AI).

## Chat tiếng Việt với Qwen3.5 và Ollama

Chạy `npm run dev:ai` trong thư mục `smart-heritage-guide` khi máy đã có [Ollama](https://ollama.com/download) và các phụ thuộc của dự án. Lệnh dùng model `qwen3.5:2b-q4_K_M` trên máy chạy FastAPI, chỉ tải nếu chưa có. Trước khi mở FastAPI và Expo, lệnh kiểm tra câu trả lời về thành phố nơi có Dinh Độc Lập. Nếu đổi cấu hình model, dừng lệnh cũ và chạy lại để nạp cấu hình mới.

Chat tiếng Việt tra cứu dữ liệu công khai trong danh mục DiGo, gồm cả nhân vật, sự kiện trong bài thuyết minh, chú thích ảnh, thông tin tham quan, quán ăn và món ăn. Người dùng có thể hỏi trực tiếp bằng một cụm từ trong dữ liệu. Khi câu hỏi thiếu tên địa điểm, DiGo dùng ngữ cảnh phù hợp hoặc hỏi lại. Câu hỏi ngoài phạm vi nhận lời nhắc ngắn, không kèm nguồn địa điểm.

Trong **Hướng dẫn DiGo**, chọn tiếng Việt, tắt **Tra cứu ngoại tuyến** nếu có và hỏi “Dinh Độc Lập do ai thiết kế?”. Nhãn **Ollama · Tư liệu DiGo** cho biết mô hình đã trả lời. Nhãn **Tra cứu danh mục DiGo** cho biết ứng dụng trả lời trực tiếp từ danh mục. Ví dụ, hỏi “Thành phố HCM gồm những địa điểm nào?” để xem số lượng và gợi ý theo khu vực, rồi hỏi “Còn Quận 1 thì sao?” để thu hẹp danh sách. Hỏi “Liệt kê tất cả địa điểm ở TP.HCM” để xem toàn bộ. Điện thoại chỉ cần kết nối đến FastAPI, không cần mở cổng Ollama cho mạng LAN.

`npm run dev` vẫn chạy bình thường và không tự tải model. Với `APP_ENV=development`, FastAPI thử Ollama cho tiếng Việt và dùng danh mục nếu không kết nối được. Các ngôn ngữ khác giữ luồng Gemini và danh mục. Trong môi trường khác, đặt `OLLAMA_ENABLED=true` trong `backend/.env` để bật. Đặt `OLLAMA_ENABLED=false` để dùng lại luồng Gemini cho mọi ngôn ngữ với `npm run dev`. Lệnh `dev:ai` luôn bật Ollama và chỉ tự khởi động trên máy cục bộ.

Có thể đổi `OLLAMA_CHAT_MODEL` trong `backend/.env` thành `qwen3.5:0.8b` để thử cùng câu hỏi với model khác. `OLLAMA_BASE_URL` mặc định là `http://127.0.0.1:11434` trên máy chạy FastAPI. Máy chủ triển khai từ xa cần dịch vụ Ollama mà chính máy chủ đó truy cập được.

Để so sánh hai model đã tải, chạy `python -m scripts.compare_ollama` trong `backend` với môi trường Python của dự án. Công cụ dùng cùng bốn câu hỏi trên SQLite tạm, in câu trả lời, nguồn và thời gian sau khi nạp từng model. Chỉ đánh giá câu có nhãn `ollama`. Câu cuối kiểm tra cách model xử lý thông tin thiếu trong danh mục.

## Cấu trúc dự án

```text
smart-heritage-guide/
├── .github/workflows/ci.yml   # GitHub Actions CI kiểm tra tự động (Standards, Backend, Mobile)
├── mobile/                    # Ứng dụng di động React Native (Expo SDK 58 + TypeScript)
├── backend/                   # Máy chủ FastAPI + Supabase (PostgreSQL/PostGIS/pgvector/Auth/Storage) + Gemini AI
├── docs/                      # Tài liệu kiến trúc, CSDL, 3 trụ cột AI & đặc tả API (Markdown)
└── CONTRIBUTING.md            # Bộ quy tắc kiến trúc, font chữ, bảo mật & làm việc nhóm (GitHub Flow)
```

> 📌 **Dành cho thành viên trong nhóm:** Vui lòng đọc kỹ [CONTRIBUTING.md](./CONTRIBUTING.md) và bộ tài liệu kiến trúc tại [docs/README.md](./docs/README.md) trước khi tạo nhánh mới hoặc mở Pull Request.

## Tính năng nổi bật

- **Ứng dụng Mobile (`mobile/`)**: Chạy mượt trên **Expo Go (Android/iOS)** và **Expo Web**, hoạt động **Offline-first**.
  - 20 di tích lịch sử TP.HCM + quán ăn đặc sản gần đó có đánh giá cao.
  - Thuyết minh giọng nói 5 ngôn ngữ (`expo-speech`) đồng bộ phụ đề.
  - Định vị GPS (`expo-location`), cảnh báo & tự đọc khi đến gần `< 150m`, bản đồ 4 chế độ + dẫn đường đi bộ.
  - Camera chụp ảnh lưu niệm có dấu tem di sản (`expo-camera` / `expo-image-picker`), nhật ký hành trình & bảng xếp hạng thời gian đi bộ.
- **Backend Thông minh (`backend/`)**:
  1. **Gợi ý ngữ cảnh & Lập lịch trình đi bộ tối ưu (Nearest-Neighbor + 2-Opt)** có giải thích lý do và tự chèn điểm ăn uống theo khung giờ.
  2. **Trợ lý AI Hướng dẫn viên Hỏi–Đáp RAG 5 ngôn ngữ** (Hybrid Retrieval + Gemini 2.5 Flash + fallback cục bộ).
  3. **Vision AI nhận diện di tích qua Camera** & **Xác thực chống gian lận GPS/tốc độ đi bộ (Anti-Fake Check-in)** cho Bảng xếp hạng Cộng đồng & 6 Huy hiệu thành tựu tự động.
  4. **Routing Proxy + Cache** (OSRM → Goong Direction → Fallback) và **Admin CRUD** trên Swagger `/docs`.

## Hướng dẫn chạy nhanh

### 1. Chạy Backend (FastAPI)
```bash
cd backend
py -m venv .venv
.venv\Scripts\pip.exe install -r requirements.txt
.venv\Scripts\uvicorn.exe app.main:app --reload --host 0.0.0.0 --port 8000
```
- Swagger UI: `http://localhost:8000/docs`
- Kiểm thử: `.venv\Scripts\python.exe -m pytest -v` (40/40 tests)

### 2. Chạy Mobile App (Expo)
```bash
cd mobile
npm install
npx expo start        # Quét QR bằng ứng dụng Expo Go (Android/iOS)
# Hoặc chạy thử trên trình duyệt:
npm run web
```
- Kiểm thử: `npm run typecheck && npm run test`
