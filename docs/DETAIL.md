# Trung tâm Lắng nghe Mạng xã hội & Báo chí

Plugin dành cho **GenAI Platform** giúp đội ngũ truyền thông, Social Care và Ban Lãnh đạo theo dõi báo chí Việt Nam cùng mạng xã hội theo thời gian thực (ưu tiên Phú Quốc & APEC), xử lý khủng hoảng 1 chạm và xuất báo cáo lãnh đạo theo ngày đăng gốc.

## Tính năng nổi bật (v0.3.0)

- **Dashboard trực quan 4 tab ngay trên thanh bên trái GenAI Platform:**
  1. **Tổng quan & Luồng tin:** 4 thẻ KPI (Tổng tin đề cập, Điểm sức khỏe thương hiệu `/100`, Sự vụ cấp cao đang mở, Tỷ lệ đột biến 24h), biểu đồ SVG xu hướng Báo chí vs Mạng xã hội theo ngày đăng gốc `+07:00`, thanh phân bổ sắc thái, bộ lọc đa chiều và chỉnh nhanh nhãn AI tại chỗ (Human-in-the-loop). Điểm sức khỏe thương hiệu tính trên mọi bài đăng trong 7 ngày gần nhất (không phụ thuộc bộ lọc, tìm kiếm hay giới hạn danh sách), áp dụng nhãn chỉnh tay, hiển thị `Dựa trên X/Y bài đã phân tích (7 ngày)`; dưới 20 bài đã phân tích thì hiển thị `Chưa đủ dữ liệu`.
  2. **Xử lý Sự vụ & Tương tác MXH (3 nhánh A / B / C):**
     - **Nhánh A — Hồ sơ sự vụ Khủng hoảng:** Hồ sơ sự vụ luôn tạo từ bài đã lưu và đi qua 5 bước bấm được: **Sàng lọc** (có đụng tới thương hiệu không; Mở hồ sơ / Chỉ theo dõi / Bỏ qua kèm lý do), **Vấn đề** (các ý đánh số, mỗi ý dẫn bài nguồn và trích đoạn; ý không có nguồn thật bị loại; liệt kê điều chưa rõ), **Báo chí** (số bài theo ngày, dòng thời gian, duyệt bài gợi ý, dán link thêm bài), **Quyết định** (Theo dõi / Chuẩn bị sẵn / Đính chính hoặc phát ngôn, có gợi ý và lý do, AI soạn nháp từ bước 2–3), **Thực hiện & đóng** (việc cần làm, nhật ký tự động, gợi ý đóng sau 72 giờ không có bài mới, tóm tắt một trang). Không có bước phê duyệt. Plugin cố tải toàn văn bài báo bằng chính kết nối sẵn có; nếu không tải được, phần Vấn đề chỉ dựa trên tiêu đề và nói rõ trên màn hình. Mỗi hồ sơ còn có **Checklist thực thi 1 chạm ("AI làm giúp")** theo phòng ban (`+ Bám từ khóa vụ này`, `Soạn tin nhanh 30s`, `Sinh FAQ tổng đài`), **Radar Quét độ lan truyền** đối chiếu kho tin + Google News VN kèm gắn nhanh bài mới vào Hồ sơ, sinh 1 chạm **Holding Statement & Q&A 5 phần** và gửi cảnh báo Webhook có xem trước.
     - **Nhánh B — Social Care MXH:** Phân loại `Khách thật` vs `Nghi Seeding` / `Tin đồn` và soạn 3 phương án phản hồi theo giọng điệu Facebook, TikTok, YouTube hoặc Báo chí.
     - **Nhánh C — Cơ hội Truyền thông:** Chuyển tin tích cực Phú Quốc & APEC thành nháp bài Facebook nối sóng, 2 góc bài PR và Brief kịch bản Video ngắn (hook 3 giây đầu, cảnh quay, CTA).
  3. **Báo cáo Lãnh đạo & Quý:** Tổng hợp theo ngày đăng gốc `+07:00`, hiển thị minh bạch nguồn chỉ số (`Lượt đọc SMCC.vn`, `Tiếp cận SocialHeat`, `Tương tác MXH`, hạng báo Tier 1/2/3), lưu lịch sử báo cáo và xuất Markdown / HTML 1 chạm.
  4. **Từ khóa, Nguồn & Khóa API:** Quản lý Watchlists, bật/tắt nguồn tin, nhập 4 khóa bảo mật vào kho khóa của GenAI Platform và Sao lưu / Khôi phục dữ liệu JSON.
- **Mở trong Chat 1 chạm & Cảnh báo nổi toàn cục:** Chuyển ngữ cảnh sự vụ từ Dashboard sang khung Chat của GenAI Platform để trao đổi sâu hơn, kèm hộp thông báo nổi khi xuất hiện sự vụ Cấp 2–3 mới.
- **Thu thập đa nguồn chạy ngay & Lưu trữ bền vững:** Hoạt động ngay với RSS 6 đầu báo Việt Nam + Google News VN (không cần khóa API), mở rộng Apify, SMCC.vn và SocialHeat; tự động đồng bộ BigQuery + Firestore trên Cloud Run hoặc lưu cục bộ SQLite trên máy cá nhân.

## Hướng dẫn bắt đầu nhanh

1. Mở mục **Lắng nghe MXH** trên thanh điều hướng bên trái của **GenAI Platform**.
2. Nhấn **Quét tin ngay** để thu thập tin mới nhất và nhấn **Phân tích AI bài mới** để chấm sắc thái, lọc tin cũ đào lại và xếp cấp khủng hoảng.
3. Chuyển sang tab **Xử lý Sự vụ & Tương tác MXH** để tạo Hồ sơ sự vụ, soạn Holding Statement & Q&A, trả lời Social Care hoặc dựng Brief Video từ tin tích cực.
4. Vào tab **Từ khóa, Nguồn & Khóa API** (hoặc trang chi tiết plugin) để cấu hình tùy chọn `APIFY_API_TOKEN`, `SMCC_API_KEY`, `SOCIALHEAT_API_KEY` và `CRISIS_WEBHOOK_URL`.
