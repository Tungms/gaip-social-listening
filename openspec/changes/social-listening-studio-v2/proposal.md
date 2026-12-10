# Proposal

## Why

Bản v0.1.0 của `@sungroup/gaip-social-listening` đã giải quyết tốt phần thu thập báo chí VN tốc độ cao (<1s), Apify, khung SMCC/SocialHeat, lọc ngữ nghĩa chống tin cũ/bài lan man và 7 tool trong khung chat, nhưng thiếu một giao diện Dashboard trực quan để đội Marcom theo dõi hàng ngày và xử lý trực tiếp từng loại bài mạng xã hội/báo chí. Trong khi đó, plugin `Radar Dư Luận` hiện có trên production mới dừng ở tin Google News/Search và chỉ hỗ trợ 1 hướng xử lý (Holding Statement cho khủng hoảng), chưa gom cụm thành Hồ sơ sự vụ có vòng đời, chưa hỗ trợ Social Care (phản hồi comment/inbox theo kênh, phân loại seeding/tin giả) hay khai thác bài tích cực thành cơ hội nội dung/video.

Nâng cấp trực tiếp `@sungroup/gaip-social-listening` lên v2 (v0.2.0) sẽ biến plugin thành một **Trung tâm Lắng nghe & Xử lý Mạng xã hội** trực quan, khép kín từ thu thập → lọc 2 lớp → xử lý trọn cả 3 loại bài (Khủng hoảng, Social Care, Cơ hội PR/Video) → báo cáo lãnh đạo, đồng thời lưu bền vững trên Cloud Run (BigQuery + Firestore) mà vẫn chạy mượt trên Desktop.

## What Changes

- Bổ sung **Trang Dashboard trực quan 4 tab** đăng ký ở thanh bên trái GenAI Platform (`main`, `sidebar.panellist`, badge đếm sự vụ `sidebar.panellist.trailing`, toast cảnh báo `shell.overlay`), xây bằng React TSX đóng gói qua `esbuild` (external React theo `PLATFORM_MODULES`), vẫn giữ nguyên `plugins.bundle.config` và 2 thẻ `tool.call.toolview` trong chat.
- Bổ sung **Động cơ Xử lý Bài MXH (Action Engine)** chạy AI trực tiếp tại chỗ qua `ctx.llm.stream` + `ctx.agentDefaultModel` (không cần API key riêng) cho đủ **3 nhánh nghiệp vụ** kèm nút **"Mở trong Chat"** 1 chạm (`ctx.uiWorkspace.startSession`):
  - **Nhánh A — Hồ sơ sự vụ Khủng hoảng:** Gom nhiều bài cùng sự vụ thành 1 Hồ sơ có vòng đời (`new → verifying → pending_approval → mitigating → resolved`), sinh trọn bộ Holding Statement + 5 Q&A + Checklist 0–24h theo phòng ban + Lưu ý Người phát ngôn, theo dõi tiến độ và bắn cảnh báo Webhook.
  - **Nhánh B — Social Care & Kiểm duyệt MXH:** Phân loại `Khách thật cần hỗ trợ` vs `Nghi seeding / Tin giả`, sinh 3 phương án trả lời comment/inbox theo giọng từng kênh (`Facebook`, `TikTok`, `YouTube`, `Báo chí`), cho phép người dùng chỉnh sửa nhanh nhãn AI tại chỗ (Human-in-the-loop).
  - **Nhánh C — Cơ hội truyền thông (Tin tích cực / Viral):** Chuyển cụm bài tích cực thành nháp bài Facebook nối sóng, góc khai thác PR và Brief kịch bản Video ngắn (gắn trực tiếp với trọng tâm Phú Quốc & APEC).
