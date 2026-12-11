# Spec Delta

## Purpose

Cung cấp giao diện Dashboard trực quan 4 tab gắn trực tiếp trên thanh điều hướng bên trái của GenAI Platform để đội Marcom và lãnh đạo theo dõi dư luận theo thời gian thực, chỉnh sửa nhãn AI tại chỗ, xem báo cáo theo ngày đăng và chuyển nhanh ngữ cảnh cụm sự vụ sang khung Chat.

## ADDED Requirements

### Requirement: Dedicated 4-tab Dashboard in Sidebar Navigation
Hệ thống SHALL hiển thị một mục điều hướng riêng cho Trung tâm Lắng nghe & Xử lý MXH ở thanh bên trái của GenAI Platform, đi kèm huy hiệu đếm số sự vụ cấp cao đang mở, mở ra trang Dashboard độc lập gồm 4 tab chức năng: Tổng quan & Luồng tin, Xử lý Sự vụ & Tương tác MXH, Báo cáo Lãnh đạo & Quý, và Từ khóa, Nguồn & Khóa API.

#### Scenario: Mở trang Dashboard từ thanh bên trái
- **WHEN** người dùng nhấn vào mục điều hướng Lắng nghe MXH ở thanh bên trái
- **THEN** hệ thống SHALL mở trang Dashboard độc lập với đủ 4 tab, giữ khoảng trống an toàn góc trên-trái cho thanh điều khiển cửa sổ và hiển thị dữ liệu mới nhất

#### Scenario: Hiển thị huy hiệu số sự vụ cấp cao chưa xử lý
- **WHEN** tồn tại ít nhất một Hồ sơ sự vụ cấp 2 hoặc cấp 3 chưa ở trạng thái đã khép lại
- **THEN** mục điều hướng ở thanh bên trái SHALL hiển thị huy hiệu số lượng sự vụ đang mở tương ứng

### Requirement: Overview KPIs, Daily Trend Visualization and Multi-dimensional Filtering
Tab Tổng quan & Luồng tin SHALL hiển thị 4 chỉ số tổng quan (Tổng tin đề cập trong kỳ, Điểm sức khỏe thương hiệu trên thang 100, Số sự vụ cấp cao đang mở, Tỷ lệ đột biến 24 giờ so với nền), biểu đồ xu hướng theo từng ngày đăng gốc (+07:00) phân tách Báo chí và Mạng xã hội, biểu đồ phân bổ sắc thái, và bộ lọc đa chiều theo kênh, sắc thái, cấp độ khủng hoảng, trạng thái loại tin cũ/bài lan man và tìm kiếm từ khóa tiếng Việt.

Điểm sức khỏe thương hiệu SHALL được tính trên toàn bộ bài đăng trong 7 ngày gần nhất sau khi áp dụng nhãn chỉnh tay, độc lập với bộ lọc, sắp xếp, tìm kiếm và giới hạn danh sách, và SHALL hiển thị số bài đã phân tích trên tổng số bài.

#### Scenario: Chưa đủ dữ liệu để chấm điểm sức khỏe
- **WHEN** 7 ngày gần nhất có ít hơn 20 bài đã phân tích
- **THEN** thẻ điểm SHALL hiển thị `Chưa đủ dữ liệu` với màu trung tính thay vì một con số

#### Scenario: Lọc luồng tin theo kênh và sắc thái
- **WHEN** người dùng chọn bộ lọc kênh Mạng xã hội, sắc thái Tiêu cực và bật tùy chọn ẩn tin cũ đào lại
- **THEN** danh sách bài viết và cụm sự vụ SHALL chỉ hiển thị các bài khớp toàn bộ điều kiện lọc, đồng thời giữ nguyên hiệu lực của các bộ lọc khi làm mới dữ liệu

#### Scenario: Trạng thái rỗng và bảo mật liên kết nguồn
- **WHEN** không có bài viết khớp bộ lọc hoặc một bài viết chứa đường dẫn nguồn không thuộc giao thức `http:`/`https:`
- **THEN** hệ thống SHALL hiển thị thông báo trạng thái rỗng rõ ràng mà không lỗi giao diện, và MUST hiển thị liên kết không hợp lệ dưới dạng văn bản thuần thay vì thẻ liên kết có thể kích hoạt mã độc

