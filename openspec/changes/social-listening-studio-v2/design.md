# Design

## Context

Xem `proposal.md` (phần Why & What Changes) để nắm động lực nghiệp vụ và phạm vi nâng cấp.

Hiện tại `@sungroup/gaip-social-listening` (`v0.1.0`) đã có lõi Host Plugin ổn định (28/28 tests pass dưới `TZ=UTC`, live RSS 6 báo VN + Google News chạy <1s, Apify adapter, khung SMCC/SocialHeat, SQLite FTS5, 7 tool `listening_*`, 2 bundled skills, chống SSRF/XSS, đã cài chạy thành công trên Cloud Run production). Giao diện client hiện chỉ là một file JS thuần (`client.js`) đăng ký `plugins.bundle.config` và 2 thẻ `tool.call.toolview`.

Khảo sát trực tiếp mã nguồn `marcom-harness` (`dsh 0.2.3-alpha.4`, `Cordis 4.2.0-alpha.3`) và cấu hình Cloud Run (`deploy/gcp/`) xác nhận các ràng buộc kỹ thuật nền tảng sau:
- **Cordis v4:** `export const inject` bắt buộc là mảng (vd `['tools']`), tuyệt đối không dùng object `{ required, optional }`; các service tùy chọn (`connection`, `llm`, `agentDefaultModel`, `skills`, `storageDomain`, `web`, `credentials`) đăng ký reactive qua `ctx.inject([...], fn)` hoặc đọc an toàn qua `ctx.get(...)`.
- **Host–Client API:** `ctx.connection.fetch.register(route)` (`@deepseek-ai/dsh-client-connection`) hỗ trợ route exact-path dưới `/api/...`, hoạt động đồng nhất trên cả Web và Desktop, tự áp sẵn auth owner & Origin fence.
- **Host LLM:** `ctx.llm.stream(options)` (`@deepseek-ai/dsh-llm`) + `ctx.agentDefaultModel.currentSelection()` (`@deepseek-ai/dsh-agent-default-model`) gọi thẳng model nền tảng (Vertex AI `gemini-4-hydrogen` trên Cloud Run, gateway/model mặc định trên Desktop) mà không cần API key riêng.
- **Sidebar Dashboard & Open-in-Chat:** `main` (`key: 'social-listening'`), `sidebar.panellist` (`id: 'social-listening'`), `sidebar.panellist.trailing` (badge), `shell.overlay` (toast với `pointer-events: auto`), và `ctx.uiWorkspace.startSession(undefined, { prompt, whenDraftExists: 'replace' })`.
- **Cloud Run GCP:** `app-runtime-sa@sgr-hack-agentcore.iam.gserviceaccount.com` đã có sẵn `bigquery.dataEditor`, `bigquery.jobUser` trên dataset `marcom_social_listening` (`asia-southeast1`) và `datastore.user` (Firestore `(default)`), tương tác theo chuẩn zero-dependency REST API qua Metadata Server ADC như `deploy/gcp/plugin-hub/storage.mjs`.

## Goals / Non-Goals

**Goals:**
- Cung cấp trải nghiệm Dashboard 4 tab mượt, trực quan, tự ăn Dark/Light theme của GenAI Platform, và toàn bộ 3 nhánh hành động (A: Hồ sơ sự vụ Khủng hoảng, B: Social Care & Seeding, C: Cơ hội PR & Brief Video) chạy AI 1 chạm ngay trên Dashboard kèm nút "Mở trong Chat".
- Đảm bảo bền vững dữ liệu 100% qua mọi lần redeploy Cloud Run bằng kiến trúc lưu trữ lai BigQuery + Firestore không thêm SDK native nặng, tách biệt hoàn toàn khỏi `@sungroup/social-crisis-radar` bằng tiền tố `gaip_sl_*`, và tự động fallback sạch về SQLite + `storageDomain` trên Desktop.
- Giữ gói phân phối gọn nhẹ (commit sẵn `lib/index.js` + `lib/client.js`, không có `"prepare"` cần build khi cài từ GitHub), giữ 100% tương thích ngược với 7 tool `listening_*` và 28 tests hiện có.

