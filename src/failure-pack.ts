import fs from "node:fs";
import path from "node:path";
import type {
  JourneyParityResult,
  RunSummaryArtifact,
} from "./types.js";

export function generateFailurePacks(
  results: JourneyParityResult[],
  candidate: RunSummaryArtifact,
  artifactsDir: string
): void {
  const failureRoot = path.join(artifactsDir, "failure_pack");
  fs.rmSync(failureRoot, { recursive: true, force: true });

  const failedResults = results.filter((r) => !r.passed);
  if (failedResults.length === 0) {
    return;
  }

  fs.mkdirSync(failureRoot, { recursive: true });
  const candById = new Map(candidate.journeys.map((j) => [j.journeyId, j]));
  const baselineDir = path.join(artifactsDir, "baseline");
  const candidateDir = path.join(artifactsDir, "candidate");

  for (const res of failedResults) {
    const packDir = path.join(failureRoot, res.journeyId);
    fs.mkdirSync(packDir, { recursive: true });

    const candJourney = candById.get(res.journeyId);
    const copiedFiles: string[] = [];

    // Copy Playwright trace for deep inspection if needed
    if (candJourney?.traceRelPath) {
      const traceSrc = path.join(candidateDir, candJourney.traceRelPath);
      if (fs.existsSync(traceSrc)) {
        fs.copyFileSync(traceSrc, path.join(packDir, "trace.zip"));
        copiedFiles.push("trace.zip");
      }
    }

    // Copy visual diff images alongside baseline & candidate screenshots
    for (const issue of res.issues) {
      if (issue.category === "VISUAL_DRIFT" && issue.checkpoint) {
        const cp = issue.checkpoint;
        if (issue.diffImageRelPath) {
          const diffSrc = path.join(candidateDir, issue.diffImageRelPath);
          if (fs.existsSync(diffSrc)) {
            const destName = `${cp}-diff.png`;
            fs.copyFileSync(diffSrc, path.join(packDir, destName));
            copiedFiles.push(destName);
          }
        }
        const baseShot = path.join(
          baselineDir,
          `screenshots/${res.journeyId}/${cp}.png`
        );
        const candShot = path.join(
          candidateDir,
          `screenshots/${res.journeyId}/${cp}.png`
        );
        if (fs.existsSync(baseShot)) {
          const destName = `${cp}-baseline.png`;
          fs.copyFileSync(baseShot, path.join(packDir, destName));
          copiedFiles.push(destName);
        }
        if (fs.existsSync(candShot)) {
          const destName = `${cp}-candidate.png`;
          fs.copyFileSync(candShot, path.join(packDir, destName));
          copiedFiles.push(destName);
        }
      }
    }

    const categories = Array.from(new Set(res.issues.map((i) => i.category)));
    const compactSummary = {
      journeyId: res.journeyId,
      journeyName: res.journeyName,
      failedAt: new Date().toISOString(),
      issueCount: res.issues.length,
      categories,
      issues: res.issues.map((i) => ({
        category: i.category,
        ...(i.checkpoint ? { checkpoint: i.checkpoint } : {}),
        message: i.message,
        ...(i.expected !== undefined ? { expected: i.expected } : {}),
        ...(i.actual !== undefined ? { actual: i.actual } : {}),
      })),
      attachments: copiedFiles,
      nextActionHint:
        "Inspect the issues above to locate the application regression. Do NOT modify manifest assertions, selectors, or thresholds to pass verification.",
    };

    fs.writeFileSync(
      path.join(packDir, "summary.json"),
      JSON.stringify(compactSummary, null, 2) + "\n",
      "utf8"
    );

    res.failurePackDir = path
      .relative(artifactsDir, packDir)
      .split(path.sep)
      .join("/");
  }
}
