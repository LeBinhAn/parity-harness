# Thuật Ngữ (Glossary)

Bảng giải thích các khái niệm cốt lõi thường gặp khi cấu hình, vận hành `parity-harness` và quản lý kho mã nguồn trên GitHub.

---

## 1. Thuật ngữ của `parity-harness`

### Parity Harness
Bộ công cụ kiểm chứng đối xứng dùng để xác nhận rằng sau khi refactor hoặc xóa dead code, ứng dụng vẫn giữ nguyên hành vi nghiệp vụ, hợp đồng API và giao diện so với bản trước khi sửa (*zero functional regression*).

### Baseline & Candidate
- **Baseline:** Bản chụp hành vi chuẩn của ứng dụng trên nhánh gốc sạch **trước khi** chỉnh sửa mã nguồn.
- **Candidate:** Bản ứng dụng **sau khi** bạn (hoặc AI) thực hiện một lô refactor, dùng để đối chiếu ngược lại với `baseline`.

### Manifest (`.parity/manifest.yaml` / `.json`)
File cấu hình khai báo (declarative) nằm trong từng repo đích. File này định nghĩa URL ứng dụng, cấu hình trình duyệt cố định, danh sách *Critical Journeys*, vùng dữ liệu cần che (`maskSelectors`) và các ngưỡng dung sai (`thresholds`).

### Critical Journey & Checkpoint
- **Critical Journey:** Một luồng nghiệp vụ trọng yếu của người dùng (ví dụ: mở trang chủ → lọc sản phẩm → thêm vào giỏ hàng), được khai báo bằng chuỗi bước tuần tự (`goto`, `click`, `fill`, `assertVisible`...).
- **Checkpoint:** Điểm dừng có chủ đích trong một journey nơi harness chụp **ARIA Snapshot** và **ảnh chụp màn hình (PNG)** để so sánh đối xứng. Nếu journey không khai báo `checkpoint`, harness sẽ tự chụp 1 checkpoint tên `final` ở cuối luồng.

### Oracle (Lớp kiểm chứng)
Thành phần chuyên trách quan sát và phát hiện sai lệch theo một khía cạnh cụ thể. `parity-harness` có 4 Oracles:
1. **Console & Hydration Oracle:** Bắt lỗi `console.error`, ngoại lệ chưa bắt (`pageerror`) và cảnh báo lệch SSR/Client của React/Next.js (*hydration mismatch*).
2. **Network & API Contract Oracle:** Theo dõi danh sách endpoint, HTTP status code và **JSON Shape** (cấu trúc tên trường + kiểu dữ liệu) thay vì so sánh cứng từng giá trị động.
3. **ARIA Structural Oracle:** So sánh **ARIA Snapshot** (cây trợ năng / Accessibility Tree của trình duyệt) — rất bền vững khi đổi tên class CSS/Tailwind nhưng bắt nhạy việc mất nút bấm, đổi nhãn hoặc hỏng form.
4. **Visual Diff Oracle:** So sánh ảnh chụp màn hình theo từng pixel bằng `pixelmatch` (đã tắt CSS animation và che vùng động) dựa trên ngưỡng `maxDiffPixelRatio`.

### Masking (`maskSelectors` / `[data-parity-mask]`)
Kỹ thuật che phủ các vùng hiển thị dữ liệu thay đổi theo thời gian thực (đồng hồ, ngày giờ tương đối "5 phút trước", mã phiên ngẫu nhiên, biểu đồ live) trước khi chụp ảnh để tránh báo lỗi giả (*false positive*).

### Guardrail & `baseline.lock.json`
Cơ chế bảo vệ tính trung thực của bài kiểm chứng. Khi chạy `parity-check baseline`, harness tính mã băm **SHA-256** của hợp đồng manifest (journeys, selectors, masks, thresholds) và toàn bộ file baseline lưu vào `baseline.lock.json`. Nếu ai đó sửa test, nới ngưỡng hoặc sửa ảnh baseline để cố làm test xanh, `parity-check verify` sẽ dừng ngay với mã lỗi **`GUARDRAIL_VIOLATION`** (exit code `2`).

### Failure Pack (`failure_pack/<journey-id>/`)
Gói báo cáo gọn nhẹ chỉ được sinh ra cho **những journey bị FAIL**, gồm:
- `summary.json`: Tóm tắt ngắn gọn loại lỗi, bước bị lỗi và đoạn diff cụ thể (rất dễ đọc cho cả người và AI).
- `*-diff.png`, `*-baseline.png`, `*-candidate.png`: Ảnh so sánh trực quan khi lỗi giao diện.
- `trace.zip`: Bản ghi chi tiết của Playwright để mở bằng `npx playwright show-trace` khi cần điều tra sâu.

### `storageState` & `auth.setup`
- **`storageState.json`:** Định dạng chuẩn của Playwright lưu toàn bộ cookie và `localStorage` sau khi đăng nhập.
- **`auth.setup`:** Bước chạy 1 lần qua lệnh `parity-check auth` (bằng `auth.steps` khai báo hoặc script `.parity/auth.setup.mjs`) để tạo `storageState.json`, giúp các journey không phải lặp lại thao tác đăng nhập.

---

## 2. Thuật ngữ GitHub & Bảo mật khi vận hành Repo

### Personal Access Token (PAT)
Chuỗi mã xác thực dùng thay cho mật khẩu khi thực hiện các thao tác Git qua HTTPS (`git push`, `git pull`) hoặc gọi GitHub API từ script/CI.

- **Điểm hay bị nhầm lẫn:** PAT **chỉ dùng để xác thực quyền truy cập**, **KHÔNG dùng để ký commit** (`Require signed commits`). Một commit tạo ở máy local rồi push bằng PAT vẫn ở trạng thái *Unverified* nếu máy không cấu hình GPG hoặc SSH signing.
- **Fine-grained PAT vs Classic PAT:** Khi buộc phải dùng PAT cho CI/script bên ngoài, luôn ưu tiên **Fine-grained PAT** để giới hạn đúng từng repo cụ thể, cấp quyền tối thiểu (*Contents*, *Pull requests*) và đặt thời hạn hết hạn ngắn (30–90 ngày).
- **Thay thế an toàn hơn:** Trên máy cá nhân nên dùng **SSH Key** (vừa push được, vừa dùng ký commit `Verified` được) hoặc `gh auth login`; trên các công cụ như Antigravity nên kết nối qua **GitHub App** (tự cấp token ngắn hạn theo phạm vi dự án) thay vì tạo PAT thủ công.

### Signed Commits (`Require signed commits`)
Cơ chế dùng chữ ký mật mã (GPG hoặc SSH Signing Key) để chứng minh commit thực sự đến từ chủ sở hữu tài khoản GitHub (hiển thị nhãn **Verified**), giúp chống giả mạo tên/email tác giả commit. Khi bật rule này trên nhánh `main` và làm việc với AI agent qua Pull Request, nên chọn **Squash and merge** (hoặc *Create a merge commit*) trên giao diện GitHub để GitHub tự động ký commit kết quả trên `main`.

### Repository Ruleset
Bộ quy tắc bảo vệ nhánh trên GitHub (thế hệ mới thay cho Branch Protection cổ điển), dùng để chặn xóa nhánh `main`, chặn force-push, yêu cầu đi qua Pull Request, hoặc yêu cầu Signed Commits. Lưu ý không bật nhầm rule **Restrict updates** nếu không cấu hình Bypass list phù hợp, vì rule này chặn luôn cả thao tác merge PR vào nhánh đích.
