import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { BaselineLock, ParityManifest } from "./types.js";

function sha256String(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

function sha256File(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

/**
 * Produces a canonical JSON representation of the verification contract
 * (browser, thresholds, journeys). Runtime-only fields like `baseUrl`,
 * `artifactsDir`, and `server` are excluded so running the same locked
 * suite inside Docker (`host.docker.internal`) vs host (`localhost`)
 * never causes false guardrail violations, while ANY change to journeys,
 * selectors, masks, or thresholds immediately invalidates the hash.
 */
export function computeManifestIntegrityHash(manifest: ParityManifest): string {
  const contractPayload = {
    version: manifest.version,
    browser: {
      viewport: manifest.browser.viewport,
      locale: manifest.browser.locale,
      timezoneId: manifest.browser.timezoneId,
      colorScheme: manifest.browser.colorScheme,
    },
    thresholds: manifest.thresholds,
    journeys: manifest.journeys,
  };
  return sha256String(JSON.stringify(contractPayload));
}

function collectFilesRecursive(dir: string, rootDir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursive(fullPath, rootDir));
    } else if (entry.isFile()) {
      files.push(path.relative(rootDir, fullPath).split(path.sep).join("/"));
    }
  }
  return files.sort();
}

export function writeBaselineLock(
  artifactsDir: string,
  manifest: ParityManifest,
  gitRef?: string
): BaselineLock {
  const baselineDir = path.join(artifactsDir, "baseline");
  const relFiles = collectFilesRecursive(baselineDir, baselineDir);
  const baselineFilesSha256: Record<string, string> = {};
  for (const rel of relFiles) {
    baselineFilesSha256[rel] = sha256File(path.join(baselineDir, rel));
  }

  const lock: BaselineLock = {
    schemaVersion: "1",
    lockedAt: new Date().toISOString(),
    gitRef,
    manifestIntegritySha256: computeManifestIntegrityHash(manifest),
    baselineFilesSha256,
  };

  const lockPath = path.join(artifactsDir, "baseline.lock.json");
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + "\n", "utf8");
  return lock;
}

export interface GuardrailCheckResult {
  ok: boolean;
  reason?: string;
}

export function verifyBaselineGuardrails(
  artifactsDir: string,
  manifest: ParityManifest
): GuardrailCheckResult {
  const lockPath = path.join(artifactsDir, "baseline.lock.json");
  if (!fs.existsSync(lockPath)) {
    return {
      ok: false,
      reason: `Missing baseline lock file (${lockPath}). Run "parity-check baseline" before refactoring.`,
    };
  }

  let lock: BaselineLock;
  try {
    lock = JSON.parse(fs.readFileSync(lockPath, "utf8")) as BaselineLock;
  } catch (err) {
    return {
      ok: false,
      reason: `Corrupted baseline.lock.json: ${(err as Error).message}`,
    };
  }

  const currentManifestHash = computeManifestIntegrityHash(manifest);
  if (currentManifestHash !== lock.manifestIntegritySha256) {
    return {
      ok: false,
      reason:
        "GUARDRAIL_VIOLATION: Manifest journeys, selectors, masks, or thresholds were modified after baseline was locked. " +
        "Do NOT alter assertions/thresholds to make verification pass. Revert manifest changes or explicitly re-lock baseline on the base branch.",
    };
  }

  const baselineDir = path.join(artifactsDir, "baseline");
  if (!fs.existsSync(baselineDir)) {
    return {
      ok: false,
      reason: `GUARDRAIL_VIOLATION: Baseline directory is missing (${baselineDir}).`,
    };
  }

  const currentFiles = collectFilesRecursive(baselineDir, baselineDir);
  const lockedFiles = Object.keys(lock.baselineFilesSha256).sort();

  if (JSON.stringify(currentFiles) !== JSON.stringify(lockedFiles)) {
    return {
      ok: false,
      reason:
        "GUARDRAIL_VIOLATION: Baseline artifact files were added or deleted after baseline lock.",
    };
  }

  for (const rel of lockedFiles) {
    const actualHash = sha256File(path.join(baselineDir, rel));
    if (actualHash !== lock.baselineFilesSha256[rel]) {
      return {
        ok: false,
        reason: `GUARDRAIL_VIOLATION: Baseline file "${rel}" was tampered with after baseline lock.`,
      };
    }
  }

  return { ok: true };
}
