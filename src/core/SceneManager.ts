import type { Scene } from "@babylonjs/core";
import type { BaseScene } from "../scenes/BaseScene";
import type { AssetManager } from "./AssetManager";
import type { EventBus, SceneId } from "./EventBus";
import { GameConfig } from "./GameConfig";
import { Logger } from "../utils/Logger";

export type SceneFactory = () => BaseScene;

export class SceneManager {
  private readonly eventBus: EventBus;
  private readonly assets: AssetManager;
  private readonly registry = new Map<SceneId, SceneFactory>();

  private activeScene: BaseScene | null = null;
  private transitioning = false;
  private disposed = false;
  private transitionToken = 0;
  private transitionCount = 0;
  private pendingTargetId: SceneId | null = null;

  constructor(eventBus: EventBus, assets: AssetManager) {
    this.eventBus = eventBus;
    this.assets = assets;
  }

  public register(id: SceneId, factory: SceneFactory): void {
    this.registry.set(id, factory);
  }

  public async transitionTo(targetId: SceneId): Promise<void> {
    if (this.disposed) {
      Logger.warn("SceneManager", `Ignoring transition to "${targetId}": SceneManager is disposed.`);
      return;
    }

    if (this.transitioning) {
      this.pendingTargetId = targetId;
      Logger.debug("SceneManager", `Queued scene transition to "${targetId}" after active transition finishes.`);
      return;
    }

    const factory = this.registry.get(targetId);
    if (!factory) {
      throw new Error(`Scene "${targetId}" is not registered in SceneManager.`);
    }

    this.transitioning = true;
    this.pendingTargetId = null;
    const token = ++this.transitionToken;
    const previousId = this.activeScene?.id ?? null;

    let nextScene: BaseScene | null = null;

    try {
      this.eventBus.emit("scene:transitionStart", { from: previousId, to: targetId });
      Logger.info("SceneManager", `Transitioning scene: ${previousId ?? "none"} -> ${targetId}`);

      if (this.activeScene) {
        const outgoing = this.activeScene;
        const outgoingBabylonScene = outgoing.getBabylonScene();
        this.activeScene = null;
        this.safeTeardownScene(outgoing, outgoingBabylonScene);
      }

      if (this.disposed || token !== this.transitionToken) {
        return;
      }

      nextScene = factory();
      await this.runWithTimeout(
        async () => {
          if (!nextScene) return;
          await nextScene.initialize();
          if (this.disposed || token !== this.transitionToken || nextScene.isDisposed()) {
            return;
          }
          await nextScene.load();
        },
        GameConfig.scene.transitionTimeoutMs,
        `Scene "${targetId}" initialization/load timed out.`
      );

      if (this.disposed || token !== this.transitionToken || nextScene.isDisposed()) {
        this.safeTeardownScene(nextScene, nextScene.getBabylonScene());
        return;
      }

      this.activeScene = nextScene;
      this.activeScene.onActivate();
      this.transitionCount++;

      this.eventBus.emit("scene:transitionComplete", {
        sceneId: targetId,
        transitionCount: this.transitionCount,
      });
      Logger.info("SceneManager", `Scene "${targetId}" active (transition #${this.transitionCount}).`);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      Logger.error("SceneManager", `Scene transition to "${targetId}" failed: ${reason}`, err);

      if (nextScene) {
        this.safeTeardownScene(nextScene, nextScene.getBabylonScene());
      }

      this.eventBus.emit("scene:transitionFailed", {
        from: previousId,
        to: targetId,
        reason,
      });
      this.eventBus.emit("engine:error", {
        message: `Scene transition failed (${targetId}): ${reason}`,
      });
      throw err;
    } finally {
      this.transitioning = false;
      const queued = this.pendingTargetId;
      this.pendingTargetId = null;
      if (queued && !this.disposed) {
        void this.transitionTo(queued).catch((err) => {
          Logger.error("SceneManager", `Queued transition to "${queued}" failed.`, err);
        });
      }
    }
  }

  public fixedUpdate(fixedDeltaSec: number): void {
    if (!this.transitioning && !this.disposed && this.activeScene && !this.activeScene.isDisposed()) {
      this.activeScene.fixedUpdate(fixedDeltaSec);
    }
  }

  public update(deltaSec: number): void {
    if (!this.transitioning && !this.disposed && this.activeScene && !this.activeScene.isDisposed()) {
      this.activeScene.update(deltaSec);
    }
  }

  public render(): void {
    if (!this.transitioning && !this.disposed && this.activeScene && !this.activeScene.isDisposed()) {
      const babylonScene = this.activeScene.getBabylonScene();
      if (babylonScene && !babylonScene.isDisposed && babylonScene.activeCamera) {
        babylonScene.render();
      }
    }
  }

  public getActiveScene(): BaseScene | null {
    return this.activeScene;
  }

  public getActiveSceneId(): SceneId | null {
    return this.activeScene?.id ?? null;
  }

  public getActiveBabylonScene(): Scene | null {
    return this.activeScene?.getBabylonScene() ?? null;
  }

  public getTransitionCount(): number {
    return this.transitionCount;
  }

  public isTransitioning(): boolean {
    return this.transitioning;
  }

  public dispose(): void {
    this.disposed = true;
    this.transitionToken++;
    this.pendingTargetId = null;
    if (this.activeScene) {
      const outgoing = this.activeScene;
      this.activeScene = null;
      this.safeTeardownScene(outgoing, outgoing.getBabylonScene());
    }
    this.registry.clear();
  }

  private safeTeardownScene(scene: BaseScene, babylonScene: Scene | null): void {
    try {
      scene.onDeactivate();
    } catch (err) {
      Logger.warn("SceneManager", `Error in onDeactivate() for scene "${scene.id}".`, err);
    }
    try {
      scene.dispose();
    } catch (err) {
      Logger.warn("SceneManager", `Error in dispose() for scene "${scene.id}".`, err);
    }
    if (babylonScene) {
      this.assets.disposeForScene(babylonScene);
    }
  }

  private runWithTimeout<T>(
    work: () => Promise<T>,
    timeoutMs: number,
    timeoutMessage: string
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        reject(new Error(timeoutMessage));
      }, timeoutMs);

      work()
        .then((res) => {
          window.clearTimeout(timer);
          resolve(res);
        })
        .catch((err) => {
          window.clearTimeout(timer);
          reject(err);
        });
    });
  }
}
