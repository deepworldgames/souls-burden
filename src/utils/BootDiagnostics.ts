import { Logger } from "./Logger";

export type BootStageStatus = "started" | "ok" | "warn" | "failed";

export interface BootStageRecord {
  readonly stage: string;
  readonly status: BootStageStatus;
  readonly elapsedMs: number;
  readonly note?: string;
}

/**
 * Lightweight startup stage tracer that pinpoints the exact stage, backend
 * state, and runtime URL context if engine initialization fails on desktop,
 * mobile, or GitHub Pages. Never suppresses or alters thrown errors.
 */
export class BootDiagnostics {
  private readonly startedAtMs = performance.now();
  private readonly records: BootStageRecord[] = [];
  private currentStage = "BOOTSTRAP";

  public beginStage(stage: string, note?: string): void {
    this.currentStage = stage;
    this.push(stage, "started", note);
  }

  public passStage(stage: string, note?: string): void {
    this.push(stage, "ok", note);
  }

  public warnStage(stage: string, note: string): void {
    this.push(stage, "warn", note);
  }

  public failStage(stage: string, error: unknown): void {
    this.currentStage = stage;
    const msg = error instanceof Error ? error.message : String(error);
    this.push(stage, "failed", msg);
  }

  public getCurrentStage(): string {
    return this.currentStage;
  }

  public getRecords(): readonly BootStageRecord[] {
    return this.records;
  }

  public formatFailureReport(error: unknown, failedStageOverride?: string): {
    readonly headline: string;
    readonly details: string;
  } {
    const stage = failedStageOverride ?? this.currentStage;
    const errMsg = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error && error.stack ? error.stack : "";

    const envLines = [
      `Failed Stage : ${stage}`,
      `Base URL     : ${import.meta.env.BASE_URL || "/"}`,
      `Page URL     : ${typeof window !== "undefined" ? window.location.href : "n/a"}`,
      `Secure Ctx   : ${typeof window !== "undefined" ? String(window.isSecureContext) : "n/a"}`,
      `WebGPU API   : ${typeof navigator !== "undefined" && "gpu" in navigator ? "exposed" : "unavailable"}`,
      `User Agent   : ${typeof navigator !== "undefined" ? navigator.userAgent : "n/a"}`,
    ];

    const traceLines = this.records.map(
      (r) =>
        `  [${r.elapsedMs.toFixed(0).padStart(5, " ")}ms] ${r.status.toUpperCase().padEnd(7, " ")} ${r.stage}${
          r.note ? ` — ${r.note}` : ""
        }`
    );

    const sections = [
      envLines.join("\n"),
      "",
      "Initialization Trace:",
      traceLines.length > 0 ? traceLines.join("\n") : "  (no stages recorded)",
    ];

    if (stack) {
      sections.push("", "Stack Trace:", stack);
    }

    return {
      headline: `[${stage}] ${errMsg}`,
      details: sections.join("\n"),
    };
  }

  private push(stage: string, status: BootStageStatus, note?: string): void {
    const elapsedMs = performance.now() - this.startedAtMs;
    this.records.push({ stage, status, elapsedMs, note });
    const msg = note ? `${stage} (${status}): ${note}` : `${stage} (${status})`;
    if (status === "failed") {
      Logger.error("BootDiagnostics", msg);
    } else if (status === "warn") {
      Logger.warn("BootDiagnostics", msg);
    } else {
      Logger.debug("BootDiagnostics", msg);
    }
  }
}
