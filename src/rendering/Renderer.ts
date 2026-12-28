import { AbstractEngine, Engine, WebGPUEngine } from "@babylonjs/core";
import { GameConfig } from "../core/GameConfig";
import type { EventBus } from "../core/EventBus";
import { Logger } from "../utils/Logger";
import {
  detectRenderCapabilities,
  type GraphicsBackend,
  type RenderCapabilities,
} from "./RenderCapabilities";

export interface RendererInitResult {
  readonly engine: AbstractEngine;
  readonly backend: GraphicsBackend;
  readonly capabilities: RenderCapabilities;
  readonly fallbackReason: string | null;
}

export class Renderer {
  private canvas: HTMLCanvasElement;
  private readonly eventBus: EventBus;

  private engine: AbstractEngine | null = null;
  private backend: GraphicsBackend = "WebGL2";
  private capabilities: RenderCapabilities | null = null;
  private fallbackReason: string | null = null;
  private currentRenderScale = 1.0;
  private lastKnownDpr = window.devicePixelRatio || 1;

  private isDisposing = false;
  private recovering = false;
  private recoveryAttempts = 0;
  private webglRestoreTimer: number | null = null;

  private resizeObserver: ResizeObserver | null = null;
  private readonly boundWindowResize: () => void;
  private readonly boundWebGLContextLost: (event: Event) => void;
  private readonly boundWebGLContextRestored: () => void;

  constructor(canvas: HTMLCanvasElement, eventBus: EventBus) {
    this.canvas = canvas;
    this.eventBus = eventBus;
    this.boundWindowResize = () => this.handleResize();

    this.boundWebGLContextLost = (event: Event) => {
      event.preventDefault();
      if (this.isDisposing) return;
      Logger.error("Renderer", "WebGL 2 context lost.");
      this.eventBus.emit("graphics:contextLost", {
        backend: "WebGL2",
        reason: "Browser WebGL 2 context lost.",
        recoverable: true,
      });

      this.clearWebglRestoreTimer();
      this.webglRestoreTimer = window.setTimeout(() => {
        if (!this.isDisposing && !this.recovering) {
          Logger.warn(
            "Renderer",
            "WebGL 2 did not auto-restore within timeout; triggering explicit engine recovery."
          );
          void this.attemptRecovery(true);
        }
      }, GameConfig.graphics.webglRestoreTimeoutMs);
    };

    this.boundWebGLContextRestored = () => {
      this.clearWebglRestoreTimer();
      if (this.isDisposing || !this.engine || !this.capabilities) return;
      Logger.info("Renderer", "WebGL 2 context restored by browser.");
      this.applyRenderScale(this.currentRenderScale);
      this.eventBus.emit("graphics:contextRestored", {
        backend: "WebGL2",
        capabilities: this.capabilities,
        rebuiltEngine: false,
      });
    };
  }

  public async initialize(forceWebGL2 = false): Promise<RendererInitResult> {
    this.isDisposing = false;
    let initializedEngine: AbstractEngine | null = null;
    let activeBackend: GraphicsBackend = "WebGL2";
    let fallbackReason: string | null = null;

    if (GameConfig.graphics.preferWebGPU && !forceWebGL2) {
      const webgpuAttempt = await this.tryInitializeWebGPU();
      if (webgpuAttempt.engine) {
        initializedEngine = webgpuAttempt.engine;
        activeBackend = "WebGPU";
      } else {
        fallbackReason = webgpuAttempt.reason;
        Logger.warn(
          "Renderer",
          `WebGPU unavailable or failed (${fallbackReason}). Falling back to WebGL 2.`
        );
        if (webgpuAttempt.touchedCanvas) {
          this.replaceCanvasElement();
        }
      }
    } else if (forceWebGL2) {
      fallbackReason = "WebGL 2 forced by graphics recovery policy";
    }

    if (!initializedEngine) {
      initializedEngine = this.initializeWebGL2();
      activeBackend = "WebGL2";
    }

    this.engine = initializedEngine;
    this.backend = activeBackend;
    this.fallbackReason = fallbackReason;
    this.capabilities = detectRenderCapabilities(initializedEngine, activeBackend);

    this.attachStabilityHandlers(initializedEngine, activeBackend);
    this.attachResizeHandlers();
    this.applyRenderScale(this.currentRenderScale);

    Logger.info(
      "Renderer",
      `Graphics backend active: ${this.backend} (${this.capabilities.rendererName})`
    );

    return {
      engine: initializedEngine,
      backend: activeBackend,
      capabilities: this.capabilities,
      fallbackReason,
    };
  }

