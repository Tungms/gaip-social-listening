---
name: daily-leadership-brief
description: Quy trình tổng hợp Báo cáo báo chí lãnh đạo theo ngày đăng gốc (đọc trong 2 phút), đảm bảo số liệu từ kho lưu trữ chính xác 100%, minh bạch nguồn chỉ số và gắn kết Hồ sơ sự vụ cùng đề xuất hành động.
---

# Quy trình Tổng hợp Báo cáo Báo chí Lãnh đạo theo Ngày

Sử dụng quy trình này khi người dùng yêu cầu tổng hợp báo cáo báo chí/dư luận theo ngày, theo tuần, theo quý hoặc chạy bản tin sáng 07:30 cho lãnh đạo.

## 1. Quy trình bắt buộc (Không bỏ bước)

1. Gọi `listening_fetch_mentions` để cập nhật tin bài mới nhất cho khoảng thời gian yêu cầu (ví dụ 24h cho báo cáo ngày, 168h cho báo cáo 7 ngày).
2. Nếu có bài `pending`, áp dụng tiêu chí của skill `social-crisis-triage` để chấm điểm ngữ nghĩa và gọi `listening_save_analysis` lưu vào kho lưu trữ.
3. Gọi `listening_daily_press_report` với đúng `dateFrom` và `dateTo` (định dạng `YYYY-MM-DD`, múi giờ `Asia/Ho_Chi_Minh`).
   - Mọi số đếm trong báo cáo PHẢI lấy đúng từ kết quả truy vấn của `listening_daily_press_report` (tập `is_relevant = 1 AND is_old_recycled = 0`), tuyệt đối không tự ước lượng hay cộng tay sai lệch.
   - Kiểm tra trường `dateUncertainExcluded`: nếu `dateUncertainExcluded > 0`, ghi chú rõ trong báo cáo số bài chưa xác định được ngày đăng gốc đã bị loại khỏi bảng thống kê theo ngày.
4. Gọi `listening_manage_case` (`action: "list"`) để kiểm tra các Hồ sơ sự vụ đang mở (trạng thái khác `resolved`), tình trạng checklist và người phụ trách nhằm đưa vào phần theo dõi hành động cho Lãnh đạo.
5. Nếu người dùng yêu cầu kèm phương án triển khai ngay trong bản tin:
   - Với cụm rủi ro Cấp 2–3 nổi bật: gọi `listening_generate_action` (`kind: "crisis_pack"`, kèm `saveToCaseId` nếu đã có Hồ sơ sự vụ) để trích dẫn Holding Statement ngắn gọn.
   - Với cụm tin tích cực tiêu biểu: gọi `listening_generate_action` (`kind: "opportunity_brief"`) để đề xuất hướng khuếch đại truyền thông và brief video ngắn.

## 2. Quy tắc minh bạch chỉ số lượt đọc

- Nếu nguồn dữ liệu cung cấp `readCount` (từ SMCC.vn / SocialHeat), hiển thị trực tiếp tổng lượt đọc kèm `metricSources`.
- Nếu báo chí không công khai lượt đọc (`readCountTotal = null`), **tuyệt đối không tự suy đoán pageview**; hiển thị **tổng tương tác MXH** kèm **phân bổ hạng đầu báo (Tier 1 / Tier 2 / Tier 3)** và ghi rõ nguồn số liệu.

## 3. Cấu trúc bản tin lãnh đạo (Đọc trong 2 phút)

1. **Tóm tắt điều hành (3–5 gạch đầu dòng):** Xu hướng chính, điểm sáng truyền thông và rủi ro đáng chú ý nhất.
2. **Bảng thống kê theo ngày đăng gốc:**
   - Cột: `Ngày đăng` | `Tổng số bài` | `Tích cực / Trung lập / Tiêu cực` | `Lượt đọc / Tương tác & Hạng báo (kèm nguồn)`.
3. **Top cụm sự kiện nổi bật:**
   - Mỗi cụm nêu rõ số lượng báo đưa tin, tóm tắt 2 câu ngắn gọn, link bài tiêu biểu (ưu tiên báo Tier 1).
4. **Hồ sơ sự vụ đang theo dõi & Đề xuất hành động:**
   - Tóm tắt các Hồ sơ sự vụ Cấp 1–3 đang mở (trạng thái, người phụ trách, tiến độ checklist) và đề xuất hành động truyền thông tiếp theo (ứng phó khủng hoảng, Social Care, hoặc khai thác cơ hội PR/Video).

## Định dạng ngày trong câu trả lời

Mọi ngày tháng trong câu trả lời, bản tin và bản nháp ghi theo định dạng Việt Nam `dd/MM/yyyy` (ví dụ 08/12/2026), không dùng `YYYY-MM-DD`. Chỉ tham số công cụ (`dateFrom`, `dateTo`) giữ định dạng `YYYY-MM-DD`; URL giữ nguyên.
