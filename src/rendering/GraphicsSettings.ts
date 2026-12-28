import type { RenderCapabilities } from "./RenderCapabilities";

export type QualityProfile = "LOW" | "MEDIUM" | "HIGH" | "ULTRA" | "CUSTOM";
export type ShadowQuality = "off" | "low" | "medium" | "high" | "ultra";
export type TextureQuality = "low" | "medium" | "high" | "ultra";
export type AmbientOcclusionQuality = "off" | "low" | "high";
export type AntiAliasingMode = "none" | "fxaa" | "msaa2x" | "msaa4x";

export interface GraphicsConfig {
  renderScale: number;
  shadowQuality: ShadowQuality;
  textureQuality: TextureQuality;
  anisotropicFiltering: number;
  postProcessing: boolean;
  ambientOcclusion: AmbientOcclusionQuality;
  bloom: boolean;
  antiAliasing: AntiAliasingMode;
  particleDensity: number;
  viewDistance: number;
}

export interface ClampedGraphicsResult {
  readonly requested: GraphicsConfig;
  readonly effective: GraphicsConfig;
  readonly clampedReasons: readonly string[];
}

export const SHADOW_MAP_SIZE: Record<ShadowQuality, number> = {
  off: 0,
  low: 512,
  medium: 1024,
  high: 2048,
  ultra: 4096,
};

export const TEXTURE_MAX_SIZE: Record<TextureQuality, number> = {
  low: 512,
  medium: 1024,
  high: 2048,
  ultra: 4096,
};

export const QUALITY_PRESETS: Record<Exclude<QualityProfile, "CUSTOM">, GraphicsConfig> = {
  LOW: {
    renderScale: 0.7,
    shadowQuality: "off",
    textureQuality: "low",
    anisotropicFiltering: 1,
    postProcessing: false,
    ambientOcclusion: "off",
    bloom: false,
    antiAliasing: "none",
    particleDensity: 0.25,
    viewDistance: 120,
  },
  MEDIUM: {
    renderScale: 0.85,
    shadowQuality: "medium",
    textureQuality: "medium",
    anisotropicFiltering: 4,
    postProcessing: true,
    ambientOcclusion: "off",
    bloom: true,
    antiAliasing: "fxaa",
    particleDensity: 0.55,
    viewDistance: 220,
  },
  HIGH: {
    renderScale: 1.0,
    shadowQuality: "high",
    textureQuality: "high",
    anisotropicFiltering: 8,
    postProcessing: true,
    ambientOcclusion: "low",
    bloom: true,
    antiAliasing: "msaa2x",
    particleDensity: 0.8,
    viewDistance: 360,
  },
  ULTRA: {
    renderScale: 1.0,
    shadowQuality: "ultra",
    textureQuality: "ultra",
    anisotropicFiltering: 16,
    postProcessing: true,
    ambientOcclusion: "high",
    bloom: true,
    antiAliasing: "msaa4x",
    particleDensity: 1.0,
    viewDistance: 550,
  },
};

export function cloneGraphicsConfig(config: GraphicsConfig): GraphicsConfig {
  return { ...config };
}

/**
 * Capability-gates every graphics parameter so selecting HIGH/ULTRA on
 * constrained or mobile hardware never triggers unsupported features or crashes.
 */
export function clampGraphicsConfig(
  requested: GraphicsConfig,
  caps: RenderCapabilities
): ClampedGraphicsResult {
  const effective: GraphicsConfig = cloneGraphicsConfig(requested);
  const clampedReasons: string[] = [];

  // Render scale clamping (mobile thermal guard)
  const maxScale = caps.isMobile ? 1.0 : 1.25;
  if (effective.renderScale < 0.5 || effective.renderScale > maxScale) {
    effective.renderScale = Math.max(0.5, Math.min(effective.renderScale, maxScale));
    clampedReasons.push(`Render scale clamped to ${Math.round(effective.renderScale * 100)}%`);
  }

  // Shadows
  if (!caps.supportsShadows && effective.shadowQuality !== "off") {
    effective.shadowQuality = "off";
    clampedReasons.push("Shadows disabled (GPU lacks shadow map support)");
  } else {
    const requestedShadowSize = SHADOW_MAP_SIZE[effective.shadowQuality];
    if (requestedShadowSize > caps.maxTextureSize) {
      effective.shadowQuality = caps.maxTextureSize >= 2048 ? "high" : "medium";
      clampedReasons.push(`Shadow quality clamped to ${effective.shadowQuality} (max texture ${caps.maxTextureSize})`);
    }
    if (caps.isMobile && effective.shadowQuality === "ultra") {
      effective.shadowQuality = "high";
      clampedReasons.push("Shadow quality capped at high on mobile");
    }
  }

  // Texture quality
  if (TEXTURE_MAX_SIZE[effective.textureQuality] > caps.maxTextureSize) {
    effective.textureQuality = caps.maxTextureSize >= 2048 ? "high" : "medium";
    clampedReasons.push(`Texture quality clamped to ${effective.textureQuality}`);
  }

  // Anisotropic filtering
  if (effective.anisotropicFiltering > caps.maxAnisotropy) {
    effective.anisotropicFiltering = caps.maxAnisotropy;
    clampedReasons.push(`Anisotropy clamped to ${caps.maxAnisotropy}x`);
  }

  // Post-processing dependent features
  if (!effective.postProcessing) {
    effective.bloom = false;
    effective.ambientOcclusion = "off";
    if (effective.antiAliasing === "fxaa") {
      effective.antiAliasing = "none";
    }
  }

  // SSAO2 capability guard
  if (effective.ambientOcclusion !== "off") {
    if (!caps.supportsSSAO2) {
      effective.ambientOcclusion = "off";
      clampedReasons.push("Ambient Occlusion disabled (MRT/depth/float unsupported)");
    } else if (caps.isMobile && effective.ambientOcclusion === "high") {
      effective.ambientOcclusion = "low";
      clampedReasons.push("Ambient Occlusion capped at low on mobile");
    }
  }

  // MSAA sample guard
  if (effective.antiAliasing === "msaa4x" && caps.maxMsaaSamples < 4) {
    effective.antiAliasing = caps.maxMsaaSamples >= 2 ? "msaa2x" : "fxaa";
    clampedReasons.push(`Anti-aliasing downgraded to ${effective.antiAliasing}`);
  } else if (effective.antiAliasing === "msaa2x" && caps.maxMsaaSamples < 2) {
    effective.antiAliasing = effective.postProcessing ? "fxaa" : "none";
    clampedReasons.push(`Anti-aliasing downgraded to ${effective.antiAliasing}`);
  }

  // Particle density
  effective.particleDensity = Math.max(0.1, Math.min(effective.particleDensity, 1.0));
  effective.viewDistance = Math.max(60, Math.min(effective.viewDistance, 1000));

  return {
    requested: cloneGraphicsConfig(requested),
    effective,
    clampedReasons,
  };
}
