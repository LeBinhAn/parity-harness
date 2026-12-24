import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const demoDir = path.join(rootDir, "examples/demo-app");
const cliPath = path.join(rootDir, "dist/cli.js");
const manifestPath = path.join(demoDir, ".parity/manifest.yaml");
const artifactsDir = path.join(demoDir, ".parity/artifacts");

async function waitForServer(url, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Demo server did not start at ${url}`);
}

async function withDemoServer(mode, fn) {
  const proc = spawn(process.execPath, [path.join(demoDir, "server.mjs")], {
    env: { ...process.env, DEMO_MODE: mode, PORT: "4173" },
    stdio: "pipe",
  });
  try {
    await waitForServer("http://127.0.0.1:4173/");
    return await fn();
  } finally {
    proc.kill("SIGTERM");
  }
}

function runCli(args) {
  const res = spawnSync(process.execPath, [cliPath, ...args], {
    cwd: demoDir,
    encoding: "utf8",
  });
  return res;
}

async function main() {
  fs.rmSync(artifactsDir, { recursive: true, force: true });

  console.log("1) Recording baseline...");
  await withDemoServer("baseline", async () => {
    const res = runCli(["baseline", "--no-server"]);
    console.log(res.stdout);
    if (res.status !== 0) console.error(res.stderr);
    assert.equal(res.status, 0, "Baseline should succeed");
    assert.ok(
      fs.existsSync(path.join(artifactsDir, "baseline.lock.json")),
      "baseline.lock.json must exist"
    );
  });

  console.log("2) Verifying clean refactor (must PASS)...");
  await withDemoServer("clean-refactor", async () => {
    const res = runCli(["verify", "--no-server"]);
    console.log(res.stdout);
    if (res.status !== 0) console.error(res.stderr);
    assert.equal(res.status, 0, "Clean refactor should PASS");
  });

  console.log("3) Verifying regression (must FAIL and produce failure_pack)...");
  await withDemoServer("regression", async () => {
    const res = runCli(["verify", "--no-server"]);
    console.log(res.stdout);
    assert.equal(res.status, 1, "Regression should FAIL with exit code 1");
    const packSummaryPath = path.join(
      artifactsDir,
      "failure_pack/catalog-flow/summary.json"
    );
    assert.ok(fs.existsSync(packSummaryPath), "failure_pack summary.json must exist");
    const pack = JSON.parse(fs.readFileSync(packSummaryPath, "utf8"));
    console.log("Failure pack categories:", pack.categories);
    assert.ok(pack.categories.includes("CONSOLE_ERROR"), "Should catch hydration/console error");
    assert.ok(pack.categories.includes("API_CONTRACT_DRIFT"), "Should catch dropped JSON field");
  });

  console.log("4) Verifying guardrail violation when manifest threshold is tampered...");
  const originalManifest = fs.readFileSync(manifestPath, "utf8");
  try {
    fs.writeFileSync(
      manifestPath,
      originalManifest.replace("maxDiffPixelRatio: 0.005", "maxDiffPixelRatio: 0.5"),
      "utf8"
    );
    const res = runCli(["verify", "--no-server"]);
    console.log(res.stderr);
    assert.equal(res.status, 2, "Tampered manifest must exit with code 2 (GUARDRAIL_VIOLATION)");
    assert.match(res.stderr, /GUARDRAIL_VIOLATION/);
  } finally {
    fs.writeFileSync(manifestPath, originalManifest, "utf8");
  }

  console.log("\nAll 4 E2E parity harness scenarios passed!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