  public async attemptRecovery(forceWebGL2 = false): Promise<RendererInitResult | null> {
    if (this.isDisposing || this.recovering) {
      return null;
    }

    if (this.recoveryAttempts >= GameConfig.graphics.maxRecoveryAttempts) {
      Logger.fatal(
        "Renderer",
        `Graphics recovery limit (${GameConfig.graphics.maxRecoveryAttempts}) reached.`
      );
      this.eventBus.emit("engine:error", {
        message: "Graphics recovery failed after maximum retries. Please reload the page.",
      });
      return null;
    }

    this.recovering = true;
    this.recoveryAttempts++;
    this.clearWebglRestoreTimer();

    const shouldForceWebGL2 = forceWebGL2 || this.backend === "WebGPU";
    Logger.warn(
      "Renderer",
      `Attempting graphics recovery #${this.recoveryAttempts} (forceWebGL2=${shouldForceWebGL2})...`
    );

    try {
      this.detachCanvasAndEngine(true);
      this.replaceCanvasElement();

      const result = await this.initialize(shouldForceWebGL2);
      Logger.info("Renderer", `Graphics recovery succeeded on ${result.backend}.`);

      this.eventBus.emit("graphics:contextRestored", {
        backend: result.backend,
        capabilities: result.capabilities,
        rebuiltEngine: true,
      });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      Logger.fatal("Renderer", `Graphics recovery #${this.recoveryAttempts} failed: ${msg}`, err);
      this.eventBus.emit("engine:error", {
        message: `Graphics recovery failed: ${msg}`,
      });
      return null;
    } finally {
      this.recovering = false;
    }
  }

  private async tryInitializeWebGPU(): Promise<{
    engine: WebGPUEngine | null;
    reason: string;
    touchedCanvas: boolean;
  }> {
    if (typeof navigator === "undefined" || !("gpu" in navigator)) {
      return {
        engine: null,
        reason: "navigator.gpu is not exposed by this browser",
        touchedCanvas: false,
      };
    }

    let wgpuEngine: WebGPUEngine | null = null;
    let touchedCanvas = false;

    try {
      const supported = await this.withTimeout(
        WebGPUEngine.IsSupportedAsync,
        GameConfig.graphics.webGPUInitTimeoutMs,
        "WebGPU support probe timed out"
      );

      if (!supported) {
        return {
          engine: null,
          reason: "WebGPUEngine.IsSupportedAsync returned false",
          touchedCanvas: false,
        };
      }

      touchedCanvas = true;
      wgpuEngine = new WebGPUEngine(this.canvas, {
        antialias: true,
        adaptToDeviceRatio: true,
        powerPreference: "high-performance",
        enableAllFeatures: false,
      });

      await this.withTimeout(
        wgpuEngine.initAsync(),
        GameConfig.graphics.webGPUInitTimeoutMs,
        "WebGPUEngine.initAsync() timed out"
      );

      return { engine: wgpuEngine, reason: "", touchedCanvas: true };
    } catch (err) {
      if (wgpuEngine && !wgpuEngine.isDisposed) {
        try {
          wgpuEngine.dispose();
        } catch {
          // Ignore cleanup errors on partially initialized engine.
        }
      }
      const message = err instanceof Error ? err.message : String(err);
      return {
        engine: null,
        reason: message || "WebGPU initialization error",
        touchedCanvas,
      };
    }
  }

