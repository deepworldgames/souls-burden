import type { AbstractEngine, Engine, WebGPUEngine } from "@babylonjs/core";
import { Logger } from "../utils/Logger";

export type GraphicsBackend = "WebGPU" | "WebGL2";
export type DeviceTier = "low" | "medium" | "high" | "ultra";

export interface RenderCapabilities {
  readonly backend: GraphicsBackend;
  readonly rendererName: string;
  readonly vendorName: string;
  readonly isMobile: boolean;
  readonly hasTouch: boolean;
  readonly devicePixelRatio: number;
  readonly hardwareConcurrency: number;
  readonly maxTextureSize: number;
  readonly maxAnisotropy: number;
  readonly maxMsaaSamples: number;
  readonly supportsFloatTextures: boolean;
  readonly supportsHalfFloatTextures: boolean;
  readonly supportsDepthTexture: boolean;
  readonly supportsMRT: boolean;
  readonly supportsSSAO2: boolean;
  readonly supportsShadows: boolean;
  readonly supportsWGSL: boolean;
  readonly supportsComputeShaders: boolean;
  readonly estimatedTier: DeviceTier;
}

export function detectRenderCapabilities(
  engine: AbstractEngine,
  backend: GraphicsBackend
): RenderCapabilities {
  const caps = engine.getCaps();
  const ua = navigator.userAgent || "";
  const isMobile =
    /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(ua) ||
    (navigator.maxTouchPoints > 1 && window.matchMedia("(pointer: coarse)").matches);
  const hasTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
  const devicePixelRatio = Math.min(window.devicePixelRatio || 1, 3);
  const hardwareConcurrency = navigator.hardwareConcurrency || 4;

  let rendererName = backend === "WebGPU" ? "WebGPU Adapter" : "WebGL 2 Renderer";
  let vendorName = "Unknown";

  try {
    if (backend === "WebGPU") {
      const wgpu = engine as WebGPUEngine;
      const adapter = (wgpu as unknown as { _adapter?: { info?: { vendor?: string; architecture?: string; description?: string } } })._adapter;
      const info = adapter?.info;
      if (info) {
        const desc = [info.vendor, info.architecture, info.description].filter(Boolean).join(" / ");
        if (desc) rendererName = desc;
        if (info.vendor) vendorName = info.vendor;
      }
    } else {
      const glEngine = engine as Engine;
      const glInfo = glEngine.getGlInfo();
      if (glInfo.renderer) rendererName = glInfo.renderer;
      if (glInfo.vendor) vendorName = glInfo.vendor;
    }
  } catch (err) {
    Logger.warn("Capabilities", "Could not query detailed GPU adapter info.", err);
  }

  const maxTextureSize = caps.maxTextureSize || 2048;
  const maxAnisotropy = Math.max(1, Math.min(caps.maxAnisotropy || 1, 16));
  const rawMaxSamples = caps.maxMSAASamples || 1;
  const maxMsaaSamples = isMobile ? Math.min(rawMaxSamples, 4) : Math.min(rawMaxSamples, 8);

  const supportsFloatTextures = Boolean(caps.textureFloatRender || caps.textureFloat);
  const supportsHalfFloatTextures = Boolean(caps.textureHalfFloatRender || caps.textureHalfFloat);
  const supportsDepthTexture = Boolean(caps.depthTextureExtension);
  const supportsMRT = Boolean(caps.drawBuffersExtension);
  const supportsSSAO2 =
    supportsMRT &&
    supportsDepthTexture &&
    (supportsHalfFloatTextures || supportsFloatTextures) &&
    maxTextureSize >= 2048;
  const supportsShadows = maxTextureSize >= 1024;
  const supportsWGSL = backend === "WebGPU";
  const supportsComputeShaders = Boolean(caps.supportComputeShaders);

  const estimatedTier = estimateDeviceTier({
    backend,
    isMobile,
    maxTextureSize,
    maxAnisotropy,
    hardwareConcurrency,
    supportsSSAO2,
    rendererName,
  });

  const detected: RenderCapabilities = {
    backend,
    rendererName,
    vendorName,
    isMobile,
    hasTouch,
    devicePixelRatio,
    hardwareConcurrency,
    maxTextureSize,
    maxAnisotropy,
    maxMsaaSamples,
    supportsFloatTextures,
    supportsHalfFloatTextures,
    supportsDepthTexture,
    supportsMRT,
    supportsSSAO2,
    supportsShadows,
    supportsWGSL,
    supportsComputeShaders,
    estimatedTier,
  };

  Logger.info("Capabilities", `Detected ${backend} (${estimatedTier} tier)`, detected);
  return detected;
}

function estimateDeviceTier(input: {
  backend: GraphicsBackend;
  isMobile: boolean;
  maxTextureSize: number;
  maxAnisotropy: number;
  hardwareConcurrency: number;
  supportsSSAO2: boolean;
  rendererName: string;
}): DeviceTier {
  const lower = input.rendererName.toLowerCase();
  const isSoftwareRenderer =
    lower.includes("swiftshader") ||
    lower.includes("llvmpipe") ||
    lower.includes("software") ||
    lower.includes("microsoft basic render");

  if (isSoftwareRenderer || input.maxTextureSize < 2048) {
    return "low";
  }

  if (input.isMobile) {
    if (input.backend === "WebGPU" && input.hardwareConcurrency >= 6 && input.supportsSSAO2) {
      return "high";
    }
    return input.maxTextureSize >= 4096 && input.supportsSSAO2 ? "medium" : "low";
  }

  if (
    input.backend === "WebGPU" &&
    input.maxTextureSize >= 8192 &&
    input.maxAnisotropy >= 8 &&
    input.supportsSSAO2
  ) {
    return "ultra";
  }

  if (input.maxTextureSize >= 4096 && input.supportsSSAO2) {
    return "high";
  }

  return "medium";
}
