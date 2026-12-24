# Basic Example (Any Web App / Static / Server-Rendered)

Ví dụ tối giản để gắn `parity-check` vào **bất kỳ web app nào** (HTML/CSS/JS thuần, Laravel, Rails, Django, Go, v.v.) chạy trên một HTTP URL bất kỳ.

## Cấu trúc cần copy vào repo của bạn

```text
your-app/
└── .parity/
    ├── .gitignore
    └── manifest.yaml
```

## Cách chạy bằng Docker (Khuyên dùng)

### 1. Chạy ứng dụng của bạn trên host (ví dụ cổng `8080`)
```bash
# Ví dụ với server bất kỳ đang chạy ở http://localhost:8080
```

### 2. Khóa `baseline` trên nhánh gốc (trước khi refactor)
```bash
docker run --rm --ipc=host \
  --add-host=host.docker.internal:host-gateway \
  -v "$PWD:/workspace" \
  parity-harness:latest baseline \
  --no-server \
  --base-url http://host.docker.internal:8080
```

### 3. Refactor / xóa dead code theo từng lô nhỏ, sau đó chạy `verify`
```bash
docker run --rm --ipc=host \
  --add-host=host.docker.internal:host-gateway \
  -v "$PWD:/workspace" \
  parity-harness:latest verify \
  --no-server \
  --base-url http://host.docker.internal:8080
```

### 4. Đọc kết quả khi có lỗi
- Nếu `verify` trả về exit code `1`, đọc file gọn nhẹ dành cho AI/dev:
  - `.parity/artifacts/failure_pack/<journey-id>/summary.json`
  - `.parity/artifacts/failure_pack/<journey-id>/*-diff.png` (nếu lệch giao diện)
  - `.parity/artifacts/failure_pack/<journey-id>/trace.zip` (mở bằng `npx playwright show-trace`)

## Cách chạy trực tiếp bằng CLI (Không qua Docker)

```bash
parity-check baseline --no-server --base-url http://localhost:8080
parity-check verify --no-server --base-url http://localhost:8080
```