### Requirement: Inline Human-in-the-Loop AI Label Correction
Hệ thống SHALL cho phép người dùng chỉnh sửa trực tiếp nhãn AI của bất kỳ bài viết nào ngay trên Dashboard (đúng chủ đề hay lan man, tin cũ đào lại, sắc thái, cấp độ khủng hoảng 0–3, phân loại Social Care) và phản ánh ngay lập tức thay đổi đó lên các chỉ số KPI và Báo cáo Lãnh đạo.

#### Scenario: Chỉnh sửa nhãn bài bị AI đánh giá nhầm
- **WHEN** người dùng đổi nhãn một bài từ Tiêu cực (Cấp 2) sang Trung tính (Cấp 0) hoặc đánh dấu là bài lan man ngay trên thẻ bài viết
- **THEN** hệ thống SHALL lưu bền vững nhãn đã chỉnh, gắn dấu đã được người dùng kiểm duyệt và cập nhật ngay KPI sức khỏe thương hiệu cùng số liệu báo cáo mà không bị ghi đè khi quét tin lần sau

### Requirement: One-Click Open in Chat with Prefilled Context
Mỗi cụm sự vụ, Hồ sơ sự vụ và bài viết trên Dashboard SHALL cung cấp nút "Mở trong Chat" để chuyển ngay người dùng sang khung Chat của GenAI Platform với nội dung câu lệnh đã điền sẵn đầy đủ ngữ cảnh (tiêu đề cụm, cấp độ, số bài, kênh, tóm tắt, liên kết tiêu biểu và gợi ý hành động).

#### Scenario: Mở cụm sự vụ từ Dashboard sang phiên Chat
- **WHEN** người dùng nhấn nút "Mở trong Chat" trên một cụm sự vụ Phú Quốc/APEC
- **THEN** hệ thống SHALL chuyển màn hình về giao diện Chat, mở phiên làm việc mới (hoặc trống sẵn có) với khung soạn thảo đã điền sẵn ngữ cảnh sự vụ để người dùng xem lại hoặc gửi ngay

#### Scenario: Người dùng chưa chọn không gian làm việc
- **WHEN** người dùng nhấn "Mở trong Chat" trong khi chưa có không gian làm việc nào hợp lệ
- **THEN** hệ thống SHALL hiển thị thông báo hướng dẫn chọn không gian làm việc thay vì gây lỗi trang

### Requirement: Global Crisis Alert Toast and Backward-Compatible Chat Cards
Hệ thống SHALL hiển thị thông báo nổi toàn cục khi phát hiện sự vụ cấp 2 hoặc cấp 3 mới (cho phép bấm xem ngay trên Dashboard hoặc đóng mà không chặn thao tác các vùng khác), đồng thời MUST duy trì hoạt động đầy đủ của biểu mẫu cấu hình khóa API trên trang chi tiết Plugin và 2 thẻ kết quả trong khung chat.

#### Scenario: Xuất hiện sự vụ khủng hoảng mới khi người dùng đang ở màn hình Chat
- **WHEN** hệ thống phát hiện một sự vụ mới ở mức Cảnh báo sớm (Cấp 2) hoặc Khẩn cấp (Cấp 3)
- **THEN** thông báo nổi SHALL xuất hiện gọn gàng ở góc màn hình với nút "Mở Hồ sơ sự vụ" và nút "Đóng", đồng thời giữ nguyên tương tác bình thường trên toàn bộ vùng màn hình còn lại

#### Scenario: Kiểm duyệt thương hiệu và Việt hóa giao diện
- **WHEN** người dùng xem bất kỳ màn hình, thẻ kết quả, thông báo lỗi hay tài liệu hướng dẫn nào của plugin
- **THEN** mọi nội dung hiển thị MUST sử dụng tên thương hiệu "GenAI Platform", hỗ trợ tiếng Việt đầy đủ và không để lộ chuỗi nội bộ không được phép hoặc chuỗi `null`/`undefined`
