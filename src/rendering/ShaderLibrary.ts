import {
  Material,
  Mesh,
  Scene,
  ShaderLanguage,
  ShaderMaterial,
  ShaderStore,
} from "@babylonjs/core";
import { Logger } from "../utils/Logger";

export type ShaderValidationStatus =
  | "pending"
  | "wgsl-ok"
  | "glsl-ok"
  | "fallback";

export interface DualBackendShaderSpec {
  readonly name: string;
  readonly wgslVertex: string;
  readonly wgslFragment: string;
  readonly glslVertex: string;
  readonly glslFragment: string;
  readonly attributes: readonly string[];
  readonly wgslUniforms: readonly string[];
  readonly wgslUniformBuffers: readonly string[];
  readonly glslUniforms: readonly string[];
}

export interface ShaderPreValidationResult {
  readonly shaderName: string;
  readonly wgslValid: boolean;
  readonly glslValid: boolean;
  readonly warnings: readonly string[];
}

export interface CreatedShaderResult {
  readonly material: ShaderMaterial;
  readonly language: "WGSL" | "GLSL";
}

export const VALIDATION_BEACON_SHADER: DualBackendShaderSpec = {
  name: "sbValidationBeacon",
  attributes: ["position", "uv"],
  wgslUniforms: ["time"],
  wgslUniformBuffers: ["Scene", "Mesh"],
  glslUniforms: ["worldViewProjection", "time"],
  wgslVertex: `
    #include<sceneUboDeclaration>
    #include<meshUboDeclaration>

    attribute position : vec3<f32>;
    attribute uv : vec2<f32>;
    varying vUV : vec2<f32>;

    @vertex
    fn main(input : VertexInputs) -> FragmentInputs {
      vertexOutputs.position = scene.viewProjection * mesh.world * vec4<f32>(vertexInputs.position, 1.0);
      vertexOutputs.vUV = vertexInputs.uv;
    }
  `,
  wgslFragment: `
    uniform time : f32;
    varying vUV : vec2<f32>;

    @fragment
    fn main(input : FragmentInputs) -> FragmentOutputs {
      let pulse = 0.5 + 0.5 * sin(uniforms.time * 2.6 + fragmentInputs.vUV.y * 8.0);
      let core = mix(vec3<f32>(0.18, 0.42, 0.55), vec3<f32>(0.92, 0.58, 0.24), pulse);
      fragmentOutputs.color = vec4<f32>(core, 1.0);
    }
  `,
  glslVertex: `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    uniform mat4 worldViewProjection;
    varying vec2 vUV;

    void main(void) {
      vUV = uv;
      gl_Position = worldViewProjection * vec4(position, 1.0);
    }
  `,
  glslFragment: `
    precision highp float;
    uniform float time;
    varying vec2 vUV;

    void main(void) {
      float pulse = 0.5 + 0.5 * sin(time * 2.6 + vUV.y * 8.0);
      vec3 core = mix(vec3(0.18, 0.42, 0.55), vec3(0.92, 0.58, 0.24), pulse);
      gl_FragColor = vec4(core, 1.0);
    }
  `,
};

/**
 * Central dual-backend shader registry & validator.
 * Guarantees canonical Babylon.js WGSL (WebGPU) and GLSL (WebGL 2) syntax,
 * catches asynchronous GPU compilation failures, and swaps to a fallback
 * material without crashing the render loop.
 */
export class ShaderLibrary {
  private static readonly registered = new Map<string, DualBackendShaderSpec>();

  public static register(spec: DualBackendShaderSpec): ShaderPreValidationResult {
    const validation = ShaderLibrary.preValidate(spec);

    ShaderStore.ShadersStoreWGSL[`${spec.name}VertexShader`] = spec.wgslVertex;
    ShaderStore.ShadersStoreWGSL[`${spec.name}FragmentShader`] = spec.wgslFragment;
    ShaderStore.ShadersStore[`${spec.name}VertexShader`] = spec.glslVertex;
    ShaderStore.ShadersStore[`${spec.name}FragmentShader`] = spec.glslFragment;

    ShaderLibrary.registered.set(spec.name, spec);

    if (validation.warnings.length > 0) {
      Logger.warn(
        "ShaderLibrary",
        `Pre-validation warnings for "${spec.name}": ${validation.warnings.join(" | ")}`
      );
    } else {
      Logger.debug(
        "ShaderLibrary",
        `Registered & pre-validated dual shader "${spec.name}" (WGSL=${validation.wgslValid}, GLSL=${validation.glslValid}).`
      );
    }

    return validation;
  }

