import type { AbstractEngine, Scene } from "@babylonjs/core";
import { SceneInstrumentation } from "@babylonjs/core";

export interface PerformanceSnapshot {
  readonly fps: number;
  readonly smoothedFps: number;
  readonly frameTimeMs: number;
  readonly avgFrameTimeMs: number;
  readonly minFrameTimeMs: number;
  readonly maxFrameTimeMs: number;
  readonly activeMeshes: number;
  readonly drawCalls: number;
  readonly materialCount: number;
  readonly textureCount: number;
  readonly geometryCount: number;
  readonly heapUsedMb: number | null;
  readonly uptimeSec: number;
}

interface PerformanceMemoryLike {
  usedJSHeapSize: number;
}

export class PerformanceMonitor {
  private readonly sampleCapacity = 120;
  private readonly frameTimesMs = new Float32Array(120);
  private sampleIndex = 0;
  private sampleCount = 0;
  private lastFrameTimeMs = 16.67;
  private readonly startedAtMs = performance.now();

  private attachedScene: Scene | null = null;
  private instrumentation: SceneInstrumentation | null = null;

  public attachScene(scene: Scene | null): void {
    if (this.attachedScene === scene) {
      return;
    }
    this.detachScene();
    if (!scene || scene.isDisposed) {
      return;
    }
    this.attachedScene = scene;
    this.instrumentation = new SceneInstrumentation(scene);
    this.instrumentation.captureFrameTime = false;
    this.instrumentation.captureRenderTime = false;
    this.instrumentation.captureActiveMeshesEvaluationTime = false;
  }

  public detachScene(): void {
    if (this.instrumentation) {
      this.instrumentation.dispose();
      this.instrumentation = null;
    }
    this.attachedScene = null;
  }

  public recordFrame(deltaTimeSec: number): void {
    const ms = Math.max(0.1, deltaTimeSec * 1000);
    this.lastFrameTimeMs = ms;
    this.frameTimesMs[this.sampleIndex] = ms;
    this.sampleIndex = (this.sampleIndex + 1) % this.sampleCapacity;
    if (this.sampleCount < this.sampleCapacity) {
      this.sampleCount++;
    }
  }

  public getSnapshot(engine: AbstractEngine): PerformanceSnapshot {
    let sum = 0;
    let min = Number.POSITIVE_INFINITY;
    let max = 0;

    for (let i = 0; i < this.sampleCount; i++) {
      const value = this.frameTimesMs[i];
      sum += value;
      if (value < min) min = value;
      if (value > max) max = value;
    }

    const avgMs = this.sampleCount > 0 ? sum / this.sampleCount : this.lastFrameTimeMs;
    const clampedMin = this.sampleCount > 0 ? min : this.lastFrameTimeMs;
    const clampedMax = this.sampleCount > 0 ? max : this.lastFrameTimeMs;

    const instantFps = this.lastFrameTimeMs > 0 ? 1000 / this.lastFrameTimeMs : 0;
    const smoothedFps = avgMs > 0 ? 1000 / avgMs : 0;

    let activeMeshes = 0;
    let drawCalls = 0;
    let materialCount = 0;
    let textureCount = 0;
    let geometryCount = 0;

    if (this.attachedScene && !this.attachedScene.isDisposed) {
      activeMeshes = this.attachedScene.getActiveMeshes().length;
      materialCount = this.attachedScene.materials.length;
      textureCount = this.attachedScene.textures.length;
      geometryCount = this.attachedScene.getGeometries().length;
    }

    const drawCounter = this.instrumentation?.drawCallsCounter;
    if (drawCounter) {
      drawCalls = Math.round(drawCounter.current);
    } else if (this.sampleCount === 0) {
      const engineFps = engine.getFps();
      if (Number.isFinite(engineFps) && engineFps > 0) {
        return {
          fps: engineFps,
          smoothedFps: engineFps,
          frameTimeMs: 1000 / engineFps,
          avgFrameTimeMs: avgMs,
          minFrameTimeMs: clampedMin,
          maxFrameTimeMs: clampedMax,
          activeMeshes,
          drawCalls,
          materialCount,
          textureCount,
          geometryCount,
          heapUsedMb: this.readHeapUsedMb(),
          uptimeSec: (performance.now() - this.startedAtMs) / 1000,
        };
      }
    }

    return {
      fps: instantFps,
      smoothedFps,
      frameTimeMs: this.lastFrameTimeMs,
      avgFrameTimeMs: avgMs,
      minFrameTimeMs: clampedMin,
      maxFrameTimeMs: clampedMax,
      activeMeshes,
      drawCalls,
      materialCount,
      textureCount,
      geometryCount,
      heapUsedMb: this.readHeapUsedMb(),
      uptimeSec: (performance.now() - this.startedAtMs) / 1000,
    };
  }

  private readHeapUsedMb(): number | null {
    const perf = performance as Performance & { memory?: PerformanceMemoryLike };
    if (perf.memory && typeof perf.memory.usedJSHeapSize === "number") {
      return perf.memory.usedJSHeapSize / (1024 * 1024);
    }
    return null;
  }

  public dispose(): void {
    this.detachScene();
    this.frameTimesMs.fill(0);
    this.sampleCount = 0;
    this.sampleIndex = 0;
  }
}
