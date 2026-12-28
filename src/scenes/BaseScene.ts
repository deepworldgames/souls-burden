import type { Scene } from "@babylonjs/core";
import type { CoreEngine } from "../core/Engine";
import type { SceneId } from "../core/EventBus";

export abstract class BaseScene {
  public readonly id: SceneId;
  protected readonly core: CoreEngine;
  protected scene: Scene | null = null;
  protected disposed = false;
  protected readonly abortController = new AbortController();

  constructor(id: SceneId, core: CoreEngine) {
    this.id = id;
    this.core = core;
  }

  public abstract initialize(): Promise<void>;
  public abstract load(): Promise<void>;
  public abstract onActivate(): void;
  public abstract fixedUpdate(fixedDeltaSec: number): void;
  public abstract update(deltaSec: number): void;
  public abstract onDeactivate(): void;

  public dispose(): void {
    this.disposed = true;
    this.abortController.abort();
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public getBabylonScene(): Scene | null {
    return this.scene;
  }

  protected sleepCancellable(ms: number): Promise<void> {
    if (this.disposed || this.abortController.signal.aborted) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => {
        this.abortController.signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);

      const onAbort = () => {
        window.clearTimeout(timer);
        resolve();
      };

      this.abortController.signal.addEventListener("abort", onAbort, { once: true });
    });
  }
}
