import type { AbstractEngine } from "@babylonjs/core";
import { GameConfig } from "./GameConfig";
import type { EventBus } from "./EventBus";
import { Logger } from "../utils/Logger";

export interface GameLoopCallbacks {
  onBeforeFrame?: (deltaSec: number) => void;
  onFixedUpdate: (fixedDeltaSec: number) => void;
  onUpdate: (deltaSec: number) => void;
  onRender: (deltaSec: number, interpolationAlpha: number) => void;
}

export class GameLoop {
  private engine: AbstractEngine;
  private readonly eventBus: EventBus;
  private readonly callbacks: GameLoopCallbacks;

  private running = false;
  private userPaused = false;
  private visibilityPaused = false;
  private contextLostPaused = false;
  private settingsPaused = false;

  private lastTimestampMs = 0;
  private accumulatorSec = 0;

  private readonly boundVisibilityChange: () => void;
  private readonly boundTick: () => void;

  constructor(engine: AbstractEngine, eventBus: EventBus, callbacks: GameLoopCallbacks) {
    this.engine = engine;
    this.eventBus = eventBus;
    this.callbacks = callbacks;

    this.boundVisibilityChange = () => this.handleVisibilityChange();
    this.boundTick = () => this.tick();
  }

  public start(): void {
    if (this.running) {
      Logger.warn("GameLoop", "start() ignored: loop is already running.");
      return;
    }

    this.running = true;
    this.lastTimestampMs = performance.now();
    this.accumulatorSec = 0;

    document.addEventListener("visibilitychange", this.boundVisibilityChange);
    this.engine.stopRenderLoop();
    this.engine.runRenderLoop(this.boundTick);
    Logger.info("GameLoop", "Centralized game loop started.");
  }

  public rebindEngine(nextEngine: AbstractEngine): void {
    if (!this.engine.isDisposed) {
      this.engine.stopRenderLoop(this.boundTick);
    }
    this.engine = nextEngine;
    this.lastTimestampMs = performance.now();
    this.accumulatorSec = 0;

    if (this.running && !this.engine.isDisposed) {
      this.engine.stopRenderLoop();
      this.engine.runRenderLoop(this.boundTick);
      Logger.info("GameLoop", "Rebound centralized game loop to recovered engine.");
    }
  }

  public stop(): void {
    if (!this.running) return;
    this.running = false;
    document.removeEventListener("visibilitychange", this.boundVisibilityChange);
    if (!this.engine.isDisposed) {
      this.engine.stopRenderLoop(this.boundTick);
    }
    Logger.info("GameLoop", "Centralized game loop stopped.");
  }

  public pause(reason: "user" | "visibility" | "contextLoss" | "settings" = "user"): void {
    const wasPaused = this.isPaused();
    if (reason === "user") this.userPaused = true;
    if (reason === "visibility") this.visibilityPaused = true;
    if (reason === "contextLoss") this.contextLostPaused = true;
    if (reason === "settings") this.settingsPaused = true;

    this.accumulatorSec = 0;
    if (!wasPaused && this.isPaused()) {
      this.eventBus.emit("game:paused", { reason });
      Logger.info("GameLoop", `Paused (${reason}).`);
    }
  }

  public resume(reason: "user" | "visibility" | "contextRestored" | "settings" = "user"): void {
    const wasPaused = this.isPaused();
    if (reason === "user") this.userPaused = false;
    if (reason === "visibility") this.visibilityPaused = false;
    if (reason === "contextRestored") this.contextLostPaused = false;
    if (reason === "settings") this.settingsPaused = false;

    if (wasPaused && !this.isPaused()) {
      this.lastTimestampMs = performance.now();
      this.accumulatorSec = 0;
      this.eventBus.emit("game:resumed", { reason });
      Logger.info("GameLoop", `Resumed (${reason}).`);
    }
  }

  public isPaused(): boolean {
    return this.userPaused || this.visibilityPaused || this.contextLostPaused || this.settingsPaused;
  }

  public isUserPaused(): boolean {
    return this.userPaused;
  }

  private handleVisibilityChange(): void {
    if (document.hidden) {
      this.pause("visibility");
    } else {
      this.resume("visibility");
    }
  }

  private tick(): void {
    if (!this.running || this.engine.isDisposed) {
      return;
    }

    const nowMs = performance.now();
    const rawDeltaSec = (nowMs - this.lastTimestampMs) / 1000;
    this.lastTimestampMs = nowMs;

    const deltaSec = Math.min(Math.max(rawDeltaSec, 0.0001), GameConfig.loop.maxDeltaTimeSec);
    const fixedStep = GameConfig.loop.fixedTimestepSec;

    this.callbacks.onBeforeFrame?.(deltaSec);

    if (!this.isPaused()) {
      this.accumulatorSec += deltaSec;
      let steps = 0;

      while (this.accumulatorSec >= fixedStep && steps < GameConfig.loop.maxFixedSubsteps) {
        this.callbacks.onFixedUpdate(fixedStep);
        this.accumulatorSec -= fixedStep;
        steps++;
      }

      if (steps >= GameConfig.loop.maxFixedSubsteps) {
        this.accumulatorSec = 0;
      }

      this.callbacks.onUpdate(deltaSec);
    }

    if (!this.visibilityPaused && !this.contextLostPaused) {
      const alpha = this.isPaused() ? 1 : Math.max(0, Math.min(1, this.accumulatorSec / fixedStep));
      this.callbacks.onRender(deltaSec, alpha);
    }
  }

  public dispose(): void {
    this.stop();
  }
}
