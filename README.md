# @sungroup/gaip-social-listening

## Chạy Apify thủ công

Apify mặc định tắt. Trong GenAI Platform, mở **Lắng nghe dư luận → Từ khóa & cảnh báo → Cảnh báo Webhook & Khóa API**, dán token vào ô **Apify API Token** rồi chọn **Lưu**. Đây là giá trị token, không phải tên biến; ứng dụng gửi token tới kho thông tin xác thực phía máy chủ dưới reference `APIFY_API_TOKEN`. Không đưa token vào cấu hình plugin, chat hoặc log.

Quản trị viên đặt `apifyManualEnabled: true` trong cấu hình plugin cùng `apifyMaxChargeUsd`, `apifyTimeoutSecs` và `apifyMaxItems`; mặc định lần lượt là 0,25 USD, 30 giây và 10 kết quả. Cấu hình tối đa một Actor trong `apifyActorIds`; để trống dùng Google Search Scraper. Các bước trong giao diện dùng reference mặc định `APIFY_API_TOKEN`; nếu đổi `apifyTokenEnv`, cần lưu token vào reference tương ứng bằng cấu hình quản trị của ứng dụng.

Gửi yêu cầu thủ công tới `POST /api/social-listening/fetch` với JSON chứa `"sources":["apify"]`, `"apifyManual":true` và `"keywords":["Sun Group"]`. Plugin kiểm tra gói Free của tài khoản tương ứng token qua API Apify và loại giá Actor trước khi chạy; thiếu thông tin hoặc loại giá không hỗ trợ sẽ không chạy. Các lượt quét nền và công cụ chat không tự chạy Apify. Gói Free dừng dịch vụ khi hết hạn mức theo [Apify](https://docs.apify.com/account/subscriptions); giới hạn từng lượt không bao gồm toàn bộ chi phí tài nguyên và không thay thế trần tài khoản. Nếu kết nối bị gián đoạn, kiểm tra trạng thái trên Apify trước khi thử lại vì Actor có thể vẫn chạy.

Plugin **Lắng nghe dư luận** dành cho **GenAI Platform** — tổng hợp, lọc nhiễu, báo cáo và cảnh báo dư luận **Sun Group** (toàn Tập đoàn, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc & APEC 2027) với bản tin nhanh 1 bước trong Chat, Dashboard 3 tab, khung xem nhanh cụm sự vụ (chỉ đọc) và báo cáo lãnh đạo theo ngày đăng gốc.

## Cài đặt vào GenAI Platform

### Cách 1: Cài trực tiếp trong ứng dụng (khuyên dùng)
1. Build gói phân phối (nếu chưa có thư mục `lib/`):
   ```sh
   pnpm install
   pnpm run build
   ```
2. Mở **GenAI Platform** → mục **Plugin** → **Thêm plugin**.
3. Nhập đường dẫn thư mục tuyệt đối của plugin hoặc URL kho GitHub.
4. Mở mục **Lắng nghe dư luận** trên thanh bên trái hoặc trang chi tiết plugin để cấu hình tùy chọn `APIFY_API_TOKEN`, `SMCC_API_KEY`, `SOCIALHEAT_API_KEY` và `CRISIS_WEBHOOK_URL`.

### Cách 2: Cập nhật phiên bản mới
1. Trên **GenAI Platform**, mở mục **Plugin**, gỡ phiên bản cũ của `@sungroup/gaip-social-listening`.
2. Cài lại từ kho nguồn mới nhất và bật lại plugin.

## Kiến trúc 3 tab Dashboard

- **Tổng quan & Luồng tin:** 4 KPI (Tổng tin đề cập, Điểm sức khỏe thương hiệu, **Điểm nóng cần lưu ý**, Tỷ lệ đột biến 24h), biểu đồ xu hướng ngày (`+07:00`), phân bổ sắc thái / cấp độ, khối **Điểm nóng & Cụm sự vụ nổi bật** với nút **Xem nhanh** mở khung xem nhanh cụm sự vụ (chỉ đọc: tóm tắt, biểu đồ số bài theo ngày, dòng thời gian bài gốc; bàn giao qua **Mở trong Chat**, **Gửi cảnh báo Webhook** có xem trước, **Sao chép tóm tắt**) và Luồng tin chi tiết với bộ lọc đa chiều, lọc nhanh Rủi ro / Phản hồi khách / Tích cực, chỉnh nhãn AI tại chỗ.
- **Báo cáo Lãnh đạo & Định kỳ:** Tổng hợp theo ngày đăng gốc `+07:00`, minh bạch nguồn chỉ số & Tier 1/2/3, xuất Markdown / HTML 1 chạm.
- **Từ khóa, Nguồn & Cảnh báo:** Quản lý Watchlists, bật/tắt nguồn, cấu hình Webhook cảnh báo (`CRISIS_WEBHOOK_URL`) và khóa API, Sao lưu / Khôi phục JSON.

Từ v0.6.0 plugin không còn tab quản lý hồ sơ sự vụ; dữ liệu cũ trong BigQuery `gaip_sl_*` được giữ nguyên.

## Phát triển & Kiểm thử

```sh
pnpm run typecheck
pnpm run build
TZ=UTC pnpm test
pnpm pack --dry-run
```

Catalog treg mở từ mục Nguồn thu thập dữ liệu trong tab Từ khóa, Nguồn & Cảnh báo, cho phép duyệt các nhóm và nền tảng công khai, tìm kiếm và xem chi tiết năng lực, nhà cung cấp và giá tham khảo. Catalog chỉ đọc metadata, không cần tài khoản và không gọi API tính phí.

Catalog treg dùng các hình SVG từ [catalog treg](https://treg.to/catalog), lưu trong client để giữ màu và hoạt động khi không tải được ảnh từ treg. Các nền tảng mới chưa có hình dùng biểu tượng dự phòng.

## Quét tin theo giờ trên Cloud Run

Bật `enableBackgroundPoller` và đặt `pollIntervalMinutes` để quét theo chu kỳ tính từ lúc bật; mặc định quét nền tắt. Plugin dùng cùng watchlist và kho tin như **Quét tin ngay**, đánh giá và gửi cảnh báo tự động khi vượt ngưỡng, không chạy phân tích AI trong lượt quét nền và ghi log bắt đầu cùng kết quả kể cả khi không có tin mới. Trên Cloud Run, khóa GCS `social-listening/scan-lock.json` ngăn hai lượt quét chạy đồng thời, và các mốc `social-listening/scan-slots/` ngăn chạy lại một khoảng đã bắt đầu sau khi khởi động lại. Lỗi hoặc hủy với kết quả chưa chắc chắn giữ khóa để tránh chạy chồng.

Nếu log báo khóa tồn đọng, kiểm tra nội dung khóa và generation bằng `gcloud storage objects describe gs://BUCKET/social-listening/scan-lock.json` và `gcloud storage cat gs://BUCKET/social-listening/scan-lock.json`. Xác minh revision và tiến trình chủ khóa đã dừng, mọi thao tác quét từ nó đã kết thúc và các job BigQuery liên quan không còn PENDING hoặc RUNNING trước khi xóa khóa; không xóa chỉ vì khóa đã cũ. Sau khi xác minh, dùng `gcloud storage rm --if-generation-match=GENERATION gs://BUCKET/social-listening/scan-lock.json`, thay `GENERATION` bằng giá trị vừa kiểm tra; nếu generation thay đổi, kiểm tra lại thay vì xóa khóa mới. Mốc khoảng quét đã ghi không được xóa để chạy lại tùy tiện; lượt quét bị gián đoạn có thể chạy thủ công sau khi xử lý khóa.

The overview shows the last update time, metrics and charts, followed by filters, risk clusters and the detailed feed.
