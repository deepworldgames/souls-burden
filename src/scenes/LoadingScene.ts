import type { CoreEngine } from "../core/Engine";
import type { SceneId } from "../core/EventBus";
import { Logger } from "../utils/Logger";
import { BaseScene } from "./BaseScene";

export class LoadingScene extends BaseScene {
  private readonly targetSceneId: SceneId;
  private transitionTimer = 0;
  private transitioned = false;

  constructor(id: SceneId, core: CoreEngine, targetSceneId: SceneId = "arena") {
    super(id, core);
    this.targetSceneId = targetSceneId;
  }

  public async initialize(): Promise<void> {
    this.core.eventBus.emit("scene:loadingProgress", {
      progress: 0.6,
      status: "Preparing physics world & PBR arena shaders...",
    });
  }

  public async load(): Promise<void> {
    this.core.physics.createWorld({ x: 0, y: -9.81, z: 0 });

    const steps: Array<{ progress: number; status: string }> = [
      { progress: 0.72, status: "Applying capability-checked graphics profile..." },
      { progress: 0.86, status: "Loading arena terrain & atmospheric sky..." },
      { progress: 0.96, status: `Mounting ${this.targetSceneId === "arena" ? "PvP Arena" : this.targetSceneId === "rig-test" ? "Rig Test" : this.targetSceneId === "morph-test" ? "Morph Test" : this.targetSceneId === "locomotion-test" ? "Locomotion Lab" : "Tech Test"} scene...` },
    ];

    for (const step of steps) {
      if (this.disposed) return;
      this.core.eventBus.emit("scene:loadingProgress", step);
      await this.sleepCancellable(35);
    }

    if (!this.disposed) {
      Logger.info("LoadingScene", `Staged loading sequence complete (target=${this.targetSceneId}).`);
    }
  }

  public onActivate(): void {
    this.transitionTimer = 0;
    this.transitioned = false;
  }

  public fixedUpdate(_fixedDeltaSec: number): void {}

  public update(deltaSec: number): void {
    if (this.transitioned || this.disposed) return;
    this.transitionTimer += deltaSec;
    if (this.transitionTimer >= 0.06) {
      this.transitioned = true;
      const stageName = this.targetSceneId === "arena" ? "SCENE_ARENA" : this.targetSceneId === "rig-test" ? "SCENE_RIG_TEST" : this.targetSceneId === "morph-test" ? "SCENE_MORPH_TEST" : this.targetSceneId === "locomotion-test" ? "SCENE_LOCOMOTION_TEST" : "SCENE_TEST";
      this.core.eventBus.emit("scene:loadingProgress", {
        progress: 1.0,
        status: `Launching ${this.targetSceneId === "arena" ? "ArenaScene" : this.targetSceneId === "rig-test" ? "RigTestScene" : this.targetSceneId === "morph-test" ? "MorphTestScene" : this.targetSceneId === "locomotion-test" ? "LocomotionTestScene" : "TestScene"}...`,
      });
      this.core.diagnostics.passStage("SCENE_LOADING");
      this.core.diagnostics.beginStage(stageName, `Building ${this.targetSceneId} scene`);
      void this.core.scenes
        .transitionTo(this.targetSceneId)
        .then(() => {
          this.core.diagnostics.passStage(stageName, `${this.targetSceneId} active`);
        })
        .catch((err) => {
          this.core.reportFatalBootFailure(stageName, err);
        });
    }
  }

  public onDeactivate(): void {
    this.abortController.abort();
  }

  public override dispose(): void {
    super.dispose();
    this.scene = null;
  }
}
