# @sungroup/gaip-social-listening

Plugin **Trung tâm Lắng nghe Mạng xã hội & Báo chí** dành cho **GenAI Platform** — tích hợp Dashboard 4 tab trực quan, động cơ AI 3 nhánh (Hồ sơ khủng hoảng, Social Care MXH, Cơ hội PR & Video) và báo cáo báo chí lãnh đạo theo ngày đăng gốc (ưu tiên từ khóa Phú Quốc & APEC).

## Cài đặt vào GenAI Platform

### Cách 1: Cài trực tiếp trong ứng dụng (khuyên dùng)
1. Build gói phân phối (nếu chưa có thư mục `lib/`):
   ```sh
   pnpm install
   pnpm run build
   ```
2. Mở **GenAI Platform** → mục **Plugin** → **Thêm plugin**.
3. Nhập đường dẫn thư mục tuyệt đối của plugin hoặc URL kho GitHub.
4. Mở mục **Lắng nghe MXH** trên thanh bên trái hoặc trang chi tiết plugin để cấu hình tùy chọn `APIFY_API_TOKEN`, `SMCC_API_KEY`, `SOCIALHEAT_API_KEY` và `CRISIS_WEBHOOK_URL`.

### Cách 2: Cập nhật phiên bản mới
1. Trên **GenAI Platform**, mở mục **Plugin**, gỡ phiên bản cũ của `@sungroup/gaip-social-listening`.
2. Cài lại từ kho nguồn mới nhất và bật lại plugin.

## Kiến trúc 4 tab Dashboard

- **Tổng quan & Luồng tin:** 4 KPI tổng quan, biểu đồ SVG xu hướng ngày (`+07:00`) Báo chí vs MXH, phân bổ sắc thái, bộ lọc đa chiều, chỉnh nhãn AI tại chỗ (Human-in-the-loop) và nút **Mở trong Chat**.
- **Xử lý Sự vụ & Tương tác MXH:** Quản trị Hồ sơ sự vụ Khủng hoảng (Nhánh A) theo **5 bước** (Sàng lọc → Vấn đề → Báo chí → Quyết định → Thực hiện & đóng, không có bước phê duyệt) kèm **Checklist thực thi 1 chạm ("AI làm giúp")** theo phòng ban và **Radar Quét độ lan truyền** trực tiếp từ kho tin + Google News VN, Social Care & phát hiện Seeding (Nhánh B), và Khai thác cơ hội PR & Brief Video (Nhánh C).
- **Báo cáo Lãnh đạo & Quý:** Tổng hợp theo ngày đăng gốc `+07:00`, minh bạch nguồn chỉ số & Tier 1/2/3, xuất Markdown / HTML 1 chạm.
- **Từ khóa, Nguồn & Khóa API:** Quản lý Watchlists, bật/tắt nguồn, cấu hình khóa bảo mật trên GenAI Platform và Sao lưu / Khôi phục JSON.

## Phát triển & Kiểm thử

```sh
pnpm run typecheck
pnpm run build
TZ=UTC pnpm test
pnpm pack --dry-run
```
