import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { z } from "zod";
import type { ParityManifest } from "./types.js";

const stepSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("goto"),
    url: z.string().min(1),
    waitUntil: z.enum(["load", "domcontentloaded", "networkidle"]).optional(),
  }),
  z.object({
    action: z.literal("click"),
    selector: z.string().min(1),
    timeoutMs: z.number().int().positive().optional(),
  }),
  z.object({
    action: z.literal("fill"),
    selector: z.string().min(1),
    value: z.string(),
  }),
  z.object({
    action: z.literal("select"),
    selector: z.string().min(1),
    value: z.string(),
  }),
  z.object({
    action: z.literal("press"),
    selector: z.string().min(1).optional(),
    key: z.string().min(1),
  }),
  z.object({
    action: z.literal("waitForSelector"),
    selector: z.string().min(1),
    state: z.enum(["visible", "hidden", "attached"]).optional(),
    timeoutMs: z.number().int().positive().optional(),
  }),
  z.object({
    action: z.literal("waitForTimeout"),
    ms: z.number().int().nonnegative(),
  }),
  z.object({
    action: z.literal("waitForNetworkIdle"),
    timeoutMs: z.number().int().positive().optional(),
  }),
  z.object({
    action: z.literal("assertVisible"),
    selector: z.string().min(1),
    timeoutMs: z.number().int().positive().optional(),
  }),
  z.object({
    action: z.literal("assertText"),
    selector: z.string().min(1),
    contains: z.string(),
    timeoutMs: z.number().int().positive().optional(),
  }),
  z.object({
    action: z.literal("assertUrl"),
    contains: z.string(),
  }),
  z.object({
    action: z.literal("checkpoint"),
    name: z
      .string()
      .min(1)
      .regex(/^[a-zA-Z0-9_-]+$/, "Checkpoint name must be alphanumeric, '_' or '-'"),
    rootSelector: z.string().min(1).optional(),
    fullPage: z.boolean().optional(),
    maskSelectors: z.array(z.string()).optional(),
  }),
]);

const DEFAULT_IGNORE_NETWORK_PATTERNS = [
  "/_next/static/",
  "/_next/webpack-hmr",
  "/__vite_ping",
  "/@vite/",
  "/sockjs-node",
  "favicon\\.ico",
  "\\.(png|jpe?g|gif|svg|webp|woff2?|ttf|eot|css|map)(\\?.*)?$",
];

const manifestSchema = z.object({
  version: z.literal("1").default("1"),
  project: z.string().min(1),
  baseUrl: z.string().url(),
  artifactsDir: z.string().min(1).default(".parity/artifacts"),
  server: z
    .object({
      command: z.string().min(1),
      healthcheckUrl: z.string().url().optional(),
      timeoutMs: z.number().int().positive().default(30000),
      cwd: z.string().optional(),
    })
    .optional(),
  auth: z
    .object({
      storageState: z.string().min(1).default(".parity/.auth/storageState.json"),
      steps: z.array(stepSchema).min(1).optional(),
      script: z.string().min(1).optional(),
      autoRun: z.boolean().default(false),
    })
    .refine((a) => Boolean(a.steps?.length || a.script), {
      message: "auth config must specify either 'steps' or 'script'",
    })
    .optional(),
  browser: z
    .object({
      viewport: z
        .object({
          width: z.number().int().positive().default(1280),
          height: z.number().int().positive().default(800),
        })
        .default({ width: 1280, height: 800 }),
      locale: z.string().default("en-US"),
      timezoneId: z.string().default("UTC"),
      colorScheme: z.enum(["light", "dark", "no-preference"]).default("light"),
      storageState: z.string().optional(),
      headless: z.boolean().default(true),
    })
    .default({}),
  thresholds: z
    .object({
      visual: z
        .object({
          enabled: z.boolean().default(true),
          maxDiffPixelRatio: z.number().min(0).max(1).default(0.005),
          pixelmatchThreshold: z.number().min(0).max(1).default(0.1),
          fullPage: z.boolean().default(true),
          maskSelectors: z.array(z.string()).default(["[data-parity-mask]"]),
        })
        .default({}),
      aria: z
        .object({
          enabled: z.boolean().default(true),
          rootSelector: z.string().min(1).default("body"),
          ignorePatterns: z.array(z.string()).default([]),
        })
        .default({}),
      console: z
        .object({
          enabled: z.boolean().default(true),
          failOnError: z.boolean().default(true),
          failOnPageError: z.boolean().default(true),
          failOnHydrationWarning: z.boolean().default(true),
          ignorePatterns: z.array(z.string()).default([]),
        })
        .default({}),
      network: z
        .object({
          enabled: z.boolean().default(true),
          ignoreUrlPatterns: z.array(z.string()).default(DEFAULT_IGNORE_NETWORK_PATTERNS),
          trackedUrlPatterns: z.array(z.string()).default([]),
          failOnNew4xx5xx: z.boolean().default(true),
          checkJsonShape: z.boolean().default(true),
        })
        .default({}),
    })
    .default({}),
  journeys: z
    .array(
      z.object({
        id: z
          .string()
          .min(1)
          .regex(/^[a-zA-Z0-9_-]+$/, "Journey id must be alphanumeric, '_' or '-'"),
        name: z.string().min(1),
        description: z.string().optional(),
        storageState: z.string().optional(),
        maskSelectors: z.array(z.string()).optional(),
        steps: z.array(stepSchema).min(1),
      })
    )
    .min(1),
});

