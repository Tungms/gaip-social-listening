# Spec Delta

## Purpose

Cung cấp bộ động cơ xử lý trực tiếp các bài lắng nghe mạng xã hội và báo chí ngay trong GenAI Platform theo đủ 3 nhánh nghiệp vụ (Quản trị Hồ sơ khủng hoảng, Chăm sóc & phản hồi Social Care, và Khai thác bài tích cực thành cơ hội nội dung/video) bằng mô hình AI mặc định của nền tảng.

## ADDED Requirements

### Requirement: Incident Case Lifecycle Grouped by Event Cluster (Branch A)
Hệ thống SHALL cho phép tạo và quản trị Hồ sơ sự vụ từ một cụm sự vụ (gom nhiều bài báo và bài MXH liên quan thành một đầu mối xử lý duy nhất) với vòng đời trạng thái rõ ràng (`new`, `verifying`, `pending_approval`, `mitigating`, `resolved`), thông tin người phụ trách, ghi chú tiến độ và danh sách công việc theo từng phòng ban (Vận hành, Truyền thông PR, CSKH/Social Care, Pháp chế, Ban Lãnh đạo).

#### Scenario: Tạo Hồ sơ sự vụ từ cụm bài nhiều kênh
- **WHEN** người dùng chọn "Tạo Hồ sơ sự vụ" trên một cụm gồm 6 bài (2 báo điện tử và 4 bài Facebook)
- **THEN** hệ thống SHALL tạo một Hồ sơ sự vụ duy nhất liên kết đủ 6 bài nguồn, đặt trạng thái ban đầu là `new`, kế thừa mức độ nghiêm trọng cao nhất của cụm và hiển thị trong tab Xử lý Sự vụ

#### Scenario: Cập nhật vòng đời và checklist xử lý sự vụ
- **WHEN** người dùng chuyển trạng thái Hồ sơ sự vụ từ `verifying` sang `mitigating` và đánh dấu hoàn thành một hạng mục checklist của phòng Truyền thông PR
- **THEN** hệ thống SHALL lưu bền vững trạng thái, thời điểm cập nhật và tỷ lệ hoàn thành checklist, đồng thời cập nhật bộ đếm sự vụ đang mở trên Dashboard và thanh bên

### Requirement: On-Demand Crisis Response Kit Generation (Branch A)
Hệ thống SHALL cho phép sinh trực tiếp ngay trên Dashboard bộ tài liệu ứng phó khủng hoảng chuẩn cho một Hồ sơ sự vụ hoặc cụm bài cấp 2–3, gồm đủ 5 phần: Tóm tắt bản chất sự vụ, Thông cáo tạm thời (Holding Statement), Bộ 5 câu hỏi & trả lời (Q&A), Checklist hành động 0–24 giờ theo phòng ban, và Lưu ý Nên nói / Tránh nói cho Người phát ngôn, đồng thời hỗ trợ lưu vào Hồ sơ sự vụ và bắn cảnh báo ra Webhook (có chế độ chạy thử `dryRun`).

#### Scenario: Sinh bộ phản ứng khủng hoảng 1 chạm tại chỗ
- **WHEN** người dùng nhấn "Soạn Holding Statement & Q&A" trên một Hồ sơ sự vụ về Phú Quốc/APEC
- **THEN** hệ thống SHALL gọi mô hình AI mặc định của nền tảng với ngữ cảnh đầy đủ của các bài trong cụm, hiển thị kết quả có cấu trúc 5 phần ngay trên Dashboard để sao chép hoặc chỉnh sửa, và lưu bản nháp vào Hồ sơ sự vụ

#### Scenario: Gửi cảnh báo ra Webhook sau khi xem trước
- **WHEN** người dùng xem trước cảnh báo và nhấn gửi ra Webhook đã cấu hình
- **THEN** hệ thống SHALL gửi cảnh báo có chống gửi trùng (cho phép leo thang mức nghiêm trọng, cho phép thử lại nếu lần gửi trước gặp lỗi mạng) và ghi nhận lịch sử gửi ngay trong Hồ sơ sự vụ

