#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { Command } from "commander";
import { runAuthSetup } from "./auth.js";
import { compareRuns } from "./comparator.js";
import { generateFailurePacks } from "./failure-pack.js";
import { verifyBaselineGuardrails, writeBaselineLock } from "./guardrail.js";
import { loadManifest } from "./manifest.js";
import { detectGitRef, runSuite } from "./runner.js";
import {
  buildAuthSetupScriptTemplate,
  buildParityGitignore,
  buildStarterManifestJson,
  buildStarterManifestYaml,
} from "./templates.js";
import type { RunSummaryArtifact, VerificationReport } from "./types.js";

const program = new Command();

program
  .name("parity-check")
  .description(
    "Framework-agnostic Playwright parity harness for zero-regression refactoring"
  )
  .version("0.1.0");

program
  .command("init")
  .description("Scaffold a starter .parity/manifest file in the target repository")
  .option("-d, --dir <path>", "Target repository directory", ".")
  .option("-f, --format <format>", "Manifest format: yaml or json", "yaml")
  .option("-p, --project <name>", "Project name")
  .option("-u, --base-url <url>", "Default app base URL", "http://localhost:3000")
  .option("--with-auth", "Also scaffold .parity/auth.setup.mjs template", false)
  .option("--force", "Overwrite existing manifest if present", false)
  .action((opts) => {
    const targetDir = path.resolve(process.cwd(), opts.dir);
    const parityDir = path.join(targetDir, ".parity");
    fs.mkdirSync(parityDir, { recursive: true });

    const fmt = String(opts.format).toLowerCase();
    const ext = fmt === "json" ? "json" : "yaml";
    const filePath = path.join(parityDir, `manifest.${ext}`);

    if (fs.existsSync(filePath) && !opts.force) {
      console.error(
        `Manifest already exists at ${filePath}. Pass --force to overwrite.`
      );
      process.exit(1);
    }

    const projectName = opts.project || path.basename(targetDir);
    const content =
      ext === "json"
        ? buildStarterManifestJson(projectName, opts.baseUrl)
        : buildStarterManifestYaml(projectName, opts.baseUrl);

    fs.writeFileSync(filePath, content, "utf8");
    console.log(`Created ${filePath}`);

    const gitignorePath = path.join(parityDir, ".gitignore");
    if (!fs.existsSync(gitignorePath) || opts.force) {
      fs.writeFileSync(gitignorePath, buildParityGitignore(), "utf8");
      console.log(`Created ${gitignorePath}`);
    }

    if (opts.withAuth) {
      const authScriptPath = path.join(parityDir, "auth.setup.mjs");
      if (!fs.existsSync(authScriptPath) || opts.force) {
        fs.writeFileSync(authScriptPath, buildAuthSetupScriptTemplate(), "utf8");
        console.log(`Created ${authScriptPath}`);
      }
    }

    console.log("Next steps:");
    console.log("  1. Define your critical journeys in the manifest.");
    if (opts.withAuth) {
      console.log("  2. Configure auth in manifest or .parity/auth.setup.mjs and run `parity-check auth`.");
      console.log("  3. Run `parity-check baseline` on your clean base branch.");
      console.log("  4. After refactoring, run `parity-check verify`.");
    } else {
      console.log("  2. Run `parity-check baseline` on your clean base branch.");
      console.log("  3. After refactoring, run `parity-check verify`.");
    }
  });

program
  .command("auth")
  .description(
    "Authenticate once (via manifest auth.steps or custom auth.setup.mjs) and save Playwright storageState"
  )
  .option("-m, --manifest <path>", "Path to manifest.yaml or manifest.json")
  .option("-u, --base-url <url>", "Override baseUrl (or set PARITY_BASE_URL)")
  .option("-s, --script <path>", "Path to custom auth setup script (overrides manifest auth.script)")
  .option("-o, --output <path>", "Output path for storageState.json")
  .option("--no-server", "Do not spawn manifest.server; assume app is already running")
  .action(async (opts) => {
    try {
      const { manifest, manifestPath, baseDir } = loadManifest({
        manifestPath: opts.manifest,
        baseUrlOverride: opts.baseUrl,
      });

      console.log(`[parity-check] Running auth setup for "${manifest.project}"`);
      console.log(`  Manifest : ${manifestPath}`);
      console.log(`  Base URL : ${manifest.baseUrl}`);

      const result = await runAuthSetup({
        manifest,
        baseDir,
        scriptOverride: opts.script,
        storageStateOverride: opts.output,
        noServer: opts.server === false,
      });

      console.log(`\n[parity-check] Auth session saved!`);
      console.log(`  StorageState : ${result.storageStatePath}`);
      console.log(
        `  Captured     : ${result.cookiesCount} cookie(s), ${result.originsCount} origin(s)`
      );
    } catch (err) {
      console.error(`[parity-check] Auth setup failed: ${(err as Error).message}`);
      process.exit(1);
    }
  });

