import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type BrowserContext, type Page } from "playwright";
import { startManagedServer } from "./runner.js";
import type { ParityManifest, StepAction } from "./types.js";

const ENV_VAR_PATTERN = /\$\{([A-Z0-9_]+)\}/g;

/**
 * Replaces `${ENV_VAR}` placeholders with values from `env`.
 * Throws a clear error if any referenced variable is missing so credentials
 * are never hardcoded in manifest files or silently left blank.
 */
export function interpolateEnv(
  input: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const missing: string[] = [];
  const replaced = input.replace(ENV_VAR_PATTERN, (_match, varName: string) => {
    const val = env[varName];
    if (val === undefined || val === "") {
      missing.push(varName);
      return "";
    }
    return val;
  });

  if (missing.length > 0) {
    throw new Error(
      `Missing required auth environment variable(s): ${missing.join(", ")}. ` +
        `Export them locally or pass via Docker "-e ${missing[0]}=...".`
    );
  }
  return replaced;
}

export function interpolateAuthStep(
  step: StepAction,
  env: NodeJS.ProcessEnv = process.env
): StepAction {
  switch (step.action) {
    case "goto":
      return { ...step, url: interpolateEnv(step.url, env) };
    case "fill":
      return { ...step, value: interpolateEnv(step.value, env) };
    case "select":
      return { ...step, value: interpolateEnv(step.value, env) };
    case "assertText":
      return { ...step, contains: interpolateEnv(step.contains, env) };
    case "assertUrl":
      return { ...step, contains: interpolateEnv(step.contains, env) };
    default:
      return step;
  }
}

function resolveUrl(baseUrl: string, target: string): string {
  if (/^https?:\/\//i.test(target)) return target;
  return new URL(target, baseUrl).toString();
}

async function executeAuthStep(
  page: Page,
  step: StepAction,
  baseUrl: string
): Promise<void> {
  switch (step.action) {
    case "goto":
      await page.goto(resolveUrl(baseUrl, step.url), {
        waitUntil: step.waitUntil ?? "networkidle",
      });
      return;
    case "click":
      await page
        .locator(step.selector)
        .first()
        .click({ timeout: step.timeoutMs ?? 10000 });
      return;
    case "fill":
      await page.locator(step.selector).first().fill(step.value);
      return;
    case "select":
      await page.locator(step.selector).first().selectOption(step.value);
      return;
    case "press":
      if (step.selector) {
        await page.locator(step.selector).first().press(step.key);
      } else {
        await page.keyboard.press(step.key);
      }
      return;
    case "waitForSelector":
      await page.locator(step.selector).first().waitFor({
        state: step.state ?? "visible",
        timeout: step.timeoutMs ?? 10000,
      });
      return;
    case "waitForTimeout":
      await page.waitForTimeout(step.ms);
      return;
    case "waitForNetworkIdle":
      await page.waitForLoadState("networkidle", {
        timeout: step.timeoutMs ?? 10000,
      });
      return;
    case "assertVisible":
      await page.locator(step.selector).first().waitFor({
        state: "visible",
        timeout: step.timeoutMs ?? 10000,
      });
      return;
    case "assertText": {
      const locator = page.locator(step.selector).first();
      await locator.waitFor({
        state: "visible",
        timeout: step.timeoutMs ?? 10000,
      });
      const text = (await locator.innerText()).trim();
      if (!text.includes(step.contains)) {
        throw new Error(
          `Auth check failed: expected "${step.selector}" to contain "${step.contains}", got "${text}"`
        );
      }
      return;
    }
    case "assertUrl": {
      const current = page.url();
      if (!current.includes(step.contains)) {
        throw new Error(
          `Auth check failed: expected URL to contain "${step.contains}", got "${current}"`
        );
      }
      return;
    }
    case "checkpoint":
      // Checkpoints are ignored during auth setup
      return;
  }
}

export interface AuthScriptContext {
  page: Page;
  context: BrowserContext;
  baseUrl: string;
  storageStatePath: string;
  env: NodeJS.ProcessEnv;
}

export type AuthSetupScriptFn = (ctx: AuthScriptContext) => Promise<void> | void;

export interface RunAuthSetupOptions {
  manifest: ParityManifest;
  baseDir: string;
  scriptOverride?: string;
  storageStateOverride?: string;
  noServer?: boolean;
}

export interface AuthSetupResult {
  storageStatePath: string;
  cookiesCount: number;
  originsCount: number;
}

export async function runAuthSetup(
  options: RunAuthSetupOptions
): Promise<AuthSetupResult> {
  const { manifest, baseDir, scriptOverride, storageStateOverride, noServer } =
    options;

  const authCfg = manifest.auth;
  const scriptRel = scriptOverride ?? authCfg?.script;
  const steps = authCfg?.steps;

  if (!scriptRel && (!steps || steps.length === 0)) {
    throw new Error(
      `No auth configuration found in manifest. Add an "auth" block (with "steps" or "script") to your manifest, or pass "--script .parity/auth.setup.mjs".`
    );
  }

  const storageStateRel =
    storageStateOverride ??
    authCfg?.storageState ??
    manifest.browser.storageState ??
    ".parity/.auth/storageState.json";
  const storageStatePath = path.resolve(baseDir, storageStateRel);

  const resolvedSteps = steps?.map((s) => interpolateAuthStep(s, process.env));

  let stopServer: (() => void) | undefined;
  if (manifest.server && !noServer) {
    stopServer = await startManagedServer(
      manifest.server,
      manifest.baseUrl,
      baseDir
    );
  }

  const browser = await chromium.launch({
    headless: manifest.browser.headless,
  });

  try {
    const context = await browser.newContext({
      viewport: manifest.browser.viewport,
      locale: manifest.browser.locale,
      timezoneId: manifest.browser.timezoneId,
      colorScheme: manifest.browser.colorScheme,
    });
    const page = await context.newPage();

    if (resolvedSteps && resolvedSteps.length > 0) {
      for (const step of resolvedSteps) {
        await executeAuthStep(page, step, manifest.baseUrl);
      }
    }

    if (scriptRel) {
      const absScriptPath = path.resolve(baseDir, scriptRel);
      if (!fs.existsSync(absScriptPath)) {
        throw new Error(`Auth setup script not found: ${absScriptPath}`);
      }
      const mod = await import(pathToFileURL(absScriptPath).href);
      const setupFn: AuthSetupScriptFn | undefined =
        typeof mod.default === "function"
          ? mod.default
          : typeof mod.setupAuth === "function"
            ? mod.setupAuth
            : undefined;
      if (!setupFn) {
        throw new Error(
          `Auth setup script (${absScriptPath}) must export a default async function or named "setupAuth" function.`
        );
      }
      await setupFn({
        page,
        context,
        baseUrl: manifest.baseUrl,
        storageStatePath,
        env: process.env,
      });
    }

    fs.mkdirSync(path.dirname(storageStatePath), { recursive: true });
    const state = await context.storageState({ path: storageStatePath });
    await context.close();

    return {
      storageStatePath,
      cookiesCount: state.cookies.length,
      originsCount: state.origins.length,
    };
  } finally {
    await browser.close();
    if (stopServer) {
      stopServer();
    }
  }
}
