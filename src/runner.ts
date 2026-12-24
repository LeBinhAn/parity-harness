import { execSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import { captureAriaSnapshot } from "./oracles/aria.js";
import { attachConsoleOracle } from "./oracles/console.js";
import { attachNetworkOracle } from "./oracles/network.js";
import { captureScreenshot } from "./oracles/visual.js";
import type {
  CheckpointCapture,
  JourneyRunResult,
  JourneySpec,
  ParityManifest,
  RunSummaryArtifact,
  StepAction,
} from "./types.js";

export function detectGitRef(cwd: string): string | undefined {
  try {
    return execSync("git rev-parse --short HEAD", {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString("utf8")
      .trim();
  } catch {
    return undefined;
  }
}

async function waitForHealthcheck(
  url: string,
  timeoutMs: number
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = "";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) {
        return;
      }
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = (err as Error).message;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(
    `Server healthcheck timed out after ${timeoutMs}ms (${url}). Last error: ${lastError}`
  );
}

function resolveUrl(baseUrl: string, target: string): string {
  if (/^https?:\/\//i.test(target)) return target;
  return new URL(target, baseUrl).toString();
}

async function executeStep(
  page: Page,
  step: StepAction,
  manifest: ParityManifest,
  journey: JourneySpec,
  runDir: string,
  checkpoints: CheckpointCapture[]
): Promise<void> {
  switch (step.action) {
    case "goto": {
      const fullUrl = resolveUrl(manifest.baseUrl, step.url);
      await page.goto(fullUrl, {
        waitUntil: step.waitUntil ?? "networkidle",
      });
      return;
    }
    case "click": {
      await page
        .locator(step.selector)
        .first()
        .click({ timeout: step.timeoutMs ?? 10000 });
      return;
    }
    case "fill": {
      await page.locator(step.selector).first().fill(step.value);
      return;
    }
    case "select": {
      await page.locator(step.selector).first().selectOption(step.value);
      return;
    }
    case "press": {
      if (step.selector) {
        await page.locator(step.selector).first().press(step.key);
      } else {
        await page.keyboard.press(step.key);
      }
      return;
    }
    case "waitForSelector": {
      await page.locator(step.selector).first().waitFor({
        state: step.state ?? "visible",
        timeout: step.timeoutMs ?? 10000,
      });
      return;
    }
    case "waitForTimeout": {
      await page.waitForTimeout(step.ms);
      return;
    }
    case "waitForNetworkIdle": {
      await page.waitForLoadState("networkidle", {
        timeout: step.timeoutMs ?? 10000,
      });
      return;
    }
    case "assertVisible": {
      await page.locator(step.selector).first().waitFor({
        state: "visible",
        timeout: step.timeoutMs ?? 10000,
      });
      return;
    }
    case "assertText": {
      const locator = page.locator(step.selector).first();
      await locator.waitFor({
        state: "visible",
        timeout: step.timeoutMs ?? 10000,
      });
      const text = (await locator.innerText()).trim();
      if (!text.includes(step.contains)) {
        throw new Error(
          `Expected "${step.selector}" to contain "${step.contains}", got "${text}"`
        );
      }
      return;
    }
    case "assertUrl": {
      const current = page.url();
      if (!current.includes(step.contains)) {
        throw new Error(
          `Expected URL to contain "${step.contains}", got "${current}"`
        );
      }
      return;
    }
    case "checkpoint": {
      const capture = await runCheckpoint(
        page,
        manifest,
        journey,
        runDir,
        step.name,
        {
          rootSelector: step.rootSelector,
          fullPage: step.fullPage,
          maskSelectors: step.maskSelectors,
        }
      );
      checkpoints.push(capture);
      return;
    }
  }
}

async function runCheckpoint(
  page: Page,
  manifest: ParityManifest,
  journey: JourneySpec,
  runDir: string,
  checkpointName: string,
  overrides?: {
    rootSelector?: string;
    fullPage?: boolean;
    maskSelectors?: string[];
  }
): Promise<CheckpointCapture> {
  // Best-effort settle before capturing snapshot
  try {
    await page.waitForLoadState("networkidle", { timeout: 2000 });
  } catch {
    // Ignore if app keeps long-polling/SSE connections open
  }

  const ariaSnapshot = await captureAriaSnapshot(
    page,
    manifest.thresholds.aria,
    overrides?.rootSelector
  );

  const screenshotRelPath = `screenshots/${journey.id}/${checkpointName}.png`;
  const screenshotAbsPath = path.join(runDir, screenshotRelPath);
  const extraMasks = [
    ...(journey.maskSelectors ?? []),
    ...(overrides?.maskSelectors ?? []),
  ];

  const captured = await captureScreenshot(
    page,
    screenshotAbsPath,
    manifest.thresholds.visual,
    {
      fullPage: overrides?.fullPage,
      extraMaskSelectors: extraMasks,
    }
  );

  return {
    name: checkpointName,
    url: page.url(),
    ...(ariaSnapshot !== undefined ? { ariaSnapshot } : {}),
    ...(captured ? { screenshotRelPath } : {}),
  };
}

export interface RunSuiteOptions {
  manifest: ParityManifest;
  mode: "baseline" | "candidate";
  baseDir: string;
  artifactsDir: string;
  journeyFilter?: string[];
  noServer?: boolean;
}

export async function startManagedServer(
  server: NonNullable<ParityManifest["server"]>,
  baseUrl: string,
  baseDir: string
): Promise<() => void> {
  const serverCwd = server.cwd ? path.resolve(baseDir, server.cwd) : baseDir;
  const serverProc = spawn(server.command, {
    cwd: serverCwd,
    shell: true,
    stdio: "pipe",
    detached: true,
  });

  const healthUrl = server.healthcheckUrl ?? baseUrl;
  try {
    await waitForHealthcheck(healthUrl, server.timeoutMs);
  } catch (err) {
    killProcessTree(serverProc);
    throw err;
  }

  return () => killProcessTree(serverProc);
}

export async function runSuite(
  options: RunSuiteOptions
): Promise<RunSummaryArtifact> {
  const { manifest, mode, baseDir, artifactsDir, journeyFilter, noServer } =
    options;
  const runDir = path.join(artifactsDir, mode);

  // Clean previous run directory of this mode
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.mkdirSync(runDir, { recursive: true });

  let stopServer: (() => void) | undefined;
  if (manifest.server && !noServer) {
    stopServer = await startManagedServer(
      manifest.server,
      manifest.baseUrl,
      baseDir
    );
  }

  const journeysToRun = journeyFilter?.length
    ? manifest.journeys.filter((j) => journeyFilter.includes(j.id))
    : manifest.journeys;

  if (journeysToRun.length === 0) {
    if (stopServer) stopServer();
    throw new Error("No matching journeys to run.");
  }

  const browser = await chromium.launch({
    headless: manifest.browser.headless,
  });

  const results: JourneyRunResult[] = [];

  try {
    for (const journey of journeysToRun) {
      const start = Date.now();
      const storageStatePath =
        journey.storageState ??
        manifest.browser.storageState ??
        manifest.auth?.storageState;
      const resolvedStorageState = storageStatePath
        ? path.resolve(baseDir, storageStatePath)
        : undefined;

      if (resolvedStorageState && !fs.existsSync(resolvedStorageState)) {
        throw new Error(
          `Auth storageState file not found: ${resolvedStorageState}. Run "parity-check auth" first (or pass --with-auth).`
        );
      }

      const context: BrowserContext = await browser.newContext({
        viewport: manifest.browser.viewport,
        locale: manifest.browser.locale,
        timezoneId: manifest.browser.timezoneId,
        colorScheme: manifest.browser.colorScheme,
        ...(resolvedStorageState ? { storageState: resolvedStorageState } : {}),
      });

      if (mode === "candidate") {
        await context.tracing.start({
          screenshots: true,
          snapshots: true,
          sources: false,
        });
      }

      const page = await context.newPage();
      const consoleOracle = attachConsoleOracle(page, manifest.thresholds.console);
      const networkOracle = attachNetworkOracle(
        page,
        manifest.baseUrl,
        manifest.thresholds.network
      );

      const checkpoints: CheckpointCapture[] = [];
      let status: "passed" | "step_failed" = "passed";
      let failedStepIndex: number | undefined;
      let failedStep: StepAction | undefined;
      let stepError: string | undefined;

      const hasExplicitCheckpoint = journey.steps.some(
        (s) => s.action === "checkpoint"
      );

      for (let i = 0; i < journey.steps.length; i++) {
        const step = journey.steps[i];
        try {
          await executeStep(page, step, manifest, journey, runDir, checkpoints);
        } catch (err) {
          status = "step_failed";
          failedStepIndex = i;
          failedStep = step;
          stepError = (err as Error).message || String(err);
          break;
        }
      }

      if (status === "passed" && !hasExplicitCheckpoint) {
        try {
          const finalCapture = await runCheckpoint(
            page,
            manifest,
            journey,
            runDir,
            "final"
          );
          checkpoints.push(finalCapture);
        } catch (err) {
          status = "step_failed";
          stepError = `Final checkpoint failed: ${(err as Error).message}`;
        }
      }

      await networkOracle.waitForPending();

      let traceRelPath: string | undefined;
      if (mode === "candidate") {
        traceRelPath = `traces/${journey.id}.zip`;
        const traceAbsPath = path.join(runDir, traceRelPath);
        fs.mkdirSync(path.dirname(traceAbsPath), { recursive: true });
        await context.tracing.stop({ path: traceAbsPath });
      }

      results.push({
        journeyId: journey.id,
        journeyName: journey.name,
        status,
        ...(failedStepIndex !== undefined ? { failedStepIndex } : {}),
        ...(failedStep ? { failedStep } : {}),
        ...(stepError ? { stepError } : {}),
        durationMs: Date.now() - start,
        finalUrl: page.url(),
        consoleEvents: consoleOracle.getEvents(),
        networkContracts: networkOracle.getContracts(),
        checkpoints,
        ...(traceRelPath ? { traceRelPath } : {}),
      });

      await context.close();
    }
  } finally {
    await browser.close();
    if (stopServer) {
      stopServer();
    }
  }

  const summary: RunSummaryArtifact = {
    mode,
    project: manifest.project,
    recordedAt: new Date().toISOString(),
    baseUrl: manifest.baseUrl,
    gitRef: detectGitRef(baseDir),
    journeys: results,
  };

  fs.writeFileSync(
    path.join(runDir, "summary.json"),
    JSON.stringify(summary, null, 2) + "\n",
    "utf8"
  );

  return summary;
}

function killProcessTree(proc: ChildProcess): void {
  if (!proc.pid) return;
  try {
    process.kill(-proc.pid, "SIGTERM");
  } catch {
    try {
      proc.kill("SIGTERM");
    } catch {
      // Ignore already exited
    }
  }
}