  private initializeWebGL2(): Engine {
    let glEngine: Engine;
    try {
      glEngine = new Engine(
        this.canvas,
        true,
        {
          antialias: true,
          preserveDrawingBuffer: false,
          stencil: true,
          powerPreference: "high-performance",
          disableWebGL2Support: false,
          failIfMajorPerformanceCaveat: false,
        },
        true
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Fatal: Neither WebGPU nor WebGL 2 could be initialized (${msg}).`);
    }

    if (glEngine.webGLVersion < 2) {
      glEngine.dispose();
      throw new Error(
        `Fatal: WebGL 2 is required as minimum fallback, but browser provided WebGL ${glEngine.webGLVersion}.`
      );
    }

    return glEngine;
  }

  private replaceCanvasElement(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;

    this.canvas.removeEventListener("webglcontextlost", this.boundWebGLContextLost);
    this.canvas.removeEventListener("webglcontextrestored", this.boundWebGLContextRestored);
    this.resizeObserver?.disconnect();

    const fresh = document.createElement("canvas");
    fresh.id = this.canvas.id;
    fresh.className = this.canvas.className;
    fresh.tabIndex = this.canvas.tabIndex;

    parent.replaceChild(fresh, this.canvas);
    this.canvas = fresh;
    Logger.info("Renderer", "Replaced render <canvas> element with clean context surface.");
    this.eventBus.emit("graphics:canvasReplaced", { canvas: fresh });
  }

  private attachStabilityHandlers(engine: AbstractEngine, backend: GraphicsBackend): void {
    engine.onContextLostObservable.add(() => {
      if (this.isDisposing) return;
      Logger.error("Renderer", `${backend} graphics context/device lost (Babylon observable).`);
      this.eventBus.emit("graphics:contextLost", {
        backend,
        reason: `${backend} context lost reported by Babylon engine.`,
        recoverable: this.recoveryAttempts < GameConfig.graphics.maxRecoveryAttempts,
      });
    });

    engine.onContextRestoredObservable.add(() => {
      if (this.isDisposing || !this.capabilities) return;
      Logger.info("Renderer", `${backend} graphics context restored (Babylon observable).`);
      this.eventBus.emit("graphics:contextRestored", {
        backend,
        capabilities: this.capabilities,
        rebuiltEngine: false,
      });
    });

    if (backend === "WebGPU") {
      const device = (
        engine as unknown as {
          _device?: { lost?: Promise<{ reason?: string; message?: string }> };
        }
      )._device;

      if (device?.lost) {
        device.lost
          .then((info) => {
            if (this.isDisposing || info.reason === "destroyed") {
              return;
            }
            const reason = `WebGPU device lost (${info.reason ?? "unknown"}): ${
              info.message || "driver reset"
            }`;
            Logger.error("Renderer", reason);
            this.eventBus.emit("graphics:contextLost", {
              backend: "WebGPU",
              reason,
              recoverable: this.recoveryAttempts < GameConfig.graphics.maxRecoveryAttempts,
            });
            void this.attemptRecovery(true);
          })
          .catch((err) => {
            if (!this.isDisposing) {
              Logger.error("Renderer", "WebGPU device.lost promise rejected.", err);
            }
          });
      }
    } else {
      this.canvas.addEventListener("webglcontextlost", this.boundWebGLContextLost, false);
      this.canvas.addEventListener("webglcontextrestored", this.boundWebGLContextRestored, false);
    }
  }

  private attachResizeHandlers(): void {
    window.removeEventListener("resize", this.boundWindowResize);
    window.addEventListener("resize", this.boundWindowResize, { passive: true });
    this.resizeObserver?.disconnect();
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.canvas);
    }
  }

  private handleResize(): void {
    const currentDpr = window.devicePixelRatio || 1;
    if (Math.abs(currentDpr - this.lastKnownDpr) > 0.01) {
      this.lastKnownDpr = currentDpr;
      this.applyRenderScale(this.currentRenderScale);
      return;
    }
    this.resize();
  }

  public applyRenderScale(scale: number): void {
    this.currentRenderScale = Math.max(0.5, Math.min(scale, 1.25));
    if (!this.engine || this.engine.isDisposed || !this.capabilities) {
      return;
    }
    const maxDpr = this.capabilities.isMobile
      ? GameConfig.graphics.mobileMaxDpr
      : GameConfig.graphics.desktopMaxDpr;
    const effectiveDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.lastKnownDpr = window.devicePixelRatio || 1;

    const targetResolutionFactor = effectiveDpr * this.currentRenderScale;
    const hardwareScalingLevel = 1 / Math.max(0.5, targetResolutionFactor);

    this.engine.setHardwareScalingLevel(hardwareScalingLevel);
    this.engine.resize();
  }

  public resize(): void {
    if (this.engine && !this.engine.isDisposed) {
      this.engine.resize();
    }
  }

  public getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  public getEngine(): AbstractEngine {
    if (!this.engine) {
      throw new Error("Renderer.getEngine() called before initialize().");
    }
    return this.engine;
  }

  public getBackend(): GraphicsBackend {
    return this.backend;
  }

  public getCapabilities(): RenderCapabilities {
    if (!this.capabilities) {
      throw new Error("Renderer.getCapabilities() called before initialize().");
    }
    return this.capabilities;
  }

  public getFallbackReason(): string | null {
    return this.fallbackReason;
  }

  public getRenderScale(): number {
    return this.currentRenderScale;
  }

  public getRecoveryAttempts(): number {
    return this.recoveryAttempts;
  }

  public isWGSLSupported(): boolean {
    return this.capabilities?.supportsWGSL ?? false;
  }

  private clearWebglRestoreTimer(): void {
    if (this.webglRestoreTimer !== null) {
      window.clearTimeout(this.webglRestoreTimer);
      this.webglRestoreTimer = null;
    }
  }

  private detachCanvasAndEngine(disposeEngine: boolean): void {
    this.canvas.removeEventListener("webglcontextlost", this.boundWebGLContextLost);
    this.canvas.removeEventListener("webglcontextrestored", this.boundWebGLContextRestored);

    if (disposeEngine && this.engine && !this.engine.isDisposed) {
      this.isDisposing = true;
      try {
        this.engine.dispose();
      } catch (err) {
        Logger.warn("Renderer", "Error while disposing engine during recovery/shutdown.", err);
      }
      this.isDisposing = false;
    }
    this.engine = null;
  }

  private withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error(message)), timeoutMs);
      promise
        .then((val) => {
          window.clearTimeout(timer);
          resolve(val);
        })
        .catch((err) => {
          window.clearTimeout(timer);
          reject(err);
        });
    });
  }

  public dispose(): void {
    this.isDisposing = true;
    this.clearWebglRestoreTimer();
    window.removeEventListener("resize", this.boundWindowResize);
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this.detachCanvasAndEngine(true);
  }
}
