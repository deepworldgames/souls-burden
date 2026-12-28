import { AudioManager } from "../audio/AudioManager";
import { InputManager } from "../input/InputManager";
import {
  LocalOfflineNetworkService,
  type INetworkService,
} from "../networking/NetworkInterface";
import { PhysicsManager } from "../physics/PhysicsManager";
import { PostProcessingManager } from "../rendering/PostProcessingManager";
import { QualityManager } from "../rendering/QualityManager";
import { Renderer } from "../rendering/Renderer";
import { ArenaScene } from "../scenes/ArenaScene";
import { BootScene } from "../scenes/BootScene";
import { LoadingScene } from "../scenes/LoadingScene";
import { LocomotionTestScene } from "../scenes/LocomotionTestScene";
import { MorphTestScene } from "../scenes/MorphTestScene";
import { RigTestScene } from "../scenes/RigTestScene";
import { TestScene } from "../scenes/TestScene";
import { HUDManager } from "../ui/HUDManager";
import { MobileControls } from "../ui/MobileControls";
import { BootDiagnostics } from "../utils/BootDiagnostics";
import { Logger } from "../utils/Logger";
import { PerformanceMonitor } from "../utils/PerformanceMonitor";
import { AssetManager } from "./AssetManager";
import { EventBus, type SceneId } from "./EventBus";
import { GameLoop } from "./GameLoop";
import { SceneManager } from "./SceneManager";

export interface EngineMountElements {
  readonly canvas: HTMLCanvasElement;
  readonly hudRoot: HTMLElement;
  readonly mobileControlsRoot: HTMLElement;
}

export class CoreEngine {
  public readonly diagnostics: BootDiagnostics;
  public readonly eventBus: EventBus;
  public readonly renderer: Renderer;
  public readonly assets: AssetManager;
  public readonly physics: PhysicsManager;
  public readonly audio: AudioManager;
  public readonly scenes: SceneManager;
  public readonly performance: PerformanceMonitor;
  public readonly network: INetworkService;

  public quality!: QualityManager;
  public postProcessing!: PostProcessingManager;
  public input!: InputManager;
  public hud!: HUDManager;
  public mobileControls!: MobileControls;
  public loop!: GameLoop;

  private readonly elements: EngineMountElements;
  private initialized = false;
  private nextLoadingTarget: SceneId = CoreEngine.resolveInitialSceneTarget();
  private readonly unsubscribers: Array<() => void> = [];

  private static resolveInitialSceneTarget(): SceneId {
    if (typeof window === "undefined") return "arena";
    const param = new URLSearchParams(window.location.search).get("scene");
    if (param === "locomotion-test" || param === "morph-test" || param === "rig-test" || param === "test" || param === "arena") return param;
    return "arena";
  }

  constructor(elements: EngineMountElements) {
    this.elements = elements;
    this.diagnostics = new BootDiagnostics();
    this.eventBus = new EventBus();
    this.renderer = new Renderer(elements.canvas, this.eventBus);
    this.assets = new AssetManager();
    this.physics = new PhysicsManager();
    this.audio = new AudioManager();
    this.scenes = new SceneManager(this.eventBus, this.assets);
    this.performance = new PerformanceMonitor();
    this.network = new LocalOfflineNetworkService();
  }

