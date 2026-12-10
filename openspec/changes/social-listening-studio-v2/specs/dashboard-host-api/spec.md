# Spec Delta

## Purpose

Định nghĩa lớp giao tiếp HTTP/Fetch cục bộ an toàn giữa giao diện Client Dashboard và tiến trình Host Plugin, đảm bảo mọi hành động đọc tổng quan, quét tin, sửa nhãn, quản trị Hồ sơ sự vụ, gọi AI xử lý 3 nhánh và xuất báo cáo hoạt động thống nhất trên cả Web lẫn Desktop và đồng bộ hoàn toàn với các công cụ Agent trong Chat.

## ADDED Requirements

### Requirement: Owner-Authenticated Exact-Path Host API Surface
Hệ thống SHALL đăng ký các endpoint HTTP/Fetch exact-path dưới tiền tố `/api/social-listening/*` thông qua cơ chế kết nối chuẩn của nền tảng (kế thừa sẵn xác thực chủ sở hữu và kiểm tra Origin) để phục vụ đọc tổng quan, quét tin, chỉnh nhãn, quản trị Hồ sơ sự vụ, chạy AI xử lý 3 nhánh, xuất báo cáo, quản lý watchlist, gửi cảnh báo và sao lưu/khôi phục.

#### Scenario: Gọi API từ Client Dashboard trên Web và Desktop
- **WHEN** giao diện Dashboard gửi yêu cầu tới đường dẫn tương đối `api/social-listening/overview` (không hardcode domain hay dấu `/` đầu)
- **THEN** Host Plugin SHALL xác thực yêu cầu qua kênh chuẩn của nền tảng, trả về JSON cấu trúc thống nhất `{ ok: true, data }` kèm header `cache-control: no-store`

#### Scenario: Từ chối yêu cầu không hợp lệ hoặc không có quyền chủ sở hữu
- **WHEN** một yêu cầu gửi payload sai schema hoặc đến từ phiên không có quyền chủ sở hữu
- **THEN** hệ thống SHALL trả về mã lỗi HTTP thích hợp (`400` cho dữ liệu sai, `403` cho thiếu quyền) kèm `{ ok: false, error: { code, message } }` rõ ràng mà không làm ảnh hưởng tiến trình Host

### Requirement: Strict Input Validation, Cancellation and Timeout Protection
Mọi endpoint ghi dữ liệu và gọi dịch vụ ngoài (quét RSS/Apify, gọi LLM, gửi Webhook) MUST kiểm tra chặt dữ liệu đầu vào trước khi thực thi, tôn trọng tín hiệu hủy yêu cầu từ Client (`AbortSignal`) và áp dụng giới hạn thời gian hợp lý để không khóa tài nguyên nền.

#### Scenario: Người dùng chuyển tab hoặc hủy thao tác quét tin / sinh AI đang chạy
- **WHEN** trình duyệt hủy yêu cầu `POST api/social-listening/ai-action` hoặc `POST api/social-listening/fetch` giữa chừng
- **THEN** Host Plugin SHALL hủy tác vụ đang chạy một cách sạch sẽ, không ghi dữ liệu nửa chừng và giải phóng toàn bộ tài nguyên liên quan

#### Scenario: Tái sử dụng an toàn toàn bộ biện pháp bảo mật của tầng lõi
- **WHEN** endpoint kích hoạt quét tin, tải bài viết hoặc gửi cảnh báo Webhook
- **THEN** hệ thống MUST đi qua cùng tầng kiểm soát chống SSRF, giới hạn dung lượng, lọc múi giờ `+07:00` và chống gửi trùng như các tool trong khung Chat

### Requirement: Shared State Consistency Between Dashboard API and Chat Agent Tools
Lớp API phục vụ Dashboard và các tool `listening_*` dành cho Agent trong Chat MUST đọc/ghi cùng một thể hiện dịch vụ lưu trữ và động cơ sự vụ của plugin, đồng thời bổ sung tool quản trị Hồ sơ sự vụ và hành động xử lý cho Agent để công việc thực hiện trong Chat hiện ngay trên Dashboard và ngược lại.

#### Scenario: Tạo hoặc cập nhật Hồ sơ sự vụ từ Chat rồi xem trên Dashboard
- **WHEN** Agent trong khung Chat tạo một Hồ sơ sự vụ hoặc lưu kết quả phân tích bài viết mới, sau đó người dùng mở trang Dashboard
- **THEN** Dashboard SHALL hiển thị ngay Hồ sơ sự vụ và các chỉ số mới nhất mà không cần khởi động lại plugin

#### Scenario: Chỉnh nhãn hoặc xử lý sự vụ trên Dashboard rồi hỏi lại trong Chat
- **WHEN** người dùng sửa nhãn một bài trên Dashboard và bấm "Mở trong Chat" để hỏi AI xuất Báo cáo Lãnh đạo
- **THEN** các tool trong Chat SHALL đọc đúng dữ liệu và nhãn mới nhất đã được chỉnh sửa trên Dashboard
