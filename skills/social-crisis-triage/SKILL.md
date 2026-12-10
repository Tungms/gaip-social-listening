---
name: social-crisis-triage
description: Quy trình lọc ngữ nghĩa, nhận diện tin cũ đào lại và chấm điểm khủng hoảng truyền thông Cấp 0–3 cho chủ đề Phú Quốc và APEC trên GenAI Platform.
---

# Quy trình Lọc ngữ nghĩa & Đánh giá Khủng hoảng Truyền thông (Phú Quốc & APEC)

Sử dụng quy trình này khi người dùng yêu cầu kiểm tra rủi ro truyền thông, phát hiện sớm khủng hoảng, hoặc phân loại các bài báo và bài đăng mạng xã hội mới thu thập (`analysis_status = pending`).

## 1. Quy trình gọi công cụ chuẩn

1. Gọi `listening_fetch_mentions` để kéo tin mới từ các nguồn đã bật (mặc định theo watchlist `phu-quoc` và `apec-phu-quoc`).
2. Với các bài chỉ có tiêu đề hoặc trích đoạn quá ngắn (< 100 ký tự) nhưng có dấu hiệu nhạy cảm, gọi `listening_enrich_article` để lấy toàn văn bài báo trước khi chấm điểm.
3. Đọc theo lô 10–20 bài `pending` và chấm từng bài theo bộ tiêu chí ở Mục 2 & Mục 3.
4. Gọi `listening_save_analysis` để lưu toàn bộ kết quả vào SQLite (`isRelevant`, `isOldRecycled`, `sentiment`, `crisisLevel`, `topic`, `summary`).
5. Nếu có bài **Cấp 2** hoặc **Cấp 3**:
   - Trình bày ngay tóm tắt sự vụ, mức độ rủi ro, link nguồn tiêu biểu (ưu tiên báo Tier 1) và gợi ý thông điệp phản hồi.
   - Đề xuất hoặc gọi `listening_send_alert` (dùng `dryRun: true` trước nếu cần người dùng duyệt nội dung, hoặc gửi trực tiếp khi người dùng đã yêu cầu cảnh báo ngay).

## 2. Tiêu chí lọc ngữ nghĩa (`isRelevant` & `isOldRecycled`)

- **Đúng chủ đề (`isRelevant = true`):**
  - Tin về hạ tầng, dự án, quy hoạch, chuẩn bị sự kiện **APEC 2027** tại Phú Quốc / Kiên Giang.
  - Chất lượng dịch vụ, trải nghiệm du lịch, giá cả, môi trường, giao thông, chính sách, phản ánh của du khách/cư dân tại **Phú Quốc**.
  - Tin liên quan trực tiếp đến thương hiệu, dự án hoặc đối tác trọng điểm tại Phú Quốc.
- **Bài lan man (`isRelevant = false`):**
  - Quảng cáo bán vé máy bay, combo tour du lịch đại trà, tin tuyển dụng, rao vặt bất động sản nhỏ lẻ.
  - Bài tổng hợp nhiều tỉnh thành chỉ nhắc lướt tên "Phú Quốc" 1 lần không mang thông tin trọng tâm.
- **Tin cũ đào lại (`isOldRecycled = true`):**
  - Bài đăng mới về mặt thời gian nhưng nội dung hoàn toàn nhắc lại sự vụ đã khép lại trước đây mà không có diễn biến mới, văn bản mới hoặc phát ngôn mới.
  - Với bài có cờ `dateUncertain = true`, đối chiếu mốc thời gian trong nội dung trước khi kết luận.

## 3. Thang phân cấp khủng hoảng (`crisisLevel` 0–3)

- **Cấp 0 (Bình thường):** Nội dung tích cực hoặc trung lập, thông tin sự kiện/tiến độ bình thường.
- **Cấp 1 (Cần lưu ý):** Phản ánh tiêu cực đơn lẻ, tương tác thấp, nguồn nhỏ (Tier 3), chưa có dấu hiệu lan rộng.
- **Cấp 2 (Cảnh báo sớm):** Bài tiêu cực xuất hiện trên báo chính thống Tier 1–2, hoặc bài MXH lan truyền nhanh, hoặc liên quan chủ đề nhạy cảm về **APEC**, hạ tầng trọng điểm, môi trường, an toàn du khách.
- **Cấp 3 (Khủng hoảng khẩn cấp):** Nhiều đầu báo/kênh MXH đồng loạt đưa tin tiêu cực về cùng 1 sự vụ, lượng thảo luận tăng đột biến, có nguy cơ ảnh hưởng trực tiếp uy tín lãnh đạo hoặc sự kiện cấp quốc gia.

## 4. Nhóm chủ đề chuẩn (`topic`)

Ưu tiên dùng thống nhất các nhãn ngắn gọn: `hạ tầng APEC`, `du lịch dịch vụ`, `quy hoạch dự án`, `chính sách`, `môi trường`, `thương hiệu`, `an ninh trật tự`, `khác`.
