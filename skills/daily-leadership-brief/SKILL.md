---
name: daily-leadership-brief
description: Quy trình tổng hợp điểm báo và Báo cáo báo chí lãnh đạo theo ngày đăng gốc (đọc trong 2 phút) cho Sun Group (toàn Tập đoàn, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc & APEC 2027), đảm bảo số liệu từ kho dữ liệu Lắng nghe dư luận chính xác 100%, minh bạch nguồn chỉ số và điểm nóng cần lưu ý cùng đề xuất hành động.
---

# Quy trình Tổng hợp Báo cáo Báo chí Lãnh đạo theo Ngày (Sun Group, Phú Quốc & APEC)

Sử dụng quy trình này khi người dùng yêu cầu tổng hợp báo cáo báo chí/dư luận theo ngày, theo tuần, theo quý hoặc chạy bản tin sáng 07:30 cho lãnh đạo về **Sun Group** (Tập đoàn Sun Group, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc, APEC 2027 hoặc các dự án/thương hiệu trực thuộc).

> **Lưu ý chọn công cụ nhanh:** Nếu người dùng chỉ hỏi nhanh ad-hoc như *"hôm nay có thông tin/tin tức gì mới về Sun Group?"* mà không yêu cầu bảng báo cáo lãnh đạo đầy đủ, hãy ưu tiên gọi 1 bước **`listening_quick_brief`** trước. Khi cần bản tin lãnh đạo chuẩn theo ngày có bảng số liệu chính xác, chạy quy trình đầy đủ bên dưới.

## 1. Quy trình bắt buộc (Không bỏ bước)

1. Gọi `listening_fetch_mentions` (hoặc `listening_quick_brief` với `refresh: true`) để cập nhật tin bài mới nhất cho khoảng thời gian và phạm vi yêu cầu (ví dụ `watchlistId: "sun-group"`, `"phu-quoc"`, `"apec-phu-quoc"`, hoặc bỏ trống để quét toàn bộ watchlist đang bật; 24h–48h cho báo cáo ngày, 168h cho báo cáo 7 ngày).
2. Nếu có bài `pending`, áp dụng tiêu chí của skill `social-crisis-triage` để chấm điểm ngữ nghĩa và gọi `listening_save_analysis` lưu vào kho dữ liệu Lắng nghe dư luận.
3. Gọi `listening_daily_press_report` với đúng `dateFrom` và `dateTo` (định dạng `YYYY-MM-DD`, múi giờ `Asia/Ho_Chi_Minh`) và `watchlistId` nếu người dùng lọc theo phạm vi cụ thể.
   - Mọi số đếm trong báo cáo PHẢI lấy đúng từ kết quả truy vấn của `listening_daily_press_report` (tập `is_relevant = 1 AND is_old_recycled = 0`), tuyệt đối không tự ước lượng hay cộng tay sai lệch.
   - Kiểm tra trường `dateUncertainExcluded`: nếu `dateUncertainExcluded > 0`, ghi chú rõ trong báo cáo số bài chưa xác định được ngày đăng gốc đã bị loại khỏi bảng thống kê theo ngày.
4. Nếu người dùng yêu cầu kèm phương án triển khai ngay trong bản tin:
   - Với cụm rủi ro Cấp 2–3 nổi bật: gọi `listening_generate_action` (`kind: "crisis_pack"`) để trích dẫn Holding Statement ngắn gọn.
   - Với cụm tin tích cực tiêu biểu: gọi `listening_generate_action` (`kind: "opportunity_brief"`) để đề xuất hướng khuếch đại truyền thông và brief video ngắn.

## 2. Quy tắc minh bạch chỉ số lượt đọc

- Nếu nguồn dữ liệu cung cấp `readCount` (từ SMCC.vn / SocialHeat), hiển thị trực tiếp tổng lượt đọc kèm `metricSources`.
- Nếu báo chí không công khai lượt đọc (`readCountTotal = null`), **tuyệt đối không tự suy đoán pageview**; hiển thị **tổng tương tác MXH** kèm **phân bổ hạng đầu báo (Tier 1 / Tier 2 / Tier 3)** và ghi rõ nguồn số liệu.

## 3. Cấu trúc bản tin lãnh đạo (Đọc trong 2 phút)

1. **Tóm tắt điều hành (3–5 gạch đầu dòng):** Xu hướng chính, điểm sáng truyền thông (Sun Group, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc & APEC) và rủi ro đáng chú ý nhất.
2. **Bảng thống kê theo ngày đăng gốc:**
   - Cột: `Ngày đăng` | `Tổng số bài` | `Tích cực / Trung lập / Tiêu cực` | `Lượt đọc / Tương tác & Hạng báo (kèm nguồn)`.
3. **Top cụm sự kiện nổi bật:**
   - Mỗi cụm nêu rõ số lượng báo đưa tin, tóm tắt 2 câu ngắn gọn, link bài tiêu biểu (ưu tiên báo Tier 1).
4. **Điểm nóng cần lưu ý & Đề xuất hành động:**
   - Tóm tắt các cụm rủi ro Cấp 1–3 trong kỳ (số bài, nguồn tiêu biểu) và đề xuất hành động truyền thông tiếp theo (cảnh báo nội bộ, soạn phát ngôn trong Chat, hoặc khai thác tin tích cực).

## Định dạng ngày trong câu trả lời

Mọi ngày tháng trong câu trả lời, bản tin và bản nháp ghi theo định dạng Việt Nam `dd/MM/yyyy` (ví dụ 08/12/2026), không dùng `YYYY-MM-DD`. Chỉ tham số công cụ (`dateFrom`, `dateTo`) giữ định dạng `YYYY-MM-DD`; URL giữ nguyên.
