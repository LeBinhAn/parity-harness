# Tài Liệu Lệnh (CLI Reference)

Công cụ dòng lệnh chính của dự án là **`parity-check`** (được đóng gói sẵn làm `ENTRYPOINT` trong Docker image `parity-harness:latest` hoặc chạy local qua `node dist/cli.js`).

---

## 1. Danh sách các lệnh `parity-check`

| Lệnh | Mục đích chính | Khi nào dùng |
| :--- | :--- | :--- |
| `parity-check init` | Tạo nhanh thư mục `.parity/` cùng file `manifest.yaml` (hoặc `.json`), `.gitignore` và mẫu `auth.setup.mjs`. | Lần đầu tích hợp harness vào một repo mới. |
| `parity-check auth` | Đăng nhập một lần và lưu cookie/`localStorage` vào `storageState.json`. | Khi ứng dụng có các luồng phía sau màn hình đăng nhập. |
| `parity-check baseline` | Chạy toàn bộ journey trên nhánh gốc, lưu kết quả chuẩn và khóa SHA-256 vào `baseline.lock.json`. | Trước khi bắt đầu đợt refactor hoặc dọn dead code. |
| `parity-check verify` | Kiểm tra guardrail, chạy lại bộ journey trên bản `candidate`, đối chiếu với `baseline` và sinh `failure_pack` nếu lỗi. | Sau mỗi lô refactor nhỏ hoặc trong CI. |

---

## 2. Chi tiết từng lệnh & Tham số (Parameters)

### `parity-check init`
Khởi tạo cấu trúc adapter mỏng `.parity/` trong repo đích.

```bash
parity-check init [options]
```

| Tham số | Viết tắt | Kiểu | Mặc định | Ý nghĩa |
| :--- | :---: | :--- | :--- | :--- |
| `--dir <path>` | `-d` | `string` | `.` | Đường dẫn tới thư mục gốc của repo đích. |
| `--format <format>` | `-f` | `yaml \| json` | `yaml` | Định dạng file manifest muốn tạo (`manifest.yaml` hoặc `manifest.json`). |
| `--project <name>` | `-p` | `string` | Tên thư mục đích | Tên dự án ghi vào trường `project` trong manifest. |
| `--base-url <url>` | `-u` | `string` | `http://localhost:3000` | URL mặc định của ứng dụng khi chạy local. |
| `--with-auth` | — | `boolean` | `false` | Tạo kèm file mẫu `.parity/auth.setup.mjs` cho luồng đăng nhập tùy biến. |
| `--force` | — | `boolean` | `false` | Cho phép ghi đè nếu các file trong `.parity/` đã tồn tại. |

---

### `parity-check auth`
Chạy bước đăng nhập (theo `auth.steps` trong manifest hoặc script `auth.setup.mjs`) rồi lưu phiên trình duyệt vào `storageState.json`.

```bash
parity-check auth [options]
```

| Tham số | Viết tắt | Kiểu | Mặc định | Ý nghĩa |
| :--- | :---: | :--- | :--- | :--- |
| `--manifest <path>` | `-m` | `string` | Tự tìm `.parity/manifest.*` | Đường dẫn tường minh tới file manifest. |
| `--base-url <url>` | `-u` | `string` | Từ manifest hoặc `PARITY_BASE_URL` | Ghi đè URL ứng dụng (rất hữu ích khi chạy Docker với `http://host.docker.internal:3000`). |
| `--script <path>` | `-s` | `string` | Từ `auth.script` trong manifest | Đường dẫn tới script đăng nhập tùy biến (ví dụ `.parity/auth.setup.mjs`). |
| `--output <path>` | `-o` | `string` | `.parity/.auth/storageState.json` | Đường dẫn xuất file `storageState.json`. |
| `--no-server` | — | `boolean` | `false` | Không tự khởi động lệnh `server.command` trong manifest; giả định app đã chạy sẵn. |

---

### `parity-check baseline`
Ghi nhận hành vi chuẩn của ứng dụng trên nhánh gốc và khóa tính toàn vẹn bằng `baseline.lock.json`.

```bash
parity-check baseline [options]
```

