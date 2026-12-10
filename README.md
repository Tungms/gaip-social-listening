# @sungroup/gaip-social-listening

Plugin **Lắng nghe Mạng xã hội & Báo chí** dành cho **GenAI Platform** — hỗ trợ phát hiện sớm khủng hoảng truyền thông và tổng hợp báo cáo báo chí lãnh đạo theo ngày đăng gốc (ưu tiên từ khóa Phú Quốc & APEC).

## Cài đặt nhanh vào GenAI Platform

### Cách 1: Cài trực tiếp trong ứng dụng (khuyên dùng)
1. Build plugin (nếu chưa có thư mục `lib/`):
   ```sh
   pnpm install
   pnpm run build
   ```
2. Mở **GenAI Platform** → mục **Plugin** → **Thêm plugin**.
3. Nhập đường dẫn thư mục tuyệt đối:
   ```text
   <đường-dẫn-thư-mục-plugin>
   ```
4. Mở trang chi tiết plugin vừa cài để nhập (tùy chọn) `APIFY_API_TOKEN`, `SMCC_API_KEY`, `SOCIALHEAT_API_KEY` và `CRISIS_WEBHOOK_URL`.

### Cách 2: Cài qua dòng lệnh
Thoát hẳn GenAI Platform (biểu tượng khay → Quit), sau đó chạy:
```sh
"/Applications/GenAI Platform.app/Contents/Resources/runtime/cli/bin/dsh" plugin --profile desktop add <đường-dẫn-thư-mục-plugin>
```
Mở lại ứng dụng để sử dụng.

## Phát triển & Kiểm thử

```sh
pnpm run typecheck
pnpm run build
pnpm test
pnpm pack --dry-run
```
