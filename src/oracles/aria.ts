import type { Page } from "playwright";
import type { AriaThresholds } from "../types.js";

export async function captureAriaSnapshot(
  page: Page,
  config: AriaThresholds,
  rootSelectorOverride?: string
): Promise<string | undefined> {
  if (!config.enabled) return undefined;

  const selector = rootSelectorOverride ?? config.rootSelector;
  const raw = await page.locator(selector).first().ariaSnapshot();

  if (config.ignorePatterns.length === 0) {
    return raw.trim();
  }

  const regexes = config.ignorePatterns.map((p) => new RegExp(p, "g"));
  const lines = raw
    .split("\n")
    .map((line) => {
      let normalized = line;
      for (const r of regexes) {
        normalized = normalized.replace(r, "<MASKED>");
      }
      return normalized;
    });

  return lines.join("\n").trim();
}

export interface AriaDiffResult {
  matched: boolean;
  diffLines: string[];
}

export function diffAriaSnapshots(
  baseline: string,
  candidate: string
): AriaDiffResult {
  if (baseline === candidate) {
    return { matched: true, diffLines: [] };
  }

  const baseLines = baseline.split("\n");
  const candLines = candidate.split("\n");
  const maxLen = Math.max(baseLines.length, candLines.length);
  const diffLines: string[] = [];

  for (let i = 0; i < maxLen; i++) {
    const b = baseLines[i];
    const c = candLines[i];
    if (b === c) continue;
    if (b !== undefined) diffLines.push(`L${i + 1} - ${b}`);
    if (c !== undefined) diffLines.push(`L${i + 1} + ${c}`);
    if (diffLines.length >= 40) {
      diffLines.push("... (diff truncated)");
      break;
    }
  }

  return { matched: false, diffLines };
}