### Requirement: Social Care Channel Replies and Seeding Classification (Branch B)
Hệ thống SHALL hỗ trợ xử lý bài phản ánh, bình luận tiêu cực hoặc tin đồn trên mạng xã hội bằng cách phân loại nguồn tin (`real_customer`, `seeding_suspect`, `rumor`, `normal`) kèm lý do nhận diện, và sinh 3 phương án phản hồi comment/inbox phù hợp với giọng điệu từng nền tảng (`facebook`, `tiktok`, `youtube`, `press`), cho phép sao chép, lưu lịch sử phản hồi và đánh dấu bài đã xử lý.

#### Scenario: Soạn câu trả lời đúng giọng điệu theo nền tảng
- **WHEN** người dùng chọn một bài phàn nàn của du khách trên TikTok và nhấn "Soạn Reply MXH" với kênh `tiktok`
- **THEN** hệ thống SHALL trả về phân loại nguồn (`real_customer` hay nghi `seeding_suspect`), 3 phương án phản hồi (ngắn gọn công khai, mềm mỏng hỗ trợ inbox, xử lý trung lập) phù hợp giọng điệu TikTok và nút sao chép / lưu lại

#### Scenario: Gắn cờ nghi ngờ seeding hoặc tin giả
- **WHEN** AI hoặc người dùng đánh dấu một bài là `seeding_suspect` hoặc `rumor`
- **THEN** hệ thống SHALL hiển thị nhãn cảnh báo tương ứng trên thẻ bài viết, đề xuất hướng xử lý kiểm chứng/báo cáo nền tảng thay vì tranh luận công khai, và cho phép lọc riêng nhóm này trong Dashboard

### Requirement: Positive Content Opportunity and Video Brief Generation (Branch C)
Hệ thống SHALL hỗ trợ khai thác các bài viết hoặc cụm tin tích cực/lan truyền tốt bằng cách sinh trực tiếp gói đề xuất cơ hội truyền thông gồm: 1 nháp bài đăng Facebook nối sóng, 2 góc khai thác bài PR mở rộng, và 1 bản Brief kịch bản Video ngắn (tiêu đề, hook 3 giây đầu, dàn ý cảnh quay, thông điệp chính và CTA gắn với Phú Quốc/APEC), có thể lưu lại hoặc chuyển sang Chat để dựng nội dung tiếp.

#### Scenario: Chuyển cụm tin tích cực về APEC Phú Quốc thành gói cơ hội nội dung
- **WHEN** người dùng nhấn "Khai thác cơ hội & Brief Video" trên cụm bài tích cực về hạ tầng APEC Phú Quốc
- **THEN** hệ thống SHALL sinh đủ nháp bài Facebook, góc bài PR và Brief kịch bản Video ngắn dựa trên dữ liệu sự kiện thực tế trong cụm bài (không bịa số liệu ngoài nguồn), hiển thị ngay trên Dashboard kèm nút "Mở trong Chat"

### Requirement: On-Demand AI Batch Triage and Graceful LLM Error Handling
Hệ thống SHALL cho phép kích hoạt chấm điểm ngữ nghĩa hàng loạt (lọc đúng chủ đề, phát hiện tin cũ đào lại, chấm sắc thái và cấp khủng hoảng) cho các bài ở trạng thái chờ phân tích ngay từ Dashboard, và MUST trả thông báo lỗi rõ ràng, không làm treo giao diện khi dịch vụ mô hình AI tạm thời không khả dụng hoặc bị hủy giữa chừng.

#### Scenario: Chấm điểm hàng loạt các bài mới quét
- **WHEN** người dùng nhấn "Phân tích AI bài mới" khi có 15 bài đang chờ phân tích
- **THEN** hệ thống SHALL phân tích ngữ nghĩa theo từng lô, lưu kết quả vào kho lưu trữ (bảo toàn mọi bài đã được người dùng chỉnh nhãn thủ công trước đó) và cập nhật ngay KPI cùng bảng báo cáo

#### Scenario: Dịch vụ LLM lỗi hoặc hết thời gian chờ
- **WHEN** lời gọi mô hình AI trả lỗi kết nối, hết timeout hoặc bị người dùng hủy
- **THEN** hệ thống SHALL trả về thông báo lỗi tiếng Việt dễ hiểu trên Dashboard, giữ nguyên dữ liệu hiện có và cho phép người dùng thử lại hoặc chuyển sang khung Chat
