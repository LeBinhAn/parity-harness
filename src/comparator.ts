import fs from "node:fs";
import path from "node:path";
import { diffAriaSnapshots } from "./oracles/aria.js";
import { compareScreenshots } from "./oracles/visual.js";
import type {
  ConsoleEventRecord,
  DriftIssue,
  JourneyParityResult,
  JourneyRunResult,
  NetworkContractRecord,
  ParityManifest,
  RunSummaryArtifact,
} from "./types.js";

function consoleEventKey(e: ConsoleEventRecord): string {
  return `${e.type}::${e.text}`;
}

function compareConsole(
  base: JourneyRunResult,
  cand: JourneyRunResult,
  manifest: ParityManifest
): DriftIssue[] {
  const cfg = manifest.thresholds.console;
  if (!cfg.enabled) return [];

  const baseKeys = new Set(base.consoleEvents.map(consoleEventKey));
  const issues: DriftIssue[] = [];

  for (const ev of cand.consoleEvents) {
    if (baseKeys.has(consoleEventKey(ev))) continue;
    if (ev.type === "console.error" && !cfg.failOnError) continue;
    if (ev.type === "pageerror" && !cfg.failOnPageError) continue;
    if (ev.type === "hydration" && !cfg.failOnHydrationWarning) continue;

    issues.push({
      category: "CONSOLE_ERROR",
      message: `New ${ev.type} detected: ${ev.text}`,
      actual: ev,
    });
  }
  return issues;
}

function compareNetwork(
  base: JourneyRunResult,
  cand: JourneyRunResult,
  manifest: ParityManifest
): DriftIssue[] {
  const cfg = manifest.thresholds.network;
  if (!cfg.enabled) return [];

  const issues: DriftIssue[] = [];
  const baseMap = new Map<string, NetworkContractRecord>();
  for (const r of base.networkContracts) {
    baseMap.set(`${r.method} ${r.path}`, r);
  }

  const candMap = new Map<string, NetworkContractRecord>();
  for (const r of cand.networkContracts) {
    candMap.set(`${r.method} ${r.path}`, r);
  }

  // Check for removed endpoints or changed contracts
  for (const [key, baseRec] of baseMap.entries()) {
    const candRec = candMap.get(key);
    if (!candRec) {
      issues.push({
        category: "API_CONTRACT_DRIFT",
        message: `Expected network request "${key}" was not made in candidate`,
        expected: { status: baseRec.status, jsonShape: baseRec.jsonShape },
        actual: null,
      });
      continue;
    }

    if (candRec.status !== baseRec.status) {
      issues.push({
        category: "API_CONTRACT_DRIFT",
        message: `Status code changed for "${key}": ${baseRec.status} -> ${candRec.status}`,
        expected: baseRec.status,
        actual: candRec.status,
      });
    }

    if (cfg.checkJsonShape) {
      const baseShapeStr = JSON.stringify(baseRec.jsonShape ?? null);
      const candShapeStr = JSON.stringify(candRec.jsonShape ?? null);
      if (baseShapeStr !== candShapeStr) {
        issues.push({
          category: "API_CONTRACT_DRIFT",
          message: `JSON response shape drifted for "${key}"`,
          expected: baseRec.jsonShape ?? null,
          actual: candRec.jsonShape ?? null,
        });
      }
    }
  }

  // Check for brand new 4xx/5xx responses in candidate
  if (cfg.failOnNew4xx5xx) {
    for (const [key, candRec] of candMap.entries()) {
      if (!baseMap.has(key) && candRec.status >= 400) {
        issues.push({
          category: "API_CONTRACT_DRIFT",
          message: `New failing HTTP ${candRec.status} request "${key}" in candidate`,
          actual: candRec,
        });
      }
    }
  }

  return issues;
}

