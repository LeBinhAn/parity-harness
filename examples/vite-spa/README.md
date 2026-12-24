# Vite SPA Example (React / Vue / Svelte)

Ví dụ tích hợp `parity-check` cho các ứng dụng Single-Page App dùng **Vite** (React, Vue, Svelte, Solid).

## Lưu ý cho SPA
- Chạy trên bản production preview (`npm run build && npm run preview -- --port 4173`) thay vì `vite dev` để loại bỏ HMR và đảm bảo tốc độ tải nhất quán.
- Nếu trang dùng client-side routing & fetch dữ liệu bất đồng bộ, luôn đặt một bước `waitForSelector` trước `checkpoint` để đảm bảo dữ liệu đã render xong.

## Cách chạy bằng Docker

### 1. Build và chạy preview server trên nhánh gốc
```bash
npm run build
npm run preview -- --host 0.0.0.0 --port 4173
```

### 2. Khóa `baseline`
```bash
docker run --rm --ipc=host \
  --add-host=host.docker.internal:host-gateway \
  -v "$PWD:/workspace" \
  parity-harness:latest baseline \
  --no-server \
  --base-url http://host.docker.internal:4173
```

### 3. Refactor / xóa dead code → Build & chạy preview lại → Chạy `verify`
```bash
docker run --rm --ipc=host \
  --add-host=host.docker.internal:host-gateway \
  -v "$PWD:/workspace" \
  parity-harness:latest verify \
  --no-server \
  --base-url http://host.docker.internal:4173
```
