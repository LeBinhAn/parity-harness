# Next.js Example (App Router / Pages Router + Auth + Docker)

Ví dụ tích hợp `parity-check` vào dự án **Next.js** với đầy đủ cấu hình đặc thù:
- Bắt lỗi **React/Next.js Hydration mismatch** (`failOnHydrationWarning: true`).
- Tự động bỏ qua nhiễu build của Next.js (`/_next/static/`, `/_next/image`, `/_next/webpack-hmr`).
- Kiểm tra JSON shape cho các route `/api/*`.
- Đăng nhập một lần qua `.parity/auth.setup.mjs` và tái sử dụng `storageState.json`.

> **Mẹo quan trọng với Next.js:** Nên chạy bản **production build** (`npm run build && npm run start`) khi khóa `baseline` và chạy `verify` thay vì `next dev`. Bản production loại bỏ độ trễ compile theo route (on-demand compilation) và tránh lệch visual/network do HMR.

---

## Cấu trúc copy vào repo Next.js của bạn

```text
your-nextjs-app/
├── docker-compose.parity.yml
└── .parity/
    ├── .gitignore
    ├── manifest.yaml
    └── auth.setup.mjs
```

---

## Quy trình chạy (Khuyên dùng với Docker Compose)

### Bước 1: Build và chạy Next.js trên nhánh gốc (`main` / base commit)
```bash
npm run build
npm run start -- -p 3000
```

### Bước 2: Đăng nhập 1 lần để lưu phiên (nếu app cần auth)
```bash
PARITY_AUTH_EMAIL="qa@example.com" \
PARITY_AUTH_PASSWORD="your-password" \
docker compose -f docker-compose.parity.yml run --rm parity \
  auth --no-server
```

### Bước 3: Khóa `baseline` trước khi dọn dead code / refactor
```bash
docker compose -f docker-compose.parity.yml run --rm parity \
  baseline --no-server
```
Lệnh này sẽ tạo `.parity/artifacts/baseline/` và khóa SHA-256 tại `.parity/artifacts/baseline.lock.json`.

### Bước 4: Refactor / xóa dead code theo từng lô nhỏ → Build lại → Chạy `verify`
```bash
# Sau khi sửa code xong:
npm run build
npm run start -- -p 3000

# Chạy đối chiếu parity:
docker compose -f docker-compose.parity.yml run --rm parity \
  verify --no-server
```

### Bước 5: Xử lý khi `verify` báo FAIL
- Chỉ đọc `.parity/artifacts/failure_pack/<journey-id>/summary.json` để xem đích danh lỗi (`CONSOLE_ERROR`, `API_CONTRACT_DRIFT`, `ARIA_DRIFT`, `VISUAL_DRIFT`).
- **Tuyệt đối không sửa** `.parity/manifest.yaml` hay nới `maxDiffPixelRatio` để làm test xanh — harness sẽ chặn ngay bằng `GUARDRAIL_VIOLATION` (exit code `2`).

---

## Chạy nhanh 1 journey cụ thể khi đang debug
```bash
docker compose -f docker-compose.parity.yml run --rm parity \
  verify --no-server --journey dashboard-overview
```