**Non-Goals:**
- Không sửa mã nguồn `marcom-harness` hay chỉnh sửa dữ liệu/bảng của plugin `@sungroup/social-crisis-radar` ("Radar Dư Luận").
- Không tích hợp đăng bài tự động lên Facebook/TikTok/YouTube từ bản v2 này (chỉ soạn nháp, sao chép, lưu lịch sử hoặc chuyển sang Chat/Webhook).
- Không triển khai kết nối API thương mại trực tiếp SMCC.vn / SocialHeat khi chưa có thông tin endpoint & tài khoản thật từ Marcom (vẫn giữ khung adapter và form cấu hình khóa sẵn sàng).

## Decisions

### 1. Kiến trúc lưu trữ lai: BigQuery REST v2 + Firestore REST v1 (Cloud Run) / SQLite + `storageDomain` (Local Fallback)
- **Lựa chọn:** Tách 2 tầng dữ liệu theo bản chất đọc/ghi:
  1. **Tầng Kho tin bài & Phân tích (`MentionRepository`):** Trên Cloud Run dùng **BigQuery REST v2** (dataset `marcom_social_listening`, region `asia-southeast1`, bảng `gaip_sl_mentions` và `gaip_sl_digests`) để lưu lượng tin lớn, truy vấn theo ngày đăng `+07:00` và tổng hợp quý; trên Desktop/offline dùng `SqliteMentionRepository` (`node:sqlite`) như v0.1.0.
  2. **Tầng Trạng thái CRUD tức thì (`WorkflowStateStore`):** Trên Cloud Run dùng **Firestore REST v1** (database `(default)`, các collection `gaip_sl_cases`, `gaip_sl_overrides`, `gaip_sl_watchlists`, `gaip_sl_alerts`) cho Hồ sơ sự vụ, vòng đời trạng thái, checklist, bản nháp AI, nhãn chỉnh tay Human-in-the-loop, watchlist và lịch sử cảnh báo; trên Desktop/offline dùng `ctx.storageDomain` (`social_listening` v2) hoặc `SqliteWorkflowStore`.
  3. **Hợp nhất nhãn (Overlay Join):** Khi đọc danh sách bài, KPI hoặc Báo cáo Lãnh đạo, tầng dịch vụ hợp nhất `gaip_sl_overrides` (nhãn AI mới nhất / nhãn người dùng chỉnh tay) đè lên bản ghi `gaip_sl_mentions` theo `mentionId` trong bộ nhớ.
- **Lý do & Phương án thay thế đã cân nhắc:**
  - *Tại sao không dùng mỗi BigQuery?* BigQuery streaming insert (`insertAll`) chặn câu lệnh `UPDATE`/`DELETE` trong 30–90 phút (streaming buffer) — nếu dùng BigQuery để lưu trạng thái Hồ sơ sự vụ hay sửa nhãn AI tại chỗ thì bấm nút trên Dashboard sẽ lỗi ngay sau khi vừa quét tin.
  - *Tại sao dùng zero-dependency REST API thay vì `@google-cloud/bigquery` + `@google-cloud/firestore`?* SDK chính thức của Google kéo theo gRPC/protobuf hàng chục MB và native bindings dễ gãy khi cài plugin từ GitHub trên cả macOS Electron lẫn Cloud Run Linux. Pattern `AccessTokenProvider` (Metadata Server `169.254.169.254` → fallback `gcloud` CLI → fallback Local) đã được kiểm chứng ngay trong `marcom-harness/deploy/gcp/plugin-hub/storage.mjs`.
- **Cơ chế chọn backend (`Config.storageMode`):** `'auto'` (mặc định: thử lấy ADC token với timeout 2.5s; thành công + có `gcpProjectId`/`GOOGLE_CLOUD_PROJECT` → bật `gcp`, thất bại → tự fallback `local`), `'gcp'`, `'local'`.

