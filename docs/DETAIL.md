# Trung tâm Lắng nghe Mạng xã hội & Báo chí

Plugin dành cho **GenAI Platform** giúp đội ngũ truyền thông và Ban Lãnh đạo tổng hợp, lọc nhiễu, báo cáo và nhận cảnh báo dư luận từ báo chí Việt Nam cùng mạng xã hội cho **Sun Group** (toàn Tập đoàn, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc & APEC 2027), hỗ trợ bản tin nhanh 1 bước trong Chat và báo cáo lãnh đạo theo ngày đăng gốc.

## Tính năng nổi bật (v0.8.0)

- **Dashboard 3 tab ngay trên thanh bên trái GenAI Platform:**
  1. **Tổng quan & Luồng tin:** 4 thẻ KPI (Tổng tin đề cập, Điểm sức khỏe thương hiệu `/100`, Điểm nóng cần lưu ý — số cụm/tin rủi ro Cấp 2–3 trong kỳ, Tỷ lệ đột biến 24h), biểu đồ xu hướng Báo chí vs Mạng xã hội theo ngày đăng gốc `+07:00`, thanh phân bổ sắc thái, bộ lọc đa chiều (kênh, sắc thái, cấp độ, ẩn tin cũ đào lại, ẩn bài lan man, sắp xếp, tìm kiếm), lọc nhanh Rủi ro / Phản hồi khách / Tích cực và chỉnh nhanh nhãn AI tại chỗ (Human-in-the-loop). Điểm sức khỏe thương hiệu tính trên mọi bài đăng trong 7 ngày gần nhất, hiển thị `Dựa trên X/Y bài đã phân tích (7 ngày)`; dưới 20 bài đã phân tích thì hiển thị `Chưa đủ dữ liệu`.
     - **Khung xem nhanh cụm sự vụ (chỉ đọc):** nút **Xem nhanh** ở khối Điểm nóng mở khung hiển thị tiêu đề, cấp độ rủi ro, sắc thái, khoảng thời gian, số bài, tóm tắt, biểu đồ số bài theo ngày và danh sách bài báo gốc theo dòng thời gian (link mở tab mới). Ba nút bàn giao: **Mở trong Chat** (chuyển cụm tin + tóm tắt + danh sách bài sang Chat để soạn phát ngôn, Q&A, phản hồi khách hoặc góc PR), **Gửi cảnh báo Webhook** (có **Xem trước Webhook**; báo rõ nếu chưa cấu hình `CRISIS_WEBHOOK_URL`) và **Sao chép tóm tắt**. Khung không có quy trình quản lý hồ sơ.
  2. **Báo cáo Lãnh đạo & Định kỳ:** Tổng hợp theo ngày đăng gốc `+07:00`, hiển thị minh bạch nguồn chỉ số (`Lượt đọc SMCC.vn`, `Tiếp cận SocialHeat`, `Tương tác MXH`, hạng báo Tier 1/2/3), lưu lịch sử báo cáo và xuất Markdown / HTML 1 chạm.
  3. **Từ khóa, Nguồn & Cảnh báo:** Quản lý Watchlists, bật/tắt nguồn tin, cấu hình Webhook cảnh báo `CRISIS_WEBHOOK_URL` cùng các khóa API vào kho khóa của GenAI Platform và Sao lưu / Khôi phục dữ liệu JSON.
- **Mở trong Chat 1 chạm & Cảnh báo nổi toàn cục:** Chuyển ngữ cảnh cụm tin từ Dashboard sang khung Chat của GenAI Platform để trao đổi sâu hơn, kèm hộp thông báo nổi khi xuất hiện cảnh báo Cấp 2–3 mới.
- **Thu thập đa nguồn chạy ngay & Lưu trữ bền vững:** Hoạt động ngay với RSS 6 đầu báo Việt Nam + Google News VN (không cần khóa API), mở rộng Apify, SMCC.vn và SocialHeat; tự động đồng bộ BigQuery + Firestore trên Cloud Run hoặc lưu cục bộ SQLite trên máy cá nhân.

## Hướng dẫn bắt đầu nhanh

1. Mở mục **Lắng nghe MXH** trên thanh điều hướng bên trái của **GenAI Platform**.
2. Nhấn **Quét tin ngay** để thu thập tin mới nhất và nhấn **Phân tích AI bài mới** để chấm sắc thái, lọc tin cũ đào lại và xếp cấp khủng hoảng.
3. Ở khối **Điểm nóng & Cụm sự vụ nổi bật**, bấm **Xem nhanh** để đọc tóm tắt cụm tin, rồi **Mở trong Chat** hoặc **Gửi cảnh báo Webhook** khi cần.
4. Vào tab **Từ khóa, Nguồn & Cảnh báo** (hoặc trang chi tiết plugin) để cấu hình tùy chọn `APIFY_API_TOKEN`, `SMCC_API_KEY`, `SOCIALHEAT_API_KEY` và `CRISIS_WEBHOOK_URL`.
