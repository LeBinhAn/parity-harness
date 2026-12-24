# Luồng Làm Việc (Workflow)

Tài liệu này giải thích cách **`parity-harness`** vận hành trong một đợt refactor hoặc dọn dẹp dead code. Nguyên tắc cốt lõi là **kiểm chứng đối xứng**: đo trạng thái chuẩn của ứng dụng trước khi sửa (`baseline`), thực hiện refactor theo từng lô nhỏ, rồi đo lại bản sau khi sửa (`candidate`) bằng **chính bộ tiêu chí đã khóa**.

---

## 1. Sơ đồ tổng quan vòng lặp Refactor

```mermaid
flowchart TD
    A["1. Khởi tạo cấu hình (parity-check init)"] --> B{"App có yêu cầu đăng nhập?"}
    B -- "Có" --> C["2. Lưu phiên đăng nhập (parity-check auth)"]
    B -- "Không" --> D["3. Chạy app nhánh gốc và khóa Baseline (parity-check baseline)"]
    C --> D
    D --> E["Sinh artifacts/baseline/ và baseline.lock.json (SHA-256)"]
    E --> F["4. Refactor / xóa dead code theo từng lô nhỏ"]
    F --> G["5. Build, chạy bản Candidate và đối chiếu (parity-check verify)"]
    G --> H{"Kiểm tra Guardrail (baseline.lock.json)"}
    H -- "Vi phạm (Exit 2)" --> I["Dừng ngay: GUARDRAIL_VIOLATION — hoàn tác sửa đổi manifest/baseline"]
    H -- "Hợp lệ" --> J["Chạy 4 Oracles: Console, Network, ARIA, Visual"]
    J --> K{"Kết quả đối chiếu?"}
    K -- "PASS (Exit 0)" --> L["Commit lô refactor sạch"]
    L --> M{"Còn lô cần dọn?"}
    M -- "Có" --> F
    M -- "Không" --> N["Hoàn tất đợt refactor"]
    K -- "FAIL (Exit 1)" --> O["Đọc failure_pack/journey-id/summary.json, ảnh diff và trace.zip"]
    O --> P["Sửa lỗi mã nguồn ứng dụng (KHÔNG sửa test/ngưỡng)"]
    P --> G
```

---

## 2. Cơ chế đối chiếu bên trong `parity-check verify`

Khi bạn (hoặc CI/AI) chạy `parity-check verify`, harness thực thi theo đúng thứ tự dưới đây để đảm bảo kết quả không bị gian lận và lỗi được khoanh vùng nhanh nhất:

```mermaid
sequenceDiagram
    actor User as Developer / CI
    participant CLI as parity-check CLI
    participant Guard as Guardrail Checker
    participant PW as Playwright Driver
    participant App as Ứng dụng (Candidate)
    participant Pack as Comparator & Failure Pack

    User->>CLI: parity-check verify
    CLI->>Guard: Kiểm tra hash manifest & baseline/
    alt Manifest hoặc Baseline bị sửa lén
        Guard-->>User: Exit 2 (GUARDRAIL_VIOLATION)
    else Toàn vẹn hợp lệ
        Guard-->>CLI: OK
        CLI->>PW: Khởi chạy Chromium (viewport/locale/timezone cố định)
        loop Từng Critical Journey
            PW->>App: Thực thi các bước (goto, click, fill, assert...)
            PW->>PW: Ghi nhận Console/Hydration & Network/JSON Shape
            PW->>PW: Tại mỗi checkpoint: chụp ARIA Snapshot + ảnh PNG có mask
        end
        PW-->>Pack: Trả về Candidate Summary + Traces + Screenshots
        Pack->>Pack: So sánh Candidate vs Baseline qua 4 Oracles
        alt Có sai lệch (Regression)
            Pack-->>User: Xuất failure_pack/<journey-id>/summary.json + Exit 1
        else Khớp hoàn toàn
            Pack-->>User: Ghi report.json (PASS) + Exit 0
        end
    end
```

