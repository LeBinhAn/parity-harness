import type { Page } from "playwright";
import type { ConsoleEventRecord, ConsoleThresholds } from "../types.js";

const HYDRATION_REGEX =
  /hydration failed|did not match|text content does not match|there was an error while hydrating|hydration mismatch/i;

export interface ConsoleOracle {
  getEvents(): ConsoleEventRecord[];
}

export function attachConsoleOracle(
  page: Page,
  config: ConsoleThresholds
): ConsoleOracle {
  const events: ConsoleEventRecord[] = [];
  if (!config.enabled) {
    return { getEvents: () => [] };
  }

  const ignoreRegexes = config.ignorePatterns.map((p) => new RegExp(p));
  const isIgnored = (text: string) => ignoreRegexes.some((r) => r.test(text));

  page.on("pageerror", (err) => {
    const text = err.message || String(err);
    if (isIgnored(text)) return;
    events.push({
      type: "pageerror",
      text,
    });
  });

  page.on("console", (msg) => {
    const msgType = msg.type();
    const text = msg.text();
    if (isIgnored(text)) return;

    const loc = msg.location();
    const location = loc.url ? `${loc.url}:${loc.lineNumber}` : undefined;

    if (config.failOnHydrationWarning && HYDRATION_REGEX.test(text)) {
      events.push({
        type: "hydration",
        text,
        location,
      });
      return;
    }

    if (msgType === "error") {
      events.push({
        type: "console.error",
        text,
        location,
      });
    }
  });

  return {
    getEvents: () => events,
  };
}
