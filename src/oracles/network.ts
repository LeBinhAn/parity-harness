import type { Page } from "playwright";
import type { JsonShape, NetworkContractRecord, NetworkThresholds } from "../types.js";

export function inferJsonShape(value: unknown, depth = 0): JsonShape {
  if (depth > 8) return "string";
  if (value === null) return "null";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return "number";
  if (typeof value === "string") return "string";

  if (Array.isArray(value)) {
    if (value.length === 0) return "empty_array";
    const sample = value.slice(0, 10);
    const firstShape = inferJsonShape(sample[0], depth + 1);
    if (
      typeof firstShape === "object" &&
      "object" in firstShape
    ) {
      const merged: Record<string, JsonShape> = { ...firstShape.object };
      for (let i = 1; i < sample.length; i++) {
        const next = inferJsonShape(sample[i], depth + 1);
        if (typeof next === "object" && "object" in next) {
          for (const [k, v] of Object.entries(next.object)) {
            if (!(k in merged)) {
              merged[k] = v;
            }
          }
        }
      }
      return { arrayOf: { object: sortKeys(merged) } };
    }
    return { arrayOf: firstShape };
  }

  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const shape: Record<string, JsonShape> = {};
    for (const key of Object.keys(obj).sort()) {
      shape[key] = inferJsonShape(obj[key], depth + 1);
    }
    return { object: shape };
  }

  return "string";
}

function sortKeys(obj: Record<string, JsonShape>): Record<string, JsonShape> {
  const sorted: Record<string, JsonShape> = {};
  for (const k of Object.keys(obj).sort()) {
    sorted[k] = obj[k];
  }
  return sorted;
}

function normalizeUrlPath(rawUrl: string, baseUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const base = new URL(baseUrl);
    const prefix = parsed.origin === base.origin ? "" : parsed.origin;
    const paramKeys = Array.from(new Set(parsed.searchParams.keys())).sort();
    const querySuffix = paramKeys.length > 0 ? `?${paramKeys.join("&")}` : "";
    return `${prefix}${parsed.pathname}${querySuffix}`;
  } catch {
    return rawUrl;
  }
}

export interface NetworkOracle {
  waitForPending(): Promise<void>;
  getContracts(): NetworkContractRecord[];
}

export function attachNetworkOracle(
  page: Page,
  baseUrl: string,
  config: NetworkThresholds
): NetworkOracle {
  if (!config.enabled) {
    return {
      waitForPending: async () => {},
      getContracts: () => [],
    };
  }

  const ignoreRegexes = config.ignoreUrlPatterns.map((p) => new RegExp(p));
  const trackedRegexes = config.trackedUrlPatterns.map((p) => new RegExp(p));

  const records = new Map<string, NetworkContractRecord>();
  const pending: Promise<void>[] = [];

  page.on("response", (response) => {
    const url = response.url();
    if (ignoreRegexes.some((r) => r.test(url))) return;
    if (trackedRegexes.length > 0 && !trackedRegexes.some((r) => r.test(url))) {
      return;
    }

    const req = response.request();
    const resourceType = req.resourceType();
    if (
      resourceType !== "fetch" &&
      resourceType !== "xhr" &&
      resourceType !== "document"
    ) {
      return;
    }

    const method = req.method();
    const normalizedPath = normalizeUrlPath(url, baseUrl);
    const status = response.status();
    const contentType = (response.headers()["content-type"] ?? "").split(";")[0].trim();

    const task = (async () => {
      let jsonShape: JsonShape | undefined;
      if (config.checkJsonShape && contentType.includes("application/json")) {
        try {
          const text = await response.text();
          if (text.trim().length > 0) {
            const parsed = JSON.parse(text);
            jsonShape = inferJsonShape(parsed);
          }
        } catch {
          // Ignore unreadable/aborted response bodies
        }
      }

      const key = `${method} ${normalizedPath}`;
      records.set(key, {
        method,
        path: normalizedPath,
        status,
        contentType,
        ...(jsonShape !== undefined ? { jsonShape } : {}),
      });
    })();

    pending.push(task);
  });

  return {
    waitForPending: async () => {
      await Promise.allSettled(pending);
    },
    getContracts: () =>
      Array.from(records.values()).sort((a, b) =>
        `${a.method} ${a.path}`.localeCompare(`${b.method} ${b.path}`)
      ),
  };
}