  public static preValidate(spec: DualBackendShaderSpec): ShaderPreValidationResult {
    const warnings: string[] = [];

    const wgslHasVertexEntry = /@vertex[\s\S]*?fn\s+main\s*\(/.test(spec.wgslVertex);
    const wgslHasFragEntry = /@fragment[\s\S]*?fn\s+main\s*\(/.test(spec.wgslFragment);
    const wgslHasManualBinding =
      /@group\s*\(|@binding\s*\(/.test(spec.wgslVertex) ||
      /@group\s*\(|@binding\s*\(/.test(spec.wgslFragment);
    const wgslUsesForbiddenInputDot =
      /\binput\.\w+/.test(spec.wgslVertex) || /\binput\.\w+/.test(spec.wgslFragment);

    if (!wgslHasVertexEntry) warnings.push("WGSL vertex missing @vertex fn main(...)");
    if (!wgslHasFragEntry) warnings.push("WGSL fragment missing @fragment fn main(...)");
    if (wgslHasManualBinding) {
      warnings.push("WGSL must not declare manual @group/@binding (Babylon auto-assigns them)");
    }
    if (wgslUsesForbiddenInputDot) {
      warnings.push("WGSL should access vertexInputs./fragmentInputs. instead of input.");
    }

    const glslHasVertexMain = /void\s+main\s*\(/.test(spec.glslVertex);
    const glslHasFragMain = /void\s+main\s*\(/.test(spec.glslFragment);
    const glslHasPrecision = /precision\s+(highp|mediump)\s+float/.test(spec.glslFragment);

    if (!glslHasVertexMain) warnings.push("GLSL vertex missing void main()");
    if (!glslHasFragMain) warnings.push("GLSL fragment missing void main()");
    if (!glslHasPrecision) warnings.push("GLSL fragment missing float precision qualifier");

    return {
      shaderName: spec.name,
      wgslValid: wgslHasVertexEntry && wgslHasFragEntry && !wgslHasManualBinding,
      glslValid: glslHasVertexMain && glslHasFragMain && glslHasPrecision,
      warnings,
    };
  }

  public static createValidatedMaterial(options: {
    spec: DualBackendShaderSpec;
    materialName: string;
    scene: Scene;
    mesh: Mesh;
    useWGSL: boolean;
    fallbackMaterial: Material;
    onStatusChange?: (status: ShaderValidationStatus, details?: string) => void;
  }): CreatedShaderResult | null {
    const { spec, materialName, scene, mesh, useWGSL, fallbackMaterial, onStatusChange } = options;

    if (!ShaderLibrary.registered.has(spec.name)) {
      ShaderLibrary.register(spec);
    }

    const language: "WGSL" | "GLSL" = useWGSL ? "WGSL" : "GLSL";
    onStatusChange?.("pending", `Compiling ${language} shader "${spec.name}"...`);

    try {
      const mat = new ShaderMaterial(
        materialName,
        scene,
        { vertex: spec.name, fragment: spec.name },
        useWGSL
          ? {
              attributes: [...spec.attributes],
              uniforms: [...spec.wgslUniforms],
              uniformBuffers: [...spec.wgslUniformBuffers],
              shaderLanguage: ShaderLanguage.WGSL,
            }
          : {
              attributes: [...spec.attributes],
              uniforms: [...spec.glslUniforms],
              shaderLanguage: ShaderLanguage.GLSL,
            }
      );

      // Attach async GPU compilation validation hooks
      mat.onCompiled = () => {
        if (scene.isDisposed) return;
        const okStatus: ShaderValidationStatus = useWGSL ? "wgsl-ok" : "glsl-ok";
        Logger.info("ShaderLibrary", `Shader "${spec.name}" compiled cleanly on ${language}.`);
        onStatusChange?.(okStatus);
      };

      mat.onError = (_effect, errors) => {
        Logger.error(
          "ShaderLibrary",
          `Async ${language} shader compilation failed for "${spec.name}": ${errors}`
        );
        if (!mesh.isDisposed() && !scene.isDisposed) {
          mesh.material = fallbackMaterial;
        }
        try {
          mat.dispose(true, false);
        } catch {
          // Ignore disposal errors on failed shader material.
        }
        onStatusChange?.("fallback", errors);
      };

      mesh.material = mat;
      return { material: mat, language };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      Logger.error(
        "ShaderLibrary",
        `Synchronous ${language} shader creation failed for "${spec.name}": ${msg}`,
        err
      );
      if (!mesh.isDisposed()) {
        mesh.material = fallbackMaterial;
      }
      onStatusChange?.("fallback", msg);
      return null;
    }
  }
}
