# parity-harness (`parity-check`)

A standalone, **framework-agnostic Playwright parity harness** designed for zero-regression refactoring and dead-code cleanup. Works with Next.js, React, Vue, Svelte, or any web UI over HTTP.

## Core Design

- **Thin Repo Adapter:** Target repos only need a declarative `.parity/manifest.yaml` (or `.json`) describing critical journeys, dynamic masks, and thresholds.
- **Four Low-Flake Oracles:**
  1. **Console & Hydration Oracle:** Catches `console.error`, uncaught `pageerror`, and React/Next.js hydration mismatch warnings.
  2. **Network & API Contract Oracle:** Compares endpoint inventory, HTTP status codes, and recursive **JSON response shapes** (immune to dynamic timestamps/IDs), while auto-ignoring framework noise (`/_next/static/`, HMR, static assets).
  3. **ARIA Structural Oracle:** Diffs Playwright's Accessibility Tree (`ariaSnapshot`) — resilient to CSS/Tailwind class hash changes while catching missing buttons, labels, inputs, and broken states.
  4. **Masked Visual Diff Oracle:** Full-page or viewport screenshots with `animations: 'disabled'`, selector masks (`[data-parity-mask]`), and `pixelmatch` ratio thresholds.
- **Enforced Guardrails (`baseline.lock.json`):** Locks SHA-256 hashes of the manifest contract (journeys, selectors, masks, thresholds) and all baseline artifacts. Any attempt to tamper with assertions or loosen thresholds triggers `GUARDRAIL_VIOLATION` (exit code `2`).
- **AI-Friendly `failure_pack`:** On failure, outputs `.parity/artifacts/failure_pack/<journey-id>/summary.json` (< 3 KB) plus `*-diff.png` and `trace.zip` so an AI agent only reads the exact failing journey without context bloat.

---

## Containerized Usage (Recommended)

Running `parity-check` via Docker guarantees identical Linux font rendering and Chromium versions across local machines (macOS/Windows/Linux) and CI.

### 1. Build the image once
```bash
docker build -t parity-harness:latest .
```

### 2. Initialize a manifest in any target repo (e.g. a Next.js app)
```bash
cd /path/to/your-app
docker run --rm -v "$PWD:/workspace" parity-harness:latest init
```

### 3. Lock baseline on the clean base branch
Start your app on the host (e.g., `npm run build && npm run start` on port `3000`), then run:
```bash
docker run --rm --ipc=host \
  --add-host=host.docker.internal:host-gateway \
  -v "$PWD:/workspace" \
  parity-harness:latest baseline \
  --no-server \
  --base-url http://host.docker.internal:3000
```

### 4. Verify after each small refactor batch
```bash
docker run --rm --ipc=host \
  --add-host=host.docker.internal:host-gateway \
  -v "$PWD:/workspace" \
  parity-harness:latest verify \
  --no-server \
  --base-url http://host.docker.internal:3000
```

> **Note:** `baseUrl`, `artifactsDir`, and `auth` are excluded from the guardrail hash so you can seamlessly switch between `http://localhost:3000` (local) and `http://host.docker.internal:3000` (Docker) or refresh auth sessions without triggering a guardrail violation.

---

## Authentication (`auth.setup`)

For apps behind login (NextAuth/Auth.js, cookie sessions, JWT in `localStorage`), scaffold with `--with-auth`:

```bash
docker run --rm -v "$PWD:/workspace" parity-harness:latest init --with-auth
```

This creates `.parity/manifest.yaml`, `.parity/auth.setup.mjs`, and `.parity/.gitignore` (which automatically ignores `.parity/.auth/` and `artifacts/` so session cookies are never committed).

You can authenticate in **two ways**:

1. **Declarative YAML (`auth.steps`):** Use `${ENV_VAR}` placeholders in `.parity/manifest.yaml` (never hardcode secrets).
2. **Custom hook (`auth.script: ".parity/auth.setup.mjs"`):** Write a small async function receiving `{ page, context, baseUrl, env }` (ideal for API login endpoints, CSRF/NextAuth, or custom cookie injection).

Run auth once to generate `.parity/.auth/storageState.json` (or pass `--with-auth` to `baseline`/`verify`):

```bash
docker run --rm --ipc=host \
  --add-host=host.docker.internal:host-gateway \
  -e PARITY_AUTH_EMAIL="test@example.com" \
  -e PARITY_AUTH_PASSWORD="secret" \
  -v "$PWD:/workspace" \
  parity-harness:latest auth \
  --no-server \
  --base-url http://host.docker.internal:3000
```

---

## Local CLI Usage (Without Docker)

```bash
npm install
npx playwright install chromium
npm run build

# Run against a repo
node dist/cli.js init --dir /path/to/your-app
node dist/cli.js baseline --manifest /path/to/your-app/.parity/manifest.yaml
node dist/cli.js verify --manifest /path/to/your-app/.parity/manifest.yaml
```

---

## Exit Codes

| Exit Code | Meaning |
| :---: | :--- |
| `0` | **PASS** — Candidate matches baseline within locked thresholds. |
| `1` | **FAIL** — Regression detected. Inspect `.parity/artifacts/failure_pack/<journey-id>/summary.json`. |
| `2` | **GUARDRAIL_VIOLATION** — Manifest, thresholds, or baseline files were modified after lock (or attempted overwrite without `--force`). |

---

## Documentation & Examples

- **[docs/](docs/README.md):** Tài liệu chi tiết dành cho người đọc — [Luồng làm việc (Mermaid)](docs/workflow.md), [Tài liệu lệnh CLI](docs/cli-reference.md), và [Thuật ngữ](docs/glossary.md).
- **[examples/](examples/README.md):** Cấu hình mẫu theo từng tech-stack (`basic`, `nextjs`, `vite-spa`, `demo-app`).