export interface LoadManifestOptions {
  manifestPath?: string;
  baseUrlOverride?: string;
  artifactsDirOverride?: string;
  cwd?: string;
}

export interface LoadedManifest {
  manifest: ParityManifest;
  manifestPath: string;
  baseDir: string;
}

const DEFAULT_MANIFEST_CANDIDATES = [
  ".parity/manifest.yaml",
  ".parity/manifest.yml",
  ".parity/manifest.json",
  "parity.manifest.yaml",
  "parity.manifest.json",
];

export function resolveManifestPath(manifestPath?: string, cwd = process.cwd()): string {
  if (manifestPath) {
    const abs = path.resolve(cwd, manifestPath);
    if (!fs.existsSync(abs)) {
      throw new Error(`Manifest file not found: ${abs}`);
    }
    return abs;
  }

  for (const rel of DEFAULT_MANIFEST_CANDIDATES) {
    const candidate = path.resolve(cwd, rel);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `No parity manifest found. Tried: ${DEFAULT_MANIFEST_CANDIDATES.join(", ")}. Run "parity-check init" to create one.`
  );
}

export function loadManifest(options: LoadManifestOptions = {}): LoadedManifest {
  const cwd = options.cwd ?? process.cwd();
  const absPath = resolveManifestPath(options.manifestPath, cwd);
  const rawContent = fs.readFileSync(absPath, "utf8");

  let parsed: unknown;
  if (absPath.endsWith(".json")) {
    parsed = JSON.parse(rawContent);
  } else {
    parsed = YAML.parse(rawContent);
  }

  const result = manifestSchema.safeParse(parsed);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid parity manifest (${absPath}):\n${issues}`);
  }

  const manifest: ParityManifest = result.data;

  // Ensure unique journey IDs
  const seenIds = new Set<string>();
  for (const j of manifest.journeys) {
    if (seenIds.has(j.id)) {
      throw new Error(`Duplicate journey id "${j.id}" in manifest ${absPath}`);
    }
    seenIds.add(j.id);
  }

  const envBaseUrl = process.env.PARITY_BASE_URL;
  if (options.baseUrlOverride) {
    manifest.baseUrl = options.baseUrlOverride;
  } else if (envBaseUrl) {
    manifest.baseUrl = envBaseUrl;
  }

  if (options.artifactsDirOverride) {
    manifest.artifactsDir = options.artifactsDirOverride;
  } else if (process.env.PARITY_ARTIFACTS_DIR) {
    manifest.artifactsDir = process.env.PARITY_ARTIFACTS_DIR;
  }

  return {
    manifest,
    manifestPath: absPath,
    baseDir: cwd,
  };
}
