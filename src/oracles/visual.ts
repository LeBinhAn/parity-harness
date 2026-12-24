import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import type { VisualThresholds } from "../types.js";

export async function captureScreenshot(
  page: Page,
  outPath: string,
  config: VisualThresholds,
  options?: {
    fullPage?: boolean;
    extraMaskSelectors?: string[];
  }
): Promise<boolean> {
  if (!config.enabled) return false;

  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const allMaskSelectors = [
    ...config.maskSelectors,
    ...(options?.extraMaskSelectors ?? []),
  ];
  const maskLocators = allMaskSelectors.map((sel) => page.locator(sel));

  await page.screenshot({
    path: outPath,
    fullPage: options?.fullPage ?? config.fullPage,
    animations: "disabled",
    mask: maskLocators,
  });

  return true;
}

export interface VisualDiffResult {
  matched: boolean;
  diffPixels: number;
  totalPixels: number;
  diffRatio: number;
  dimensionMismatch?: {
    baseline: { width: number; height: number };
    candidate: { width: number; height: number };
  };
}

export function compareScreenshots(
  baselinePath: string,
  candidatePath: string,
  diffOutPath: string,
  config: VisualThresholds
): VisualDiffResult {
  const basePng = PNG.sync.read(fs.readFileSync(baselinePath));
  const candPng = PNG.sync.read(fs.readFileSync(candidatePath));

  if (basePng.width !== candPng.width || basePng.height !== candPng.height) {
    return {
      matched: false,
      diffPixels: -1,
      totalPixels: basePng.width * basePng.height,
      diffRatio: 1,
      dimensionMismatch: {
        baseline: { width: basePng.width, height: basePng.height },
        candidate: { width: candPng.width, height: candPng.height },
      },
    };
  }

  const { width, height } = basePng;
  const diffPng = new PNG({ width, height });
  const diffPixels = pixelmatch(
    basePng.data,
    candPng.data,
    diffPng.data,
    width,
    height,
    { threshold: config.pixelmatchThreshold }
  );

  const totalPixels = width * height;
  const diffRatio = totalPixels > 0 ? diffPixels / totalPixels : 0;
  const matched = diffRatio <= config.maxDiffPixelRatio;

  if (!matched) {
    fs.mkdirSync(path.dirname(diffOutPath), { recursive: true });
    fs.writeFileSync(diffOutPath, PNG.sync.write(diffPng));
  }

  return {
    matched,
    diffPixels,
    totalPixels,
    diffRatio,
  };
}