- Nâng cấp **Tầng lưu trữ bền vững lai (Cloud Run GCP + Local Fallback):** Tích hợp zero-dependency REST API qua Metadata Server ADC vào BigQuery (`marcom_social_listening.gaip_sl_*`) cho kho tin bài & phân tích theo ngày/quý và Firestore (`gaip_sl_*`) cho trạng thái CRUD nhanh (Hồ sơ sự vụ, nhãn chỉnh tay, bản nháp, watchlist, lịch sử cảnh báo), tách tiền tố `gaip_sl_*` để không xung đột với `Radar Dư Luận`; tự động fallback về `node:sqlite` + `ctx.storageDomain` kèm sao lưu/khôi phục JSON khi chạy Desktop/offline.
- Bổ sung **Lớp Host HTTP/Fetch API** qua `ctx.connection.fetch.register('/api/social-listening/*')` và mở rộng các tool `listening_*` cho agent để Chat và Dashboard dùng chung một nguồn dữ liệu và trạng thái sự vụ.

## Capabilities

### New Capabilities
- `visual-dashboard-ui`: Trang Dashboard 4 tab trên thanh bên trái GenAI Platform (KPI, biểu đồ xu hướng `+07:00`, lọc đa chiều, sửa nhãn AI tại chỗ, toast cảnh báo nổi và nút "Mở trong Chat" có sẵn ngữ cảnh).
- `social-action-workflows`: Xử lý trực tiếp bài lắng nghe MXH & cụm sự vụ cho cả 3 nhánh (Hồ sơ khủng hoảng & Holding/Q&A/Checklist, Social Care & phân loại seeding/reply theo kênh, Cơ hội nội dung/Brief Video cho tin tích cực) cùng cơ chế gọi LLM trực tiếp từ Host.
- `cloud-durable-storage`: Lưu trữ bền vững lai trên Cloud Run (BigQuery REST v2 + Firestore REST v1 qua ADC với tiền tố `gaip_sl_*`, không SDK nặng) và fallback tự động về SQLite cục bộ + JSON Export/Import trên Desktop.
- `dashboard-host-api`: Hệ thống endpoint exact-path `/api/social-listening/*` đăng ký qua `ctx.connection.fetch.register` phục vụ giao tiếp an toàn giữa Client Dashboard và Host Plugin trên cả Web và Desktop.

### Modified Capabilities
<!-- Không có spec cũ nào trong openspec/specs/ vì OpenSpec mới khởi tạo. -->

## Impact

- **Mã nguồn plugin (`/Users/tungms/gaip-plugins/gaip-social-listening`):**
  - Thêm `src/client/` (TypeScript + React JSX) và script build `esbuild` xuất `lib/client.js` theo định dạng `window.__ModuleLoader__.load`.
  - Thêm `src/api/` (routes `ctx.connection.fetch`), `src/ai/` (Action Engine gọi `ctx.llm.stream` + parser Zod), `src/storage/gcp-auth.ts`, `src/storage/bigquery-repo.ts`, `src/storage/firestore-store.ts`, `src/storage/hybrid-factory.ts`, và bổ sung tool quản lý Hồ sơ sự vụ & hành động AI trong `src/tools/`.
  - Cập nhật `package.json` (`version: "0.2.0"`, `exports["./client"]: "./lib/client.js"`, `dsh.client.inject` bổ sung `ui-layout`, `ui-sidebar`, `ui-workspace`, `ui-conversation`, `client-locale`, `client-connection`; thêm `peerDependencies` tùy chọn `@deepseek-ai/dsh-client-connection`, `@deepseek-ai/dsh-llm`, `@deepseek-ai/dsh-agent-default-model`).
- **Tương thích & Triển khai:**
  - Giữ nguyên 100% tương thích ngược với 7 tool `listening_*`, 2 bundled skills và 28 test hồi quy hiện có.
  - Không sửa bất kỳ file nào trong repo `marcom-harness`; không xung đột bảng/collection với `@sungroup/social-crisis-radar` trên Cloud Run (`sgr-hack-agentcore`).