### 2. Lớp giao tiếp Client ↔ Host bằng `ctx.connection.fetch.register` (exact paths)
- **Lựa chọn:** Đăng ký 9 exact-path routes dưới `/api/social-listening/*` trong `ctx.inject(['connection'], ...)`:
  - `GET /api/social-listening/overview` (KPI, series xu hướng theo ngày `+07:00`, sắc thái, kênh, cụm sự vụ, danh sách bài đã lọc & trạng thái storage backend).
  - `POST /api/social-listening/fetch` (kích hoạt quét RSS/Apify/SMCC/SocialHeat + tùy chọn chạy luôn AI triage cho bài mới).
  - `POST /api/social-listening/override` (cập nhật nhãn Human-in-the-loop: `isRelevant`, `isOldRecycled`, `sentiment`, `crisisLevel`, `socialCareTag`, `handledStatus`, `topic`).
  - `GET, POST /api/social-listening/cases` (liệt kê, tạo mới từ `clusterId`/`mentionIds`, cập nhật vòng đời `status`, `assignee`, `checklist`, lưu `drafts`, xóa/đóng Hồ sơ sự vụ).
  - `POST /api/social-listening/ai-action` (chạy AI 1 chạm theo `action`: `'crisis_pack'` | `'social_care_reply'` | `'opportunity_brief'` | `'triage_batch'`).
  - `GET, POST /api/social-listening/report` (tạo Báo cáo Lãnh đạo theo ngày đăng / Báo cáo quý, lưu digest vào `gaip_sl_digests` và xuất Markdown/HTML).
  - `GET, POST /api/social-listening/watchlists` (CRUD watchlist & bật/tắt nguồn).
  - `GET, POST /api/social-listening/alert` (lấy cảnh báo nóng chưa đọc cho toast `shell.overlay`, đánh dấu đã đọc, gửi Webhook / `dryRun`).
  - `GET, POST /api/social-listening/backup` (xuất / nhập bản sao lưu JSON hợp lệ qua Zod).
- **Lý do & Thay thế:** Chọn `ctx.connection.fetch.register` thay vì `ctx.webServer.register` (chỉ có trên Web, không chạy trên Electron IPC) hay `ctx.typertGateway` (phức tạp, phải khai báo protocol nội bộ). Client gọi bằng đường dẫn tương đối `api/social-listening/...` (không dấu `/` đầu) để an toàn khi deploy sau reverse proxy.

### 3. AI Action Engine trên Host (`src/ai/action-engine.ts`) dùng `ctx.llm.stream` + Zod validation
- **Lựa chọn:** Xây dựng một module `ActionEngine` duy nhất trên Host dùng `ctx.llm.stream(...)` với model từ `ctx.agentDefaultModel.currentSelection()` (fallback lỗi rõ nếu thiếu dịch vụ LLM), ép đầu ra JSON chuẩn bằng prompt có cấu trúc + strip markdown fence + kiểm tra lại bằng Zod schema (có 1 lần tự sửa/fallback nhẹ nếu JSON thừa văn bản):
  - **`crisis_pack` (Nhánh A):** Trả về `{ incidentSummary, severityJustification, holdingStatement, qna: [{ question, answer }], checklist: [{ window, department, action, done: false }], spokespersonNotes: { say: [], avoid: [] } }`.
  - **`social_care_reply` (Nhánh B):** Trả về `{ sourceAssessment: { tag, confidence, rationale, recommendedHandling }, replies: [{ style, label, text }] }` với 3 giọng (`public_concise`, `empathetic_inbox`, `neutral_fact`) tùy biến theo kênh `facebook | tiktok | youtube | press`.
  - **`opportunity_brief` (Nhánh C):** Trả về `{ facebookPostDraft, prAngles: [{ headline, angle, targetOutletTier }], videoBrief: { title, durationSec, hook3s, scenes: [{ beat, visual, voiceover }], keyMessage, cta } }`.
  - **`triage_batch`:** Chấm lô tối đa 15 bài `pending`/lượt bằng đúng rubric Phú Quốc & APEC, chỉ ghi các bài chưa bị gắn cờ `userOverridden = true`.