program
  .command("baseline")
  .description("Capture and lock the baseline behavior before refactoring")
  .option("-m, --manifest <path>", "Path to manifest.yaml or manifest.json")
  .option("-u, --base-url <url>", "Override baseUrl (or set PARITY_BASE_URL)")
  .option("-a, --artifacts-dir <dir>", "Override artifacts directory")
  .option("--no-server", "Do not spawn manifest.server; assume app is already running")
  .option("--with-auth", "Run auth setup before capturing baseline", false)
  .option(
    "--force",
    "Allow overwriting an existing locked baseline (use ONLY on clean base branch)",
    false
  )
  .action(async (opts) => {
    try {
      const { manifest, manifestPath, baseDir } = loadManifest({
        manifestPath: opts.manifest,
        baseUrlOverride: opts.baseUrl,
        artifactsDirOverride: opts.artifactsDir,
      });

      const artifactsDir = path.resolve(baseDir, manifest.artifactsDir);
      const lockPath = path.join(artifactsDir, "baseline.lock.json");

      if (fs.existsSync(lockPath) && !opts.force) {
        console.error(
          `GUARDRAIL: Baseline is already locked at ${lockPath}.\n` +
            `Do NOT overwrite baseline during a refactor batch. If you are intentionally re-baselining on a clean base branch, pass --force.`
        );
        process.exit(2);
      }

      if (opts.withAuth || manifest.auth?.autoRun) {
        console.log(`[parity-check] Running auth setup before baseline...`);
        await runAuthSetup({
          manifest,
          baseDir,
          noServer: opts.server === false,
        });
      }

      console.log(`[parity-check] Recording baseline for "${manifest.project}"`);
      console.log(`  Manifest : ${manifestPath}`);
      console.log(`  Base URL : ${manifest.baseUrl}`);
      console.log(`  Journeys : ${manifest.journeys.length}`);

      const summary = await runSuite({
        manifest,
        mode: "baseline",
        baseDir,
        artifactsDir,
        noServer: opts.server === false,
      });

      const failed = summary.journeys.filter((j) => j.status === "step_failed");
      if (failed.length > 0) {
        console.error(
          `\n[parity-check] Baseline capture FAILED because ${failed.length} journey(s) failed steps:`
        );
        for (const f of failed) {
          console.error(`  - ${f.journeyId}: ${f.stepError}`);
        }
        process.exit(1);
      }

      const lock = writeBaselineLock(
        artifactsDir,
        manifest,
        detectGitRef(baseDir)
      );

      console.log(`\n[parity-check] Baseline locked successfully!`);
      console.log(`  Lock file : ${lockPath}`);
      console.log(`  Integrity : ${lock.manifestIntegritySha256.slice(0, 16)}...`);
      for (const j of summary.journeys) {
        console.log(
          `  - PASS ${j.journeyId} (${j.checkpoints.length} checkpoint(s), ${j.networkContracts.length} API contract(s), ${j.durationMs}ms)`
        );
      }
    } catch (err) {
      console.error(`[parity-check] Error: ${(err as Error).message}`);
      process.exit(1);
    }
  });

