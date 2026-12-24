# Parity Harness Examples

Thư mục này chứa các ví dụ cấu hình và cách chạy `parity-check` theo từng tech-stack. Bạn có thể copy thư mục `.parity/` tương ứng vào dự án của mình và chỉnh lại danh sách `journeys`.

| Thư mục | Tech-stack | Điểm nổi bật |
| :--- | :--- | :--- |
| [basic/](./basic/) | Mọi web app (HTML/SSR/Rails/Laravel/Django/Go) | Cấu hình tối giản nhất, không phụ thuộc framework, chạy trực tiếp qua Docker hoặc CLI. |
| [nextjs/](./nextjs/) | Next.js (App Router / Pages Router) | Bắt lỗi React Hydration mismatch, lọc nhiễu `/_next/*`, kèm `.parity/auth.setup.mjs` và `docker-compose.parity.yml`. |
| [vite-spa/](./vite-spa/) | Vite SPA (React / Vue / Svelte) | Chạy với `vite preview`, lọc nhiễu Vite/assets, ví dụ `waitForSelector` + `checkpoint` cho filter/client routing. |
| [demo-app/](./demo-app/) | App mẫu tự chạy bằng Node HTTP | Dùng bởi `npm run test:e2e` để kiểm chứng trực tiếp 4 kịch bản: *baseline*, *clean refactor*, *regression*, và *guardrail violation*. |
