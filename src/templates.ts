export function buildStarterManifestYaml(
  project: string,
  baseUrl: string
): string {
  return `version: "1"
project: "${project}"
baseUrl: "${baseUrl}"
artifactsDir: ".parity/artifacts"

# Optional: let parity-check start and stop your dev/prod server automatically.
# When running inside Docker against a server on your host machine, omit this
# and pass --base-url http://host.docker.internal:3000 (or PARITY_BASE_URL).
# server:
#   command: "npm run start"
#   healthcheckUrl: "${baseUrl}"
#   timeoutMs: 30000

# Optional: authenticate once and persist cookies/localStorage to storageState.
# Credentials should ALWAYS come from environment variables (never hardcoded).
# auth:
#   storageState: ".parity/.auth/storageState.json"
#   autoRun: false
#   # Option A: declarative login steps
#   steps:
#     - action: "goto"
#       url: "/login"
#     - action: "fill"
#       selector: "input[name='email']"
#       value: "\${PARITY_AUTH_EMAIL}"
#     - action: "fill"
#       selector: "input[name='password']"
#       value: "\${PARITY_AUTH_PASSWORD}"
#     - action: "click"
#       selector: "button[type='submit']"
#     - action: "waitForSelector"
#       selector: "[data-testid='user-menu']"
#   # Option B: custom Node script (e.g. NextAuth / API cookie / token seeding)
#   # script: ".parity/auth.setup.mjs"

browser:
  viewport:
    width: 1280
    height: 800
  locale: "en-US"
  timezoneId: "UTC"
  colorScheme: "light"
  headless: true
  # storageState: ".parity/auth.storageState.json"

thresholds:
  visual:
    enabled: true
    maxDiffPixelRatio: 0.005
    pixelmatchThreshold: 0.1
    fullPage: true
    maskSelectors:
      - "[data-parity-mask]"
  aria:
    enabled: true
    rootSelector: "body"
    ignorePatterns: []
  console:
    enabled: true
    failOnError: true
    failOnPageError: true
    failOnHydrationWarning: true
    ignorePatterns: []
  network:
    enabled: true
    failOnNew4xx5xx: true
    checkJsonShape: true
    trackedUrlPatterns: []
    ignoreUrlPatterns:
      - "/_next/static/"
      - "/_next/webpack-hmr"
      - "/__vite_ping"
      - "/@vite/"
      - "/sockjs-node"
      - "favicon\\\\.ico"
      - "\\\\.(png|jpe?g|gif|svg|webp|woff2?|ttf|eot|css|map)(\\\\?.*)?$"

journeys:
  - id: "home-smoke"
    name: "Home page initial load"
    description: "Verifies landing page renders cleanly without console, API, ARIA, or visual drift"
    steps:
      - action: "goto"
        url: "/"
        waitUntil: "networkidle"
      - action: "checkpoint"
        name: "landing"
`;
}

export function buildStarterManifestJson(
  project: string,
  baseUrl: string
): string {
  const obj = {
    version: "1",
    project,
    baseUrl,
    artifactsDir: ".parity/artifacts",
    browser: {
      viewport: { width: 1280, height: 800 },
      locale: "en-US",
      timezoneId: "UTC",
      colorScheme: "light",
      headless: true,
    },
    thresholds: {
      visual: {
        enabled: true,
        maxDiffPixelRatio: 0.005,
        pixelmatchThreshold: 0.1,
        fullPage: true,
        maskSelectors: ["[data-parity-mask]"],
      },
      aria: {
        enabled: true,
        rootSelector: "body",
        ignorePatterns: [],
      },
      console: {
        enabled: true,
        failOnError: true,
        failOnPageError: true,
        failOnHydrationWarning: true,
        ignorePatterns: [],
      },
      network: {
        enabled: true,
        failOnNew4xx5xx: true,
        checkJsonShape: true,
        trackedUrlPatterns: [],
        ignoreUrlPatterns: [
          "/_next/static/",
          "/_next/webpack-hmr",
          "/__vite_ping",
          "/@vite/",
          "/sockjs-node",
          "favicon\\.ico",
          "\\.(png|jpe?g|gif|svg|webp|woff2?|ttf|eot|css|map)(\\?.*)?$",
        ],
      },
    },
    journeys: [
      {
        id: "home-smoke",
        name: "Home page initial load",
        description:
          "Verifies landing page renders cleanly without console, API, ARIA, or visual drift",
        steps: [
          { action: "goto", url: "/", waitUntil: "networkidle" },
          { action: "checkpoint", name: "landing" },
        ],
      },
    ],
  };
  return JSON.stringify(obj, null, 2) + "\n";
}

export function buildParityGitignore(): string {
  return `# Ignore local parity run artifacts and ephemeral auth session files
artifacts/
.auth/
*.storageState.json
`;
}

export function buildAuthSetupScriptTemplate(): string {
  return `/**
 * Custom Playwright auth setup hook for parity-check.
 * Invoked via \`parity-check auth\` when \`auth.script\` is set in .parity/manifest.yaml.
 *
 * parity-check automatically persists \`context.storageState()\` after this function resolves.
 * Pass credentials via environment variables (never hardcode secrets here).
 *
 * @param {{
 *   page: import("playwright").Page,
 *   context: import("playwright").BrowserContext,
 *   baseUrl: string,
 *   storageStatePath: string,
 *   env: NodeJS.ProcessEnv
 * }} ctx
 */
export default async function setupAuth({ page, baseUrl, env }) {
  const email = env.PARITY_AUTH_EMAIL;
  const password = env.PARITY_AUTH_PASSWORD;

  if (!email || !password) {
    throw new Error(
      "Set PARITY_AUTH_EMAIL and PARITY_AUTH_PASSWORD before running parity-check auth."
    );
  }

  await page.goto(new URL("/login", baseUrl).toString(), {
    waitUntil: "networkidle",
  });
  await page.locator("input[name='email']").fill(email);
  await page.locator("input[name='password']").fill(password);
  await page.locator("button[type='submit']").click();

  // Wait for post-login navigation or authenticated landmark
  await page.waitForLoadState("networkidle");
}
`;
}

