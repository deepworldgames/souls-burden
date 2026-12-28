import {
  Camera,
  DefaultRenderingPipeline,
  ImageProcessingConfiguration,
  Scene,
  SSAO2RenderingPipeline,
} from "@babylonjs/core";
import { Logger } from "../utils/Logger";
import type { GraphicsConfig } from "./GraphicsSettings";
import type { RenderCapabilities } from "./RenderCapabilities";

export class PostProcessingManager {
  private capabilities: RenderCapabilities;
  private scene: Scene | null = null;
  private camera: Camera | null = null;
  private lastConfig: GraphicsConfig | null = null;

  private defaultPipeline: DefaultRenderingPipeline | null = null;
  private ssaoPipeline: SSAO2RenderingPipeline | null = null;

  constructor(capabilities: RenderCapabilities) {
    this.capabilities = capabilities;
  }

  public updateCapabilities(nextCapabilities: RenderCapabilities): void {
    this.capabilities = nextCapabilities;
  }

  public attach(scene: Scene, camera: Camera, config: GraphicsConfig): void {
    this.dispose();
    this.scene = scene;
    this.camera = camera;
    this.applyConfig(config);
  }

  public rebuild(): void {
    if (this.lastConfig && this.scene && this.camera && !this.scene.isDisposed) {
      this.applyConfig(this.lastConfig);
    }
  }

  public applyConfig(config: GraphicsConfig): void {
    this.lastConfig = { ...config };
    if (!this.scene || !this.camera || this.scene.isDisposed) {
      return;
    }

    this.disposePipelinesOnly();

    if (!config.postProcessing) {
      this.scene.imageProcessingConfiguration.toneMappingEnabled = true;
      this.scene.imageProcessingConfiguration.toneMappingType =
        ImageProcessingConfiguration.TONEMAPPING_ACES;
      this.scene.imageProcessingConfiguration.exposure = 1.05;
      return;
    }

    try {
      const hdrSupported =
        this.capabilities.supportsHalfFloatTextures || this.capabilities.supportsFloatTextures;
      const pipeline = new DefaultRenderingPipeline(
        "sb-default-pipeline",
        hdrSupported,
        this.scene,
        [this.camera]
      );

      if (config.antiAliasing === "msaa4x") {
        pipeline.samples = Math.min(4, this.capabilities.maxMsaaSamples);
        pipeline.fxaaEnabled = false;
      } else if (config.antiAliasing === "msaa2x") {
        pipeline.samples = Math.min(2, this.capabilities.maxMsaaSamples);
        pipeline.fxaaEnabled = false;
      } else if (config.antiAliasing === "fxaa") {
        pipeline.samples = 1;
        pipeline.fxaaEnabled = true;
      } else {
        pipeline.samples = 1;
        pipeline.fxaaEnabled = false;
      }

      pipeline.bloomEnabled = config.bloom;
      if (config.bloom) {
        pipeline.bloomThreshold = 0.82;
        pipeline.bloomWeight = 0.28;
        pipeline.bloomKernel = 48;
        pipeline.bloomScale = 0.5;
      }

      pipeline.imageProcessingEnabled = true;
      pipeline.imageProcessing.toneMappingEnabled = true;
      pipeline.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
      pipeline.imageProcessing.exposure = 1.08;
      pipeline.imageProcessing.contrast = 1.14;
      pipeline.imageProcessing.vignetteEnabled = true;
      pipeline.imageProcessing.vignetteWeight = 1.32;
      pipeline.imageProcessing.vignetteStretch = 0.5;

      this.defaultPipeline = pipeline;
    } catch (err) {
      Logger.warn(
        "PostProcessing",
        "Failed to initialize DefaultRenderingPipeline; continuing without it.",
        err
      );
    }

    if (
      config.ambientOcclusion !== "off" &&
      this.capabilities.supportsSSAO2 &&
      SSAO2RenderingPipeline.IsSupported
    ) {
      try {
        const isHigh = config.ambientOcclusion === "high";
        const ratio = isHigh
          ? { ssaoRatio: 0.75, blurRatio: 1.0 }
          : { ssaoRatio: 0.5, blurRatio: 0.5 };

        const ssao = new SSAO2RenderingPipeline(
          "sb-ssao2-pipeline",
          this.scene,
          ratio,
          [this.camera],
          false
        );
        ssao.radius = isHigh ? 1.8 : 1.4;
        ssao.totalStrength = isHigh ? 1.15 : 0.85;
        ssao.expensiveBlur = isHigh;
        ssao.samples = isHigh ? 16 : 8;
        ssao.maxZ = Math.min(config.viewDistance, 250);
        this.ssaoPipeline = ssao;
      } catch (err) {
        Logger.warn("PostProcessing", "SSAO2 initialization failed; safely disabled.", err);
        this.ssaoPipeline = null;
      }
    }
  }

  private disposePipelinesOnly(): void {
    if (this.ssaoPipeline) {
      try {
        this.ssaoPipeline.dispose(true);
      } catch (err) {
        Logger.warn("PostProcessing", "Error disposing SSAO2 pipeline.", err);
      }
      this.ssaoPipeline = null;
    }
    if (this.defaultPipeline) {
      try {
        this.defaultPipeline.dispose();
      } catch (err) {
        Logger.warn("PostProcessing", "Error disposing DefaultRenderingPipeline.", err);
      }
      this.defaultPipeline = null;
    }
  }

  public dispose(): void {
    this.disposePipelinesOnly();
    this.scene = null;
    this.camera = null;
    this.lastConfig = null;
  }
}
