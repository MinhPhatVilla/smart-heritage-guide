# Gemma 3 270M trên Android

DiGo dùng mô-đun Expo cục bộ và [LiteRT-LM cho Android](https://ai.google.dev/edge/litert-lm/android) trên CPU. Ứng dụng không đóng gói trọng số. Expo Go chỉ tra được danh mục có sẵn. Web và iOS tiếp tục dùng dịch vụ chat hiện tại.

## Cài trên thiết bị

1. Chuẩn bị Android SDK, JDK và máy Android arm64 có bật gỡ lỗi USB. Trong thư mục mobile, chạy `npx expo run:android` để tạo bản Android có mô-đun gốc. Để thử khi ngắt mạng hoàn toàn, dùng bản release với `npx expo run:android --variant release` để ứng dụng không cần Metro.
2. Mở Hướng dẫn DiGo bằng tiếng Việt, bật **Tra cứu ngoại tuyến**, chọn **Cài Gemma** rồi **Mở trang tải**. Trên [trang của LiteRT Community](https://huggingface.co/litert-community/gemma-3-270m-it/tree/main), đăng nhập và xem điều kiện truy cập của Google. Nếu đồng ý, tải đúng tệp `gemma3-270m-it-q8.litertlm` (khoảng 304 MB). Giữ tên tệp gốc. Chừa thêm dung lượng cho bản sao riêng trong ứng dụng.
3. Quay lại DiGo, chọn **Chọn tệp đã tải**. Mô-đun kiểm tra tên, kích thước và khả năng mở tệp bằng LiteRT-LM. Các kiểm tra này không xác thực nguồn gốc tệp. Chỉ dùng tệp chính thức.
4. Sau khi cài, có thể gỡ bản sao của DiGo từ **Gemma 270M**. Bản tải xuống bên ngoài ứng dụng vẫn còn.

## Kiểm tra

- Bật chế độ máy bay, bật tra cứu ngoại tuyến rồi hỏi “Dinh Độc Lập có lịch sử như thế nào?”. Kiểm tra nhãn **Gemma 3 · Trên máy** và mở nguồn. Nếu mô hình không chạy hoặc câu trả lời không qua bộ lọc, ứng dụng hiển thị tư liệu gốc với nhãn **Danh mục trên máy**.
- Hỏi tiếp “Giá vé và giờ mở cửa?” rồi đối chiếu với chi tiết địa điểm. Các trường này luôn được lấy từ danh mục. Dữ liệu có thể cũ khi chưa đồng bộ.
- Hỏi “Quán ăn gần Chợ Bến Thành?” để kiểm tra chuyển ngữ cảnh. Tắt chế độ ngoại tuyến để trở về chat máy chủ. Khi chuyển chế độ, ứng dụng xóa hội thoại đang hiển thị để tránh gửi lịch sử ngoại tuyến cho máy chủ.
- Chạy `npm test` và `npm run typecheck` trong thư mục mobile. Kiểm thử TypeScript dùng hàm sinh văn bản giả lập. Cần thiết bị để đánh giá tốc độ, bộ nhớ và câu trả lời tiếng Việt của mô hình thật.

Tra cứu sử dụng tên, từ khóa và ngữ cảnh của một địa điểm. Mỗi lượt sinh văn bản dùng một phiên LiteRT mới để giải phóng RAM sau khi trả lời. Chưa hỗ trợ lập lộ trình, tra thời tiết trực tiếp hoặc so sánh nhiều địa điểm trong chế độ này.