---

## 3. Giải thích chi tiết từng giai đoạn

### Giai đoạn 1: Khởi tạo (`.parity/manifest.yaml`)
- Chạy `parity-check init` (hoặc copy từ thư mục `examples/` phù hợp với tech-stack như `nextjs`, `vite-spa`, `basic`).
- Khai báo các **Critical Journeys** — chỉ chọn các luồng nghiệp vụ quan trọng nhất (đăng nhập, trang chủ, tạo/lọc dữ liệu, thanh toán...), không cố viết thành bộ E2E khổng lồ.
- Khai báo các vùng dữ liệu động cần che (`maskSelectors` như `[data-parity-mask]`, `time`) để tránh báo lỗi giả.

### Giai đoạn 2: Xác thực một lần (`parity-check auth`) *(nếu cần)*
- Nếu ứng dụng yêu cầu đăng nhập, chạy `parity-check auth` với thông tin đăng nhập truyền qua biến môi trường (`PARITY_AUTH_EMAIL`, `PARITY_AUTH_PASSWORD`).
- Harness sẽ lưu cookie và `localStorage` vào `.parity/.auth/storageState.json` (đã được `.parity/.gitignore` loại trừ khỏi Git) để tái sử dụng cho cả `baseline` và `verify`.

### Giai đoạn 3: Khóa Baseline (`parity-check baseline`)
- **Luôn thực hiện trên nhánh gốc sạch** trước khi chỉnh sửa bất kỳ dòng code nào.
- Với Next.js hoặc Vite, nên chạy bản **production build** (`npm run build && npm run start` / `vite preview`) để tránh độ trễ biên dịch và nhiễu HMR.
- Kết thúc bước này, harness tạo file `baseline.lock.json` chứa mã băm **SHA-256** của toàn bộ hợp đồng kiểm chứng (journeys, selectors, masks, thresholds) và toàn bộ file baseline.

### Giai đoạn 4: Refactor theo lô nhỏ & Kiểm chứng (`parity-check verify`)
- Chỉ xóa/gộp từng cụm code liên quan (ví dụ: 1 module, 1 nhóm component hoặc 1 nhóm unused exports).
- Chạy `parity-check verify` để đối chiếu 4 lớp:
  1. **Console & Hydration:** Bắt `console.error`, `pageerror`, và cảnh báo React/Next.js hydration mismatch mới phát sinh.
  2. **Network & API Contract:** Bắt lỗi HTTP 4xx/5xx mới, endpoint bị mất, hoặc thay đổi cấu trúc **JSON shape** (kiểu dữ liệu/tên trường).
  3. **ARIA Structure:** So sánh cây trợ năng (Accessibility Tree) để phát hiện mất nút bấm, đổi nhãn, hỏng form mà không bị ảnh hưởng bởi việc đổi tên class CSS.
  4. **Visual Diff:** So sánh từng pixel (đã tắt animation và che vùng động) theo ngưỡng `maxDiffPixelRatio`.

### Giai đoạn 5: Khoanh vùng & Sửa lỗi khi FAIL
- Khi có journey bị lỗi, bạn không cần đọc toàn bộ log dài. Chỉ cần mở:
  - `.parity/artifacts/failure_pack/<journey-id>/summary.json`: Tóm tắt gọn nguyên nhân, bước bị lỗi và đoạn diff cụ thể.
  - `*-diff.png`: Ảnh tô đỏ vị trí sai lệch giao diện (nếu lỗi Visual).
  - `trace.zip`: Mở bằng `npx playwright show-trace <path/to/trace.zip>` để tua lại từng thao tác trình duyệt nếu cần điều tra sâu.
- **Quy tắc bất biến:** Khi gặp FAIL, chỉ sửa mã nguồn ứng dụng — **không** sửa selector, **không** nới ngưỡng và **không** ghi đè baseline trong cùng đợt refactor.
