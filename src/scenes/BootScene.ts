import { ShaderLibrary, VALIDATION_BEACON_SHADER } from "../rendering/ShaderLibrary";
import { Logger } from "../utils/Logger";
import { BaseScene } from "./BaseScene";

export class BootScene extends BaseScene {
  private routed = false;

  public async initialize(): Promise<void> {
    this.core.eventBus.emit("scene:loadingProgress", {
      progress: 0.15,
      status: "Booting Soul's Burden core engine...",
    });
  }

  public async load(): Promise<void> {
    const caps = this.core.renderer.getCapabilities();
    Logger.info(
      "BootScene",
      `Verified backend=${caps.backend}, tier=${caps.estimatedTier}, maxTex=${caps.maxTextureSize}, WGSL=${caps.supportsWGSL}`
    );

    const shaderCheck = ShaderLibrary.register(VALIDATION_BEACON_SHADER);
    if (!shaderCheck.wgslValid || !shaderCheck.glslValid) {
      Logger.warn("BootScene", "Dual-backend shader pre-validation reported issues.", shaderCheck);
    }

    if (!this.core.physics.isReady()) {
      this.core.diagnostics.beginStage("PHYSICS_WASM_INIT", "Loading Rapier3D WASM");
      this.core.eventBus.emit("scene:loadingProgress", {
        progress: 0.35,
        status: "Initializing Rapier3D physics runtime...",
      });
      await this.core.physics.initialize();
      this.core.diagnostics.passStage("PHYSICS_WASM_INIT", "Rapier3D ready");
    }

    if (this.disposed) return;

    this.core.eventBus.emit("scene:loadingProgress", {
      progress: 0.5,
      status: "Core services verified. Entering loading pipeline...",
    });
  }

  public onActivate(): void {
    if (this.routed || this.disposed) return;
    this.routed = true;
    this.core.diagnostics.passStage("SCENE_BOOT");
    queueMicrotask(() => {
      if (!this.disposed) {
        this.core.diagnostics.beginStage("SCENE_LOADING");
        void this.core.scenes.transitionTo("loading").catch((err) => {
          this.core.reportFatalBootFailure("SCENE_LOADING", err);
        });
      }
    });
  }

  public fixedUpdate(_fixedDeltaSec: number): void {}

  public update(_deltaSec: number): void {}

  public onDeactivate(): void {
    this.abortController.abort();
  }

  public override dispose(): void {
    super.dispose();
    this.scene = null;
  }
}
