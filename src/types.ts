export type StepAction =
  | {
      action: "goto";
      url: string;
      waitUntil?: "load" | "domcontentloaded" | "networkidle";
    }
  | {
      action: "click";
      selector: string;
      timeoutMs?: number;
    }
  | {
      action: "fill";
      selector: string;
      value: string;
    }
  | {
      action: "select";
      selector: string;
      value: string;
    }
  | {
      action: "press";
      selector?: string;
      key: string;
    }
  | {
      action: "waitForSelector";
      selector: string;
      state?: "visible" | "hidden" | "attached";
      timeoutMs?: number;
    }
  | {
      action: "waitForTimeout";
      ms: number;
    }
  | {
      action: "waitForNetworkIdle";
      timeoutMs?: number;
    }
  | {
      action: "assertVisible";
      selector: string;
      timeoutMs?: number;
    }
  | {
      action: "assertText";
      selector: string;
      contains: string;
      timeoutMs?: number;
    }
  | {
      action: "assertUrl";
      contains: string;
    }
  | {
      action: "checkpoint";
      name: string;
      rootSelector?: string;
      fullPage?: boolean;
      maskSelectors?: string[];
    };

export interface ServerConfig {
  command: string;
  healthcheckUrl?: string;
  timeoutMs: number;
  cwd?: string;
}

export interface BrowserConfig {
  viewport: {
    width: number;
    height: number;
  };
  locale: string;
  timezoneId: string;
  colorScheme: "light" | "dark" | "no-preference";
  storageState?: string;
  headless: boolean;
}

export interface VisualThresholds {
  enabled: boolean;
  maxDiffPixelRatio: number;
  pixelmatchThreshold: number;
  fullPage: boolean;
  maskSelectors: string[];
}

export interface AriaThresholds {
  enabled: boolean;
  rootSelector: string;
  ignorePatterns: string[];
}

export interface ConsoleThresholds {
  enabled: boolean;
  failOnError: boolean;
  failOnPageError: boolean;
  failOnHydrationWarning: boolean;
  ignorePatterns: string[];
}

export interface NetworkThresholds {
  enabled: boolean;
  ignoreUrlPatterns: string[];
  trackedUrlPatterns: string[];
  failOnNew4xx5xx: boolean;
  checkJsonShape: boolean;
}

export interface ParityThresholds {
  visual: VisualThresholds;
  aria: AriaThresholds;
  console: ConsoleThresholds;
  network: NetworkThresholds;
}

export interface JourneySpec {
  id: string;
  name: string;
  description?: string;
  storageState?: string;
  maskSelectors?: string[];
  steps: StepAction[];
}

export interface AuthConfig {
  storageState: string;
  steps?: StepAction[];
  script?: string;
  autoRun: boolean;
}

export interface ParityManifest {
  version: "1";
  project: string;
  baseUrl: string;
  artifactsDir: string;
  server?: ServerConfig;
  auth?: AuthConfig;
  browser: BrowserConfig;
  thresholds: ParityThresholds;
  journeys: JourneySpec[];
}

// --- Oracle Capture Types ---

export interface ConsoleEventRecord {
  type: "console.error" | "pageerror" | "hydration";
  text: string;
  location?: string;
}

export type JsonShape =
  | "null"
  | "boolean"
  | "number"
  | "string"
  | "empty_array"
  | { arrayOf: JsonShape }
  | { object: Record<string, JsonShape> };

export interface NetworkContractRecord {
  method: string;
  path: string;
  status: number;
  contentType: string;
  jsonShape?: JsonShape;
}

export interface CheckpointCapture {
  name: string;
  url: string;
  ariaSnapshot?: string;
  screenshotRelPath?: string;
}

export interface JourneyRunResult {
  journeyId: string;
  journeyName: string;
  status: "passed" | "step_failed";
  failedStepIndex?: number;
  failedStep?: StepAction;
  stepError?: string;
  durationMs: number;
  finalUrl: string;
  consoleEvents: ConsoleEventRecord[];
  networkContracts: NetworkContractRecord[];
  checkpoints: CheckpointCapture[];
  traceRelPath?: string;
}

export interface RunSummaryArtifact {
  mode: "baseline" | "candidate";
  project: string;
  recordedAt: string;
  baseUrl: string;
  gitRef?: string;
  journeys: JourneyRunResult[];
}

// --- Guardrail & Diff Types ---

export interface BaselineLock {
  schemaVersion: "1";
  lockedAt: string;
  gitRef?: string;
  manifestIntegritySha256: string;
  baselineFilesSha256: Record<string, string>;
}

export type DriftCategory =
  | "STEP_FAILED"
  | "CONSOLE_ERROR"
  | "API_CONTRACT_DRIFT"
  | "ARIA_DRIFT"
  | "VISUAL_DRIFT"
  | "MISSING_BASELINE";

export interface DriftIssue {
  category: DriftCategory;
  checkpoint?: string;
  message: string;
  expected?: unknown;
  actual?: unknown;
  diffImageRelPath?: string;
}

export interface JourneyParityResult {
  journeyId: string;
  journeyName: string;
  passed: boolean;
  issues: DriftIssue[];
  failurePackDir?: string;
}

export interface VerificationReport {
  project: string;
  verifiedAt: string;
  passed: boolean;
  guardrailStatus: "ok" | "violation";
  guardrailReason?: string;
  summary: {
    totalJourneys: number;
    passedJourneys: number;
    failedJourneys: number;
  };
  results: JourneyParityResult[];
}
