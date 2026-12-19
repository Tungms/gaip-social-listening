---
name: social-crisis-triage
description: Quy trình lọc ngữ nghĩa, nhận diện tin cũ đào lại, chấm điểm khủng hoảng truyền thông Cấp 0–3, cảnh báo điểm nóng và hỗ trợ soạn phương án ứng phó cho Sun Group (toàn Tập đoàn, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc & APEC 2027) trên GenAI Platform.
---

# Quy trình Lọc ngữ nghĩa & Đánh giá Khủng hoảng Truyền thông (Sun Group, Phú Quốc & APEC)

Sử dụng quy trình này khi người dùng yêu cầu kiểm tra rủi ro truyền thông, phát hiện sớm khủng hoảng, xử lý phản ánh Social Care, hoặc phân loại các bài báo và bài đăng mạng xã hội mới thu thập (`analysis_status = pending`) liên quan đến **Sun Group** (Tập đoàn, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc, APEC 2027 và các dự án trực thuộc).

## 1. Quy trình gọi công cụ chuẩn

1. Với câu hỏi kiểm tra nhanh dư luận / tin nóng 1 chạm (*"hôm nay Sun Group có sự vụ/tin mới gì không?"*), gọi **`listening_quick_brief`** trước để quét trực tiếp và nhận ngay thống kê sắc thái + cảnh báo Cấp 2–3 + danh sách cụm tin nổi bật (kèm `mentionId` và trạng thái `pending`/`analyzed`).
2. Khi cần chạy đợt thu thập & sàng lọc đầy đủ theo lô, gọi `listening_fetch_mentions` để kéo tin mới từ các nguồn đã bật (mặc định phủ các watchlist `sun-group`, `phu-quoc` và `apec-phu-quoc`).
3. Với các bài chỉ có tiêu đề hoặc trích đoạn quá ngắn (< 100 ký tự) nhưng có dấu hiệu nhạy cảm, gọi `listening_enrich_article` để lấy toàn văn bài báo trước khi chấm điểm.
4. Đọc theo lô 10–15 bài `pending` và chấm từng bài theo bộ tiêu chí ở Mục 2 & Mục 3.
5. Gọi `listening_save_analysis` để lưu toàn bộ kết quả vào kho dữ liệu Lắng nghe dư luận (`isRelevant`, `isOldRecycled`, `sentiment`, `crisisLevel`, `topic`, `summary`).
6. Sau khi phân loại, tổng hợp kết quả cho người dùng (điểm nóng Cấp 2–3, nhóm phản hồi khách, nhóm tin tích cực) rồi xử lý theo nhu cầu:
   - **Điểm nóng Cấp 2 hoặc Cấp 3:** gọi `listening_send_alert` (dùng `dryRun: true` trước nếu cần người dùng duyệt nội dung, hoặc gửi trực tiếp khi người dùng đã yêu cầu cảnh báo ngay). Khi người dùng nhờ soạn phát ngôn, gọi `listening_generate_action` (`kind: "crisis_pack"`) để sinh Holding Statement, Q&A và Lưu ý Người phát ngôn.
   - **Phản ánh khách hàng / nghi seeding / tin đồn trên MXH:** gọi `listening_generate_action` (`kind: "social_care_reply"`, truyền `mentionIds` và `channel`) khi người dùng nhờ soạn phản hồi.
   - **Cụm tin tích cực:** gọi `listening_generate_action` (`kind: "opportunity_brief"`) khi người dùng nhờ góc PR hoặc brief video.
   - Plugin không còn quy trình quản lý hồ sơ sự vụ trên giao diện; người dùng xem nhanh cụm tin ở tab Tổng quan và chuyển sang Chat để soạn thảo.

## 2. Tiêu chí lọc ngữ nghĩa (`isRelevant` & `isOldRecycled`)

- **Đúng chủ đề (`isRelevant = true`):**
  - Tin về hoạt động doanh nghiệp, lãnh đạo, dự án, thương hiệu thuộc hệ sinh thái **Sun Group** (Tập đoàn Sun Group, **Sun World**, **Sun Property**, **Sun Hospitality**, **Sun PhuQuoc Airways**, Sun Premier Village, Sun Grand City và các công trình trọng điểm trên cả nước).
  - Tin về hạ tầng, dự án, quy hoạch, chuẩn bị sự kiện **APEC 2027** tại Phú Quốc / Kiên Giang.
  - Chất lượng dịch vụ, trải nghiệm du lịch, hàng không, giá cả, môi trường, giao thông, chính sách, phản ánh của du khách/cư dân tại **Phú Quốc** hoặc các khu du lịch/dự án Sun Group.
- **Bài lan man (`isRelevant = false`):**
  - Quảng cáo bán vé máy bay, combo tour du lịch đại trà, tin tuyển dụng, rao vặt bất động sản nhỏ lẻ.
  - Bài tổng hợp không liên quan hoặc chỉ nhắc lướt tên thương hiệu/địa danh 1 lần không mang thông tin trọng tâm.
- **Tin cũ đào lại (`isOldRecycled = true`):**
  - Bài đăng mới về mặt thời gian nhưng nội dung hoàn toàn nhắc lại sự vụ đã khép lại trước đây mà không có diễn biến mới, văn bản mới hoặc phát ngôn mới.
  - Với bài có cờ `dateUncertain = true`, đối chiếu mốc thời gian trong nội dung trước khi kết luận.

## 3. Thang phân cấp khủng hoảng (`crisisLevel` 0–3)

- **Cấp 0 (Bình thường):** Nội dung tích cực hoặc trung lập, thông tin sự kiện/tiến độ/khai trương bình thường.
- **Cấp 1 (Cần lưu ý):** Phản ánh tiêu cực đơn lẻ, tương tác thấp, nguồn nhỏ (Tier 3), chưa có dấu hiệu lan rộng.
- **Cấp 2 (Cảnh báo sớm):** Bài tiêu cực xuất hiện trên báo chính thống Tier 1–2, hoặc bài MXH lan truyền nhanh, hoặc liên quan chủ đề nhạy cảm về thương hiệu **Sun Group**, **APEC 2027**, hạ tầng trọng điểm, môi trường, chất lượng dịch vụ, an toàn hàng không/du khách.
- **Cấp 3 (Khủng hoảng khẩn cấp):** Nhiều đầu báo/kênh MXH đồng loạt đưa tin tiêu cực về cùng 1 sự vụ, lượng thảo luận tăng đột biến, có nguy cơ ảnh hưởng trực tiếp uy tín Tập đoàn, lãnh đạo hoặc sự kiện cấp quốc gia.

## 4. Nhóm chủ đề chuẩn (`topic`)

Ưu tiên dùng thống nhất các nhãn ngắn gọn: `thương hiệu Sun Group`, `hạ tầng APEC`, `du lịch dịch vụ`, `hàng không`, `bất động sản & dự án`, `chính sách`, `môi trường`, `an ninh trật tự`, `khác`.

## Định dạng ngày trong câu trả lời

Mọi ngày tháng trong câu trả lời, bản tin và bản nháp ghi theo định dạng Việt Nam `dd/MM/yyyy` (ví dụ 08/12/2026), không dùng `YYYY-MM-DD`. Chỉ tham số công cụ (`dateFrom`, `dateTo`) giữ định dạng `YYYY-MM-DD`; URL giữ nguyên.