- **Lý do:** Không cần quản lý thêm API key AI, tự động chạy qua Vertex AI (`gemini-4-hydrogen`) trên Cloud Run và qua Sun Group GenAI Gateway trên Desktop, tận dụng prefix caching của harness. Kết quả trả về ngay trên Dashboard và có thể lưu thẳng vào `case.drafts` hoặc đẩy sang Chat qua `ctx.uiWorkspace.startSession`.

### 4. Kiến trúc Client UI (`src/client/*.tsx` → `esbuild` → `lib/client.js`)
- **Lựa chọn:** Chuyển từ `client.js` viết tay sang TypeScript + React JSX trong `src/client/` (tách rõ `api.ts`, `styles.ts`, `components/Charts.tsx`, `tabs/OverviewTab.tsx`, `tabs/ActionsTab.tsx`, `tabs/ReportTab.tsx`, `tabs/SourcesTab.tsx`, `slots/ConfigForm.tsx`, `slots/ToolCards.tsx`, `slots/CrisisToast.tsx`), build bằng `esbuild` format `cjs` bọc banner/footer `window.__ModuleLoader__.load({ id: "@sungroup/gaip-social-listening", factory(require) { ... } })`, đặt **external** toàn bộ `PLATFORM_MODULES` (`react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `@deepseek-ai/dsh-client-*`, `zod`).
- **Biểu đồ & CSS:** Vẽ biểu đồ cột/đường xu hướng theo ngày và thanh phân bổ sắc thái bằng **SVG thuần** (nhẹ <5 KB, sắc nét, responsive, không kéo thêm thư viện biểu đồ nặng); CSS dùng chuỗi template gắn qua `ctx.effect` và kế thừa biến CSS theme (`--dsw-*`, `--dsh-frame-leading-clearance`) để tương thích tự động Dark/Light mode và không bị thanh cửa sổ che khuất.
- **Bảo mật UI:** Giữ nguyên `safeHttpUrl()` (chỉ cho phép `http:`/`https:`), `RemoteResult` unwrapping (`{ ok, value } | { ok, error }`) cho `ctx.remote.credentials`, và thẻ non-null cho `tool.call.toolview`.
- **Manifest `package.json`:** Cập nhật `exports["./client"]: "./lib/client.js"` (và xóa file `client.js` gốc ở root sau khi chuyển hẳn sang `lib/client.js`), bổ sung vào `dsh.client.inject`: `@deepseek-ai/dsh-client-locale`, `@deepseek-ai/dsh-client-ui-layout`, `@deepseek-ai/dsh-client-ui-sidebar`, `@deepseek-ai/dsh-client-ui-workspace`, `@deepseek-ai/dsh-client-ui-conversation`, `@deepseek-ai/dsh-client-connection` (giữ nguyên `dsh-api-remotes`, `ui-plugin-manager`, `ui-tool`; tuyệt đối KHÔNG đặt `immediately: true`).

### 5. Mở rộng bộ Tools & Skills cho Agent trong Chat
- Giữ nguyên 7 tool `listening_*` hiện có (100% tương thích ngược) và bổ sung 2 tool mới dùng chung dịch vụ với Dashboard:
  - `listening_manage_case`: tạo/cập nhật/liệt kê Hồ sơ sự vụ và đánh dấu checklist từ Chat.
  - `listening_generate_action`: cho phép Agent gọi trực tiếp Action Engine (Nhánh A/B/C) và lưu bản nháp vào Hồ sơ sự vụ để đồng bộ ngay lên Dashboard.

## Risks / Trade-offs

- **[Risk] Độ trễ BigQuery Query (~0.5–1.5s) hoặc giới hạn quota streaming buffer khi dữ liệu lớn** → **Mitigation:** Chỉ dùng BigQuery cho `mentions` và `digests` (append-only); mọi thao tác sửa nhanh (Hồ sơ sự vụ, sửa nhãn AI, watchlist, cảnh báo) đi qua Firestore REST v1 (độ trễ ~50–150ms); cache ngắn in-memory (15–30s, invalidate ngay khi POST `/fetch` hoặc `/override`) để Dashboard chuyển tab tức thì.
- **[Risk] Thay đổi cấu trúc JSON đầu ra của LLM trên các model khác nhau (Vertex Gemini vs Azure GPT)** → **Mitigation:** Dùng parser phòng thủ (bóc JSON từ code fence/đoạn `{...}` đầu-cuối + validate Zod + giá trị mặc định an toàn), luôn giữ thông báo lỗi rõ và nút "Mở trong Chat" làm phương án dự phòng.
- **[Risk] Quyền IAM BigQuery/Firestore chưa có trên một môi trường Cloud Run khác hoặc chạy offline trên Desktop** → **Mitigation:** `AccessTokenProvider` timeout ngắn (2.5s) + auto-probe dataset/collection ở lần đầu; mọi lỗi quyền/mạng lúc khởi động tự rơi về chế độ `local` (SQLite + `storageDomain`) kèm badge trạng thái minh bạch trên Dashboard (`Đang lưu cục bộ` vs `Cloud Run · BigQuery + Firestore`).
- **[Risk] Xung đột bundle hoặc duplicate React giữa `lib/client.js` và trình duyệt GenAI Platform** → **Mitigation:** Cấu hình `esbuild` external tuyệt đối toàn bộ `PLATFORM_MODULES`, kiểm tra tự động trong test rằng `lib/client.js` không chứa mã nguồn React nội tuyến và chạy thử trong sandbox `window.__ModuleLoader__.load` + `react-dom/server` `renderToStaticMarkup`.
- **[Risk] Chậm tải trang khi bảng `gaip_sl_mentions` chưa tồn tại ở lần chạy Cloud Run đầu tiên** → **Mitigation:** Tự động kiểm tra và gọi BigQuery `tables.insert` (idempotent, bỏ qua 409 Already Exists) 1 lần duy nhất khi mở repository (có mutex tránh race condition).

## Migration Plan

1. **Tương thích dữ liệu v0.1.0 → v0.2.0:**
   - Trên Desktop (SQLite): tự động chạy migration idempotent (`CREATE TABLE IF NOT EXISTS` cho bảng `cases`, `overrides`, `digests` và bổ sung cột mới nếu thiếu mà không xóa dữ liệu `mentions` cũ).
   - Trên Cloud Run: tạo mới các bảng `gaip_sl_mentions`, `gaip_sl_digests` trong dataset `marcom_social_listening` và các collection `gaip_sl_*` trong Firestore khi plugin khởi động lần đầu; không đụng bất kỳ bảng nào của `@sungroup/social-crisis-radar`.
2. **Đóng gói & phát hành lên Production:**
   - Chạy `pnpm run build` (tạo đồng thời `lib/index.js`, `lib/index.d.ts`, `lib/client.js`), `pnpm run typecheck`, `TZ=UTC pnpm test`, kiểm định nạp thật Cordis v4 + live RSS + brand audit.
   - Commit `lib/` vào repo `Tungms/gaip-social-listening`, nâng `version` lên `0.2.0`, đẩy lên GitHub + tạo release `v0.2.0`.
   - Trên trang production `https://marcom-harness-web-dkhbsfjuna-as.a.run.app/`: gỡ bản `0.1.0` rồi cài lại `https://github.com/Tungms/gaip-social-listening` (vì UI GenAI Platform cập nhật plugin bên thứ ba bằng cách gỡ và cài lại) và bật lại.
3. **Rollback:** Nếu phát sinh sự cố trên production, có thể cài lại theo tag `https://github.com/Tungms/gaip-social-listening#v0.1.0` hoặc tắt công tắc plugin ngay trên giao diện Plugin mà không ảnh hưởng các plugin khác.
