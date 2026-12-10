# Spec Delta

## Purpose

Đảm bảo dữ liệu lắng nghe mạng xã hội, Hồ sơ sự vụ, nhãn AI đã kiểm duyệt và lịch sử báo cáo được lưu trữ bền vững xuyên suốt các lần triển khai lại trên Google Cloud Run (bằng BigQuery + Firestore với tiền tố riêng không xung đột), đồng thời tự động chuyển sang lưu trữ cục bộ an toàn khi chạy trên máy cá nhân hoặc môi trường không có GCP ADC.

## ADDED Requirements

### Requirement: Automatic Cloud-First Storage Selection with Local Fallback
Hệ thống SHALL tự động phát hiện môi trường chạy lúc khởi động (hoặc theo cấu hình người dùng): ưu tiên chế độ lưu trữ bền vững trên Google Cloud khi có quyền xác thực ADC hợp lệ và thông tin project GCP, và MUST tự động chuyển mượt sang chế độ lưu trữ cục bộ khi chạy trên Desktop, môi trường không có mạng nội bộ GCP hoặc khi cấu hình chọn chế độ cục bộ.

#### Scenario: Khởi động trên Cloud Run production có ADC
- **WHEN** plugin khởi động trong container Cloud Run có Metadata Server trả về access token hợp lệ cho project GCP
- **THEN** hệ thống SHALL kích hoạt bộ lưu trữ bền vững trên đám mây, tự kiểm tra/tạo bảng và collection nếu chưa có, và báo rõ trạng thái kết nối đám mây trên Dashboard

#### Scenario: Khởi động trên Desktop hoặc môi trường không có GCP ADC
- **WHEN** plugin khởi động trên máy cá nhân không có Metadata Server và không có token `gcloud` (hoặc cấu hình đặt chế độ `local`)
- **THEN** hệ thống SHALL tự động dùng lưu trữ cục bộ không báo lỗi khởi động, giữ đầy đủ mọi tính năng Dashboard, Hồ sơ sự vụ và 7 tool

### Requirement: Isolated Cloud Schema without Colliding with Existing Production Plugins
Mọi bảng phân tích và tập dữ liệu trạng thái tạo trên GCP MUST sử dụng tiền tố định danh riêng biệt (`gaip_sl_*`) trong dataset và database mục tiêu để tuyệt đối không ghi đè, không sửa đổi và không xung đột dữ liệu với các plugin khác đang chạy chung project (như `@sungroup/social-crisis-radar`).

#### Scenario: Chạy song song với Radar Dư Luận trên cùng project GCP
- **WHEN** plugin khởi tạo bảng tin bài và bộ sưu tập Hồ sơ sự vụ trong dataset `marcom_social_listening` và Firestore mặc định
- **THEN** hệ thống SHALL chỉ đọc và ghi trên các bảng/collection mang tiền tố `gaip_sl_*` (`gaip_sl_mentions`, `gaip_sl_digests`, `gaip_sl_cases`, `gaip_sl_overrides`, `gaip_sl_watchlists`, `gaip_sl_alerts`) mà không chạm vào bất kỳ bảng hay tài liệu nào khác

### Requirement: Separation of Analytical Mentions and Mutable Workflow State
Hệ thống SHALL lưu kho tin bài và lịch sử báo cáo ngày/quý theo mô hình tối ưu cho truy vấn phân tích thời gian dài, đồng thời tách riêng toàn bộ trạng thái thay đổi tức thì (Hồ sơ sự vụ, trạng thái vòng đời, checklist, bản nháp AI, nhãn chỉnh tay Human-in-the-loop, watchlist, lịch sử cảnh báo) sang kho trạng thái hỗ trợ cập nhật tức thì mà không bị cản trở bởi độ trễ streaming buffer.

#### Scenario: Cập nhật nhãn bài viết và trạng thái Hồ sơ sự vụ ngay sau khi vừa kéo tin
- **WHEN** người dùng vừa kéo 30 bài mới vào kho đám mây và ngay lập tức chỉnh nhãn 1 bài hoặc cập nhật trạng thái Hồ sơ sự vụ
- **THEN** thay đổi MUST được ghi nhận ngay lập tức, hiển thị nhất quán khi tải lại trang và được hợp nhất chính xác vào kết quả truy vấn, KPI và Báo cáo Lãnh đạo

#### Scenario: Dữ liệu tồn tại sau khi khởi động lại hoặc triển khai lại container
- **WHEN** container Cloud Run khởi động lại hoặc được redeploy mới
- **THEN** toàn bộ tin bài đã thu thập, Hồ sơ sự vụ, bản nháp đã lưu, nhãn chỉnh tay và danh sách watchlist MUST vẫn còn nguyên vẹn khi mở lại Dashboard

### Requirement: Portable JSON Backup and Restore
Hệ thống SHALL cung cấp khả năng xuất và nhập bản sao lưu JSON (gồm watchlists, Hồ sơ sự vụ, nhãn kiểm duyệt và dữ liệu tin bài trong kỳ chọn) để người dùng chủ động chuyển dữ liệu giữa Desktop và Cloud Run hoặc dự phòng trước buổi trình chiếu.

#### Scenario: Xuất và khôi phục bản sao lưu JSON
- **WHEN** người dùng xuất bản sao lưu JSON rồi nhập lại vào một phiên bản trống (hoặc sau khi đổi môi trường)
- **THEN** hệ thống SHALL kiểm tra hợp lệ cấu trúc tệp JSON, khôi phục đầy đủ bản ghi mà không tạo trùng lặp và báo rõ số lượng mục đã khôi phục