  public async initialize(): Promise<void> {
    if (this.initialized) return;

    this.diagnostics.beginStage("RENDERER_INIT", "Probing WebGPU with WebGL 2 fallback");
    const renderInit = await this.renderer.initialize();
    const caps = renderInit.capabilities;
    if (renderInit.fallbackReason) {
      this.diagnostics.warnStage("WEBGPU_FALLBACK", renderInit.fallbackReason);
    }
    this.diagnostics.passStage("RENDERER_INIT", `${renderInit.backend} (${caps.rendererName})`);

    this.diagnostics.beginStage("SUBSYSTEMS_INIT", "Quality, PostProcessing, Input, Audio, HUD");
    this.quality = new QualityManager(this.renderer, this.eventBus);
    this.postProcessing = new PostProcessingManager(caps);

    this.input = new InputManager(this.renderer.getCanvas(), this.eventBus, caps.isMobile);
    this.mobileControls = new MobileControls(
      this.elements.mobileControlsRoot,
      this.input.getTouchBridge()
    );
    this.mobileControls.setVisible(caps.isMobile);

    this.audio.initialize();

    this.hud = new HUDManager(this.elements.hudRoot, this.eventBus, {
      onSelectQuality: (profile) => {
        this.quality.setProfile(profile);
      },
      onUpdateCustomConfig: (key, value) => {
        this.quality.setCustomParameter(key, value);
      },
      onTogglePause: () => {
        if (this.loop.isUserPaused()) {
          this.loop.resume("user");
        } else {
          this.loop.pause("user");
        }
      },
      onReloadScene: () => {
        const current = this.scenes.getActiveSceneId();
        this.nextLoadingTarget = current === "test" || current === "rig-test" || current === "morph-test" || current === "locomotion-test" ? current : "arena";
        void this.scenes.transitionTo("loading");
      },
      onSwitchScene: () => {
        const current = this.scenes.getActiveSceneId();
        this.nextLoadingTarget = current === "arena" ? "test" : "arena";
        void this.scenes.transitionTo("loading");
      },
      onOpenRigTest: () => {
        const current = this.scenes.getActiveSceneId();
        this.nextLoadingTarget = current === "rig-test" ? "arena" : "rig-test";
        void this.scenes.transitionTo("loading");
      },
      onOpenMorphTest: () => {
        const current = this.scenes.getActiveSceneId();
        this.nextLoadingTarget = current === "morph-test" ? "arena" : "morph-test";
        void this.scenes.transitionTo("loading");
      },
      onOpenLocomotionTest: () => {
        const current = this.scenes.getActiveSceneId();
        this.nextLoadingTarget = current === "locomotion-test" ? "arena" : "locomotion-test";
        void this.scenes.transitionTo("loading");
      },
      onToggleCharDiagnostics: () => {
        const active = this.scenes.getActiveScene();
        if (active instanceof ArenaScene) {
          active.toggleCharacterDiagnostics();
        }
      },
      onToggleMobileControls: () => {
        this.mobileControls.setVisible(!this.mobileControls.isVisible());
      },
      onResetCamera: () => {
        const active = this.scenes.getActiveScene();
        if (active instanceof ArenaScene) {
          active.resetCamera();
        }
      },
      onSunElevationChange: (deg) => {
        const active = this.scenes.getActiveScene();
        if (active instanceof ArenaScene) {
          active.setSunElevation(deg);
        }
      },
      onSunAzimuthChange: (deg) => {
        const active = this.scenes.getActiveScene();
        if (active instanceof ArenaScene) {
          active.setSunAzimuth(deg);
        }
      },
      onCloudDensityChange: (density) => {
        const active = this.scenes.getActiveScene();
        if (active instanceof ArenaScene) {
          active.setCloudDensity(density);
        }
      },
      onCameraSpeedChange: (speed) => {
        const active = this.scenes.getActiveScene();
        if (active instanceof ArenaScene) {
          active.setCameraSpeed(speed);
        }
      },
    });

    this.hud.setCapabilitiesInfo(caps, renderInit.fallbackReason);
    const clamped = this.quality.getClampedResult();
    this.hud.syncQualityUI(this.quality.getProfile(), clamped.effective, clamped.clampedReasons);
    this.hud.setInputMode(this.input.getActiveMode());

    this.unsubscribers.push(
      this.eventBus.on("graphics:canvasReplaced", ({ canvas }) => {
        this.input?.rebindCanvas(canvas);
      }),
      this.eventBus.on("graphics:contextLost", () => {
        this.loop.pause("contextLoss");
      }),
      this.eventBus.on("graphics:contextRestored", ({ capabilities, rebuiltEngine }) => {
        this.postProcessing.updateCapabilities(capabilities);
        this.quality.rebindCapabilities(capabilities);

        if (rebuiltEngine) {
          const recoveredEngine = this.renderer.getEngine();
          this.loop.rebindEngine(recoveredEngine);
          const resumeTarget = this.scenes.getActiveSceneId() ?? "arena";
          this.nextLoadingTarget = resumeTarget === "test" || resumeTarget === "rig-test" || resumeTarget === "morph-test" || resumeTarget === "locomotion-test" ? resumeTarget : "arena";
          void this.scenes
            .transitionTo("loading")
            .then(() => {
              this.loop.resume("contextRestored");
            })
            .catch((err) => {
              Logger.fatal("CoreEngine", "Failed to reload active scene after graphics recovery.", err);
            });
        } else {
          this.postProcessing.rebuild();
          this.loop.resume("contextRestored");
        }
      }),
      this.eventBus.on("game:paused", () => {
        this.audio.suspend();
        this.input.clearTransientState();
      }),
      this.eventBus.on("game:resumed", () => {
        this.audio.resume();
      })
    );

    this.diagnostics.passStage(
      "SUBSYSTEMS_INIT",
      `profile=${this.quality.getProfile()}, input=${this.input.getActiveMode()}`
    );
    this.diagnostics.beginStage("SCENE_REGISTRY");
    this.scenes.register("boot", () => new BootScene("boot", this));
    this.scenes.register("loading", () => new LoadingScene("loading", this, this.nextLoadingTarget));
    this.scenes.register("arena", () => new ArenaScene("arena", this));
    this.scenes.register("test", () => new TestScene("test", this));
    this.scenes.register("rig-test", () => new RigTestScene("rig-test", this));
    this.scenes.register("morph-test", () => new MorphTestScene("morph-test", this));
    this.scenes.register("locomotion-test", () => new LocomotionTestScene("locomotion-test", this));

    this.loop = new GameLoop(renderInit.engine, this.eventBus, {
      onFixedUpdate: (fixedDeltaSec) => {
        this.scenes.fixedUpdate(fixedDeltaSec);
      },
      onUpdate: (deltaSec) => {
        this.input.update(deltaSec);
        if (this.input.isActionJustPressed("pause")) {
          if (this.loop.isUserPaused()) this.loop.resume("user");
          else this.loop.pause("user");
        }
        this.network.tick(deltaSec);
        this.scenes.update(deltaSec);
      },
      onRender: (deltaSec, interpolationAlpha) => {
        this.physics.interpolateVisuals(interpolationAlpha);
        this.scenes.render();
        this.performance.recordFrame(deltaSec);
        const snap = this.performance.getSnapshot(this.renderer.getEngine());
        this.hud.updateMetrics(snap, this.physics.getBodyCount());
      },
    });

    this.diagnostics.passStage("SCENE_REGISTRY", "boot, loading, arena, test, rig-test, morph-test, locomotion-test registered");
    this.initialized = true;
    Logger.info("CoreEngine", "All core engine subsystems initialized.");
  }

  public async start(): Promise<void> {
    if (!this.initialized) {
      await this.initialize();
    }
    this.diagnostics.beginStage("GAMELOOP_START");
    this.loop.start();
    this.diagnostics.passStage("GAMELOOP_START");
    this.diagnostics.beginStage("SCENE_BOOT");
    await this.scenes.transitionTo("boot");
  }

  public reportFatalBootFailure(stage: string, error: unknown): void {
    this.diagnostics.failStage(stage, error);
    const report = this.diagnostics.formatFailureReport(error, stage);
    Logger.fatal("CoreEngine", report.headline, error);
    HUDManager.showFatalError(report.headline, report.details);
  }

  public dispose(): void {
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;

    this.loop?.dispose();
    this.scenes.dispose();
    this.postProcessing?.dispose();
    this.performance.dispose();
    this.assets.disposeAll();
    this.physics.dispose();
    this.audio.dispose();
    this.network.dispose();
    this.mobileControls?.dispose();
    this.hud?.dispose();
    this.input?.dispose();
    this.renderer.dispose();
    this.eventBus.clear();
    this.initialized = false;
    Logger.info("CoreEngine", "CoreEngine disposed cleanly.");
  }
}