export function compareRuns(
  baseline: RunSummaryArtifact,
  candidate: RunSummaryArtifact,
  manifest: ParityManifest,
  artifactsDir: string
): JourneyParityResult[] {
  const baseById = new Map<string, JourneyRunResult>();
  for (const j of baseline.journeys) {
    baseById.set(j.journeyId, j);
  }

  const baselineDir = path.join(artifactsDir, "baseline");
  const candidateDir = path.join(artifactsDir, "candidate");
  const results: JourneyParityResult[] = [];

  for (const candJourney of candidate.journeys) {
    const issues: DriftIssue[] = [];
    const baseJourney = baseById.get(candJourney.journeyId);

    if (!baseJourney) {
      issues.push({
        category: "MISSING_BASELINE",
        message: `No baseline record found for journey "${candJourney.journeyId}"`,
      });
      results.push({
        journeyId: candJourney.journeyId,
        journeyName: candJourney.journeyName,
        passed: false,
        issues,
      });
      continue;
    }

    // 1. Step execution parity
    if (candJourney.status === "step_failed") {
      issues.push({
        category: "STEP_FAILED",
        message: `Step #${(candJourney.failedStepIndex ?? 0) + 1} failed: ${candJourney.stepError}`,
        expected: "Journey steps pass",
        actual: {
          stepIndex: candJourney.failedStepIndex,
          step: candJourney.failedStep,
          error: candJourney.stepError,
        },
      });
    }

    // 2. Console & Hydration oracle
    issues.push(...compareConsole(baseJourney, candJourney, manifest));

    // 3. Network & API Contract oracle
    issues.push(...compareNetwork(baseJourney, candJourney, manifest));

    // 4. Checkpoint-level ARIA & Visual oracles
    const candCheckpoints = new Map(
      candJourney.checkpoints.map((cp) => [cp.name, cp])
    );

    for (const baseCp of baseJourney.checkpoints) {
      const candCp = candCheckpoints.get(baseCp.name);
      if (!candCp) {
        if (candJourney.status !== "step_failed") {
          issues.push({
            category: "ARIA_DRIFT",
            checkpoint: baseCp.name,
            message: `Checkpoint "${baseCp.name}" was not reached in candidate`,
          });
        }
        continue;
      }

      // ARIA diff
      if (
        manifest.thresholds.aria.enabled &&
        baseCp.ariaSnapshot !== undefined &&
        candCp.ariaSnapshot !== undefined
      ) {
        const ariaDiff = diffAriaSnapshots(
          baseCp.ariaSnapshot,
          candCp.ariaSnapshot
        );
        if (!ariaDiff.matched) {
          issues.push({
            category: "ARIA_DRIFT",
            checkpoint: baseCp.name,
            message: `ARIA tree drifted at checkpoint "${baseCp.name}" (${ariaDiff.diffLines.length} diff lines)`,
            actual: ariaDiff.diffLines,
          });
        }
      }

      // Visual diff
      if (
        manifest.thresholds.visual.enabled &&
        baseCp.screenshotRelPath &&
        candCp.screenshotRelPath
      ) {
        const baseImg = path.join(baselineDir, baseCp.screenshotRelPath);
        const candImg = path.join(candidateDir, candCp.screenshotRelPath);
        if (fs.existsSync(baseImg) && fs.existsSync(candImg)) {
          const diffRelPath = `diffs/${candJourney.journeyId}/${baseCp.name}-diff.png`;
          const diffAbsPath = path.join(candidateDir, diffRelPath);
          const vis = compareScreenshots(
            baseImg,
            candImg,
            diffAbsPath,
            manifest.thresholds.visual
          );
          if (!vis.matched) {
            const msg = vis.dimensionMismatch
              ? `Screenshot dimensions changed at "${baseCp.name}": ${vis.dimensionMismatch.baseline.width}x${vis.dimensionMismatch.baseline.height} -> ${vis.dimensionMismatch.candidate.width}x${vis.dimensionMismatch.candidate.height}`
              : `Visual drift at "${baseCp.name}": ${(vis.diffRatio * 100).toFixed(3)}% pixels changed (${vis.diffPixels}/${vis.totalPixels}), exceeds max ${(manifest.thresholds.visual.maxDiffPixelRatio * 100).toFixed(3)}%`;

            issues.push({
              category: "VISUAL_DRIFT",
              checkpoint: baseCp.name,
              message: msg,
              expected: {
                maxDiffPixelRatio: manifest.thresholds.visual.maxDiffPixelRatio,
              },
              actual: {
                diffRatio: Number(vis.diffRatio.toFixed(6)),
                diffPixels: vis.diffPixels,
                totalPixels: vis.totalPixels,
                ...(vis.dimensionMismatch
                  ? { dimensionMismatch: vis.dimensionMismatch }
                  : {}),
              },
              ...(vis.dimensionMismatch ? {} : { diffImageRelPath: diffRelPath }),
            });
          }
        }
      }
    }

    results.push({
      journeyId: candJourney.journeyId,
      journeyName: candJourney.journeyName,
      passed: issues.length === 0,
      issues,
    });
  }

  return results;
}
