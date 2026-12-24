# Tài Liệu Dự Án `parity-harness`

Thư mục `docs/` được viết dành cho **người đọc** (developer, QA, tech lead) muốn hiểu nhanh cách vận hành, tra cứu lệnh CLI và nắm rõ các thuật ngữ trong dự án.

## Mục lục

1. **[Luồng làm việc (Workflow)](./workflow.md)**
   - Sơ đồ Mermaid tổng quan vòng lặp refactor với `parity-check`.
   - Sơ đồ tuần tự bên trong lệnh `verify` (Guardrail → Playwright Driver → 4 Oracles → Failure Pack).
   - Hướng dẫn chi tiết từng bước từ khởi tạo tới xử lý khi có regression.
2. **[Tài liệu lệnh (CLI Reference)](./cli-reference.md)**
   - Danh sách toàn bộ lệnh `parity-check` (`init`, `auth`, `baseline`, `verify`) và các lệnh `npm`.
   - Bảng đầy đủ tham số (params), giá trị mặc định, biến môi trường và mã thoát (`0`, `1`, `2`).
3. **[Thuật ngữ (Glossary)](./glossary.md)**
   - Giải thích các khái niệm cốt lõi của `parity-harness` (Baseline, Candidate, Oracle, ARIA Snapshot, JSON Shape, Guardrail, Failure Pack, `storageState`...).
   - Các khái niệm bảo mật GitHub liên quan khi vận hành repo: **Personal Access Token (PAT)**, **Signed Commits** và **Repository Ruleset**.

## Tài liệu liên quan khác
- [README.md](../README.md): Cài đặt nhanh và chạy qua Docker.
- [examples/](../examples/README.md): Cấu hình mẫu theo từng tech-stack (`basic`, `nextjs`, `vite-spa`, `demo-app`).