program
  .command("verify")
  .description("Verify candidate build against locked baseline")
  .option("-m, --manifest <path>", "Path to manifest.yaml or manifest.json")
  .option("-u, --base-url <url>", "Override baseUrl (or set PARITY_BASE_URL)")
  .option("-a, --artifacts-dir <dir>", "Override artifacts directory")
  .option(
    "-j, --journey <ids...>",
    "Run verification only for specific journey IDs"
  )
  .option("--no-server", "Do not spawn manifest.server; assume app is already running")
  .option("--with-auth", "Run auth setup before verifying candidate", false)
  .action(async (opts) => {
    try {
      const { manifest, manifestPath, baseDir } = loadManifest({
        manifestPath: opts.manifest,
        baseUrlOverride: opts.baseUrl,
        artifactsDirOverride: opts.artifactsDir,
      });

      const artifactsDir = path.resolve(baseDir, manifest.artifactsDir);
      const reportPath = path.join(artifactsDir, "report.json");

      // 1. Enforce guardrails BEFORE running candidate
      const guardrail = verifyBaselineGuardrails(artifactsDir, manifest);
      if (!guardrail.ok) {
        const violationReport: VerificationReport = {
          project: manifest.project,
          verifiedAt: new Date().toISOString(),
          passed: false,
          guardrailStatus: "violation",
          guardrailReason: guardrail.reason,
          summary: {
            totalJourneys: manifest.journeys.length,
            passedJourneys: 0,
            failedJourneys: manifest.journeys.length,
          },
          results: [],
        };
        fs.mkdirSync(artifactsDir, { recursive: true });
        fs.writeFileSync(
          reportPath,
          JSON.stringify(violationReport, null, 2) + "\n",
          "utf8"
        );
        console.error(`\n[parity-check] ${guardrail.reason}`);
        process.exit(2);
      }

      if (opts.withAuth || manifest.auth?.autoRun) {
        console.log(`[parity-check] Running auth setup before verify...`);
        await runAuthSetup({
          manifest,
          baseDir,
          noServer: opts.server === false,
        });
      }

      const baselineSummaryPath = path.join(
        artifactsDir,
        "baseline",
        "summary.json"
      );
      const baselineSummary = JSON.parse(
        fs.readFileSync(baselineSummaryPath, "utf8")
      ) as RunSummaryArtifact;

      console.log(`[parity-check] Verifying candidate for "${manifest.project}"`);
      console.log(`  Manifest : ${manifestPath}`);
      console.log(`  Base URL : ${manifest.baseUrl}`);

      // 2. Execute candidate suite
      const candidateSummary = await runSuite({
        manifest,
        mode: "candidate",
        baseDir,
        artifactsDir,
        journeyFilter: opts.journey,
        noServer: opts.server === false,
      });

      // 3. Compare candidate vs baseline
      const results = compareRuns(
        baselineSummary,
        candidateSummary,
        manifest,
        artifactsDir
      );

      // 4. Generate AI-friendly failure packs for failed journeys
      generateFailurePacks(results, candidateSummary, artifactsDir);

      const passedJourneys = results.filter((r) => r.passed).length;
      const failedJourneys = results.length - passedJourneys;
      const allPassed = failedJourneys === 0;

      const report: VerificationReport = {
        project: manifest.project,
        verifiedAt: new Date().toISOString(),
        passed: allPassed,
        guardrailStatus: "ok",
        summary: {
          totalJourneys: results.length,
          passedJourneys,
          failedJourneys,
        },
        results,
      };

      fs.writeFileSync(
        reportPath,
        JSON.stringify(report, null, 2) + "\n",
        "utf8"
      );

      console.log(`\n[parity-check] Verification Result: ${allPassed ? "PASS" : "FAIL"}`);
      for (const r of results) {
        if (r.passed) {
          console.log(`  - PASS ${r.journeyId} (${r.journeyName})`);
        } else {
          const cats = Array.from(new Set(r.issues.map((i) => i.category))).join(", ");
          console.log(
            `  - FAIL ${r.journeyId} (${r.journeyName}) [${cats}] -> ${path.join(
              manifest.artifactsDir,
              r.failurePackDir ?? "",
              "summary.json"
            )}`
          );
        }
      }
      console.log(`  Report: ${reportPath}`);

      process.exit(allPassed ? 0 : 1);
    } catch (err) {
      console.error(`[parity-check] Error: ${(err as Error).message}`);
      process.exit(1);
    }
  });

program.parse();