| Tham số | Viết tắt | Kiểu | Mặc định | Ý nghĩa |
| :--- | :---: | :--- | :--- | :--- |
| `--manifest <path>` | `-m` | `string` | Tự tìm `.parity/manifest.*` | Đường dẫn tới file manifest. |
| `--base-url <url>` | `-u` | `string` | Từ manifest hoặc `PARITY_BASE_URL` | Ghi đè URL ứng dụng khi chạy baseline. |
| `--artifacts-dir <dir>` | `-a` | `string` | `.parity/artifacts` | Ghi đè thư mục lưu artifacts đầu ra. |
| `--no-server` | — | `boolean` | `false` | Không tự khởi động `server.command`; dùng server đang chạy sẵn bên ngoài. |
| `--with-auth` | — | `boolean` | `false` | Tự động chạy bước `auth` trước khi ghi nhận baseline. |
| `--force` | — | `boolean` | `false` | Cho phép ghi đè baseline đã khóa trước đó. **Chỉ dùng** khi cố ý lập baseline mới trên nhánh gốc sạch; nếu không truyền cờ này khi đã có `baseline.lock.json`, lệnh sẽ dừng với exit code `2`. |

---

### `parity-check verify`
Kiểm tra guardrail, chạy lại bộ journey trên bản `candidate` và đối chiếu với `baseline`.

```bash
parity-check verify [options]
```

| Tham số | Viết tắt | Kiểu | Mặc định | Ý nghĩa |
| :--- | :---: | :--- | :--- | :--- |
| `--manifest <path>` | `-m` | `string` | Tự tìm `.parity/manifest.*` | Đường dẫn tới file manifest. |
| `--base-url <url>` | `-u` | `string` | Từ manifest hoặc `PARITY_BASE_URL` | Ghi đè URL ứng dụng (không làm vi phạm guardrail). |
| `--artifacts-dir <dir>` | `-a` | `string` | `.parity/artifacts` | Ghi đè thư mục đọc baseline và ghi report/failure pack. |
| `--journey <ids...>` | `-j` | `string[]` | Chạy toàn bộ journeys | Chỉ chạy kiểm chứng cho một hoặc nhiều journey ID cụ thể khi đang debug (ví dụ `-j dashboard-overview settings-profile`). |
| `--no-server` | — | `boolean` | `false` | Không tự khởi động `server.command`; dùng server đang chạy sẵn bên ngoài. |
| `--with-auth` | — | `boolean` | `false` | Tự động chạy bước `auth` trước khi chạy verify. |

---

## 3. Biến môi trường hỗ trợ (Environment Variables)

| Biến môi trường | Ý nghĩa |
| :--- | :--- |
| `PARITY_BASE_URL` | Ghi đè `baseUrl` trong manifest nếu không truyền cờ `--base-url`. |
| `PARITY_ARTIFACTS_DIR` | Ghi đè `artifactsDir` trong manifest nếu không truyền cờ `--artifacts-dir`. |
| `PARITY_AUTH_EMAIL`, `PARITY_AUTH_PASSWORD` *(hoặc tên bất kỳ)* | Biến thông tin đăng nhập được nội suy qua cú pháp `${TEN_BIEN}` trong `auth.steps` hoặc đọc từ `env` trong `auth.setup.mjs`. |

---

## 4. Mã thoát (Exit Codes)

| Mã thoát | Trạng thái | Ý nghĩa |
| :---: | :--- | :--- |
| `0` | **PASS** | Bản `candidate` khớp với `baseline` trong ngưỡng cho phép. |
| `1` | **FAIL** | Phát hiện sai lệch (regression) hoặc lỗi thực thi bước. Xem chi tiết tại `.parity/artifacts/failure_pack/<journey-id>/summary.json`. |
| `2` | **GUARDRAIL_VIOLATION** | Manifest (journeys/selectors/masks/thresholds) hoặc file baseline đã bị chỉnh sửa sau khi khóa, hoặc cố chạy `baseline` đè lên lock hiện có mà không truyền `--force`. |

---

## 5. Các lệnh npm dành cho phát triển `parity-harness`

Các lệnh dưới đây dùng bên trong chính repo `parity-harness`:

| Lệnh | Ý nghĩa |
| :--- | :--- |
| `npm run build` | Biên dịch mã nguồn TypeScript từ `src/` sang `dist/`. |
| `npm run dev` | Chạy TypeScript compiler ở chế độ watch (`tsc --watch`). |
| `npm start -- <args>` | Chạy trực tiếp CLI đã build (`node dist/cli.js <args>`). |
| `npm run test:e2e` | Build và chạy bộ kiểm thử nội bộ (`test/e2e-harness.mjs`) trên `examples/demo-app` để xác minh đủ 4 kịch bản: *baseline*, *clean refactor*, *regression*, và *guardrail violation*. |
