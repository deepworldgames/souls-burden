import {
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  ShaderMaterial,
  Vector3,
} from "@babylonjs/core";
import type { EventBus } from "../core/EventBus";
import { GameConfig } from "../core/GameConfig";
import type { GraphicsConfig } from "../rendering/GraphicsSettings";
import {
  ShaderLibrary,
  type DualBackendShaderSpec,
} from "../rendering/ShaderLibrary";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";

export interface SkyAtmosphereState {
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  cloudDensity: number;
  hazeStrength: number;
}

const ATMOSPHERIC_SKY_SHADER: DualBackendShaderSpec = {
  name: "sbAtmosphericSky",
  attributes: ["position"],
  wgslUniforms: [
    "sunDirection",
    "time",
    "cloudDensity",
    "hazeStrength",
    "sunIntensity",
    "cloudDetail",
  ],
  wgslUniformBuffers: ["Scene", "Mesh"],
  glslUniforms: [
    "worldViewProjection",
    "sunDirection",
    "time",
    "cloudDensity",
    "hazeStrength",
    "sunIntensity",
    "cloudDetail",
  ],
  wgslVertex: `
    #include<sceneUboDeclaration>
    #include<meshUboDeclaration>

    attribute position : vec3<f32>;
    varying vLocalDir : vec3<f32>;

    @vertex
    fn main(input : VertexInputs) -> FragmentInputs {
      vertexOutputs.position = scene.viewProjection * mesh.world * vec4<f32>(vertexInputs.position, 1.0);
      vertexOutputs.vLocalDir = vertexInputs.position;
    }
  `,
  wgslFragment: `
    uniform sunDirection : vec3<f32>;
    uniform time : f32;
    uniform cloudDensity : f32;
    uniform hazeStrength : f32;
    uniform sunIntensity : f32;
    uniform cloudDetail : f32;
    varying vLocalDir : vec3<f32>;

    fn hash21(p : vec2<f32>) -> f32 {
      var q : vec2<f32> = fract(p * vec2<f32>(123.34, 456.21));
      q = q + vec2<f32>(dot(q, q + vec2<f32>(45.32, 45.32)));
      return fract(q.x * q.y);
    }

    fn vnoise(p : vec2<f32>) -> f32 {
      let i : vec2<f32> = floor(p);
      let f : vec2<f32> = fract(p);
      let u : vec2<f32> = f * f * (vec2<f32>(3.0, 3.0) - 2.0 * f);
      let a : f32 = hash21(i);
      let b : f32 = hash21(i + vec2<f32>(1.0, 0.0));
      let c : f32 = hash21(i + vec2<f32>(0.0, 1.0));
      let d : f32 = hash21(i + vec2<f32>(1.0, 1.0));
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    fn fbmCloud(pIn : vec2<f32>) -> f32 {
      var p : vec2<f32> = pIn;
      var val : f32 = 0.0;
      var amp : f32 = 0.52;
      let rot : mat2x2<f32> = mat2x2<f32>(0.80, -0.60, 0.60, 0.80);
      for (var i : i32 = 0; i < 4; i = i + 1) {
        val = val + amp * vnoise(p);
        p = rot * p * 2.04 + vec2<f32>(17.3, 9.2);
        amp = amp * 0.50;
      }
      return val;
    }

    fn sampleCloudField(uv : vec2<f32>, wind : vec2<f32>, cov : f32) -> f32 {
      let warp : vec2<f32> = vec2<f32>(
        fbmCloud(uv * 0.55 + wind * 0.35),
        fbmCloud(uv * 0.55 + vec2<f32>(5.2, 1.3) + wind * 0.28)
      );
      let base : f32 = fbmCloud(uv + (warp - vec2<f32>(0.5, 0.5)) * 0.85 + wind);
      let wisp : f32 = vnoise(uv * 3.1 + wind * 1.4);
      let raw : f32 = base * 0.82 + wisp * 0.18;
      let threshold : f32 = mix(0.76, 0.32, cov);
      return smoothstep(threshold, threshold + 0.34, raw);
    }

    @fragment
    fn main(input : FragmentInputs) -> FragmentOutputs {
      let dir : vec3<f32> = normalize(fragmentInputs.vLocalDir);
      let sunDir : vec3<f32> = normalize(uniforms.sunDirection);

      let elev : f32 = clamp(dir.y, -1.0, 1.0);
      let sunElev : f32 = clamp(sunDir.y, 0.02, 1.0);
      let sunCos : f32 = max(dot(dir, sunDir), 0.0);

      // Physically inspired Rayleigh zenith-to-horizon dark-fantasy palette
      let duskFactor : f32 = 1.0 - smoothstep(0.08, 0.52, sunElev);
      let zenithDay : vec3<f32> = vec3<f32>(0.09, 0.14, 0.23);
      let zenithDusk : vec3<f32> = vec3<f32>(0.06, 0.08, 0.14);
      let horizonDay : vec3<f32> = vec3<f32>(0.42, 0.45, 0.49);
      let horizonDusk : vec3<f32> = vec3<f32>(0.52, 0.35, 0.24);

      let zenithCol : vec3<f32> = mix(zenithDay, zenithDusk, duskFactor);
      let horizonCol : vec3<f32> = mix(horizonDay, horizonDusk, duskFactor);

      let rayleighT : f32 = pow(clamp(1.0 - max(elev, 0.0), 0.0, 1.0), 2.6);
      var skyCol : vec3<f32> = mix(zenithCol, horizonCol, rayleighT);

      // Mie forward scattering halo + solar disc
      let mieGlow : f32 = pow(sunCos, 6.0) * 0.38 + pow(sunCos, 36.0) * 0.55;
      let sunTint : vec3<f32> = mix(vec3<f32>(1.0, 0.88, 0.72), vec3<f32>(1.0, 0.56, 0.28), duskFactor);
      skyCol = skyCol + sunTint * mieGlow * uniforms.sunIntensity * (0.55 + 0.45 * rayleighT);

      let sunDisc : f32 = smoothstep(0.9991, 0.99975, sunCos);
      skyCol = skyCol + sunTint * sunDisc * 4.5 * uniforms.sunIntensity;

      // Multi-slice volumetric-style cloud layers above horizon
      let cov : f32 = clamp(uniforms.cloudDensity, 0.0, 1.0);
      if (elev > 0.012 && cov > 0.01) {
        let wind : vec2<f32> = vec2<f32>(uniforms.time * 0.018, uniforms.time * 0.007);
        let projBase : vec2<f32> = dir.xz / (elev + 0.16);

        // Volumetric depth via 3 parallax altitude slices + directional sun self-shadow offset
        let d0 : f32 = sampleCloudField(projBase * 0.72, wind, cov);
        let d1 : f32 = sampleCloudField(projBase * 0.86 + vec2<f32>(1.3, -0.7), wind * 1.15, cov * 0.92);
        let d2 : f32 = sampleCloudField(projBase * 1.05 + vec2<f32>(-2.1, 1.8), wind * 1.32, cov * 0.82);

        let detailW : f32 = clamp(uniforms.cloudDetail, 0.25, 1.0);
        let cloudAlphaRaw : f32 = clamp(d0 * 0.58 + d1 * 0.34 * detailW + d2 * 0.24 * detailW, 0.0, 1.0);

        // Approximate directional optical depth toward sun for self-shadowing
        let sunStep : vec2<f32> = sunDir.xz / (sunElev + 0.25) * 0.16;
        let shadowSample : f32 = sampleCloudField(projBase * 0.72 + sunStep, wind, cov);
        let directLight : f32 = clamp(1.0 - shadowSample * 0.78, 0.18, 1.0);

        // Henyey-Greenstein style silver lining around sun
        let silverLining : f32 = pow(sunCos, 12.0) * (1.0 - cloudAlphaRaw * 0.65) * 0.85;

        let cloudDark : vec3<f32> = mix(vec3<f32>(0.16, 0.19, 0.25), vec3<f32>(0.14, 0.12, 0.16), duskFactor);
        let cloudLit : vec3<f32> = mix(vec3<f32>(0.84, 0.82, 0.79), vec3<f32>(0.96, 0.67, 0.44), duskFactor);
        var cloudCol : vec3<f32> = mix(cloudDark, cloudLit, directLight) + sunTint * silverLining * uniforms.sunIntensity;

        // Distance atmospheric aerial perspective fade near horizon
        let horizonFade : f32 = smoothstep(0.012, 0.24, elev);
        let finalCloudAlpha : f32 = cloudAlphaRaw * horizonFade * (0.45 + 0.55 * cov);
        cloudCol = mix(horizonCol, cloudCol, 0.35 + 0.65 * horizonFade);

        // Attenuate sun disc behind dense clouds naturally
        skyCol = mix(skyCol, cloudCol, finalCloudAlpha);
      }

      // Ground-hemisphere atmospheric fog continuation below horizon
      let groundCol : vec3<f32> = mix(horizonCol * 0.62, vec3<f32>(0.11, 0.11, 0.13), smoothstep(0.0, 0.35, -elev));
      let aboveMask : f32 = smoothstep(-0.04, 0.03, elev);
      var finalCol : vec3<f32> = mix(groundCol, skyCol, aboveMask);

      // Distance horizon haze band
      let hazeBand : f32 = exp(-abs(elev) * 10.0) * clamp(uniforms.hazeStrength, 0.0, 1.0);
      finalCol = mix(finalCol, horizonCol * (0.9 + 0.2 * mieGlow), hazeBand * 0.65);

      fragmentOutputs.color = vec4<f32>(finalCol, 1.0);
    }
  `,
  glslVertex: `
    precision highp float;
    attribute vec3 position;
    uniform mat4 worldViewProjection;
    varying vec3 vLocalDir;

    void main(void) {
      vLocalDir = position;
      gl_Position = worldViewProjection * vec4(position, 1.0);
    }
  `,
  glslFragment: `
    precision highp float;
    uniform vec3 sunDirection;
    uniform float time;
    uniform float cloudDensity;
    uniform float hazeStrength;
    uniform float sunIntensity;
    uniform float cloudDetail;
    varying vec3 vLocalDir;

    float hash21(vec2 p) {
      vec2 q = fract(p * vec2(123.34, 456.21));
      q += dot(q, q + vec2(45.32));
      return fract(q.x * q.y);
    }

    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      float a = hash21(i);
      float b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0));
      float d = hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    float fbmCloud(vec2 p) {
      float val = 0.0;
      float amp = 0.52;
      mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
      for (int i = 0; i < 4; i++) {
        val += amp * vnoise(p);
        p = rot * p * 2.04 + vec2(17.3, 9.2);
        amp *= 0.50;
      }
      return val;
    }

    float sampleCloudField(vec2 uv, vec2 wind, float cov) {
      vec2 warp = vec2(
        fbmCloud(uv * 0.55 + wind * 0.35),
        fbmCloud(uv * 0.55 + vec2(5.2, 1.3) + wind * 0.28)
      );
      float base = fbmCloud(uv + (warp - vec2(0.5)) * 0.85 + wind);
      float wisp = vnoise(uv * 3.1 + wind * 1.4);
      float raw = base * 0.82 + wisp * 0.18;
      float threshold = mix(0.76, 0.32, cov);
      return smoothstep(threshold, threshold + 0.34, raw);
    }

    void main(void) {
      vec3 dir = normalize(vLocalDir);
      vec3 sunDir = normalize(sunDirection);

      float elev = clamp(dir.y, -1.0, 1.0);
      float sunElev = clamp(sunDir.y, 0.02, 1.0);
      float sunCos = max(dot(dir, sunDir), 0.0);

      float duskFactor = 1.0 - smoothstep(0.08, 0.52, sunElev);
      vec3 zenithDay = vec3(0.09, 0.14, 0.23);
      vec3 zenithDusk = vec3(0.06, 0.08, 0.14);
      vec3 horizonDay = vec3(0.42, 0.45, 0.49);
      vec3 horizonDusk = vec3(0.52, 0.35, 0.24);

      vec3 zenithCol = mix(zenithDay, zenithDusk, duskFactor);
      vec3 horizonCol = mix(horizonDay, horizonDusk, duskFactor);

      float rayleighT = pow(clamp(1.0 - max(elev, 0.0), 0.0, 1.0), 2.6);
      vec3 skyCol = mix(zenithCol, horizonCol, rayleighT);

      float mieGlow = pow(sunCos, 6.0) * 0.38 + pow(sunCos, 36.0) * 0.55;
      vec3 sunTint = mix(vec3(1.0, 0.88, 0.72), vec3(1.0, 0.56, 0.28), duskFactor);
      skyCol += sunTint * mieGlow * sunIntensity * (0.55 + 0.45 * rayleighT);

      float sunDisc = smoothstep(0.9991, 0.99975, sunCos);
      skyCol += sunTint * sunDisc * 4.5 * sunIntensity;

      float cov = clamp(cloudDensity, 0.0, 1.0);
      if (elev > 0.012 && cov > 0.01) {
        vec2 wind = vec2(time * 0.018, time * 0.007);
        vec2 projBase = dir.xz / (elev + 0.16);

        float d0 = sampleCloudField(projBase * 0.72, wind, cov);
        float d1 = sampleCloudField(projBase * 0.86 + vec2(1.3, -0.7), wind * 1.15, cov * 0.92);
        float d2 = sampleCloudField(projBase * 1.05 + vec2(-2.1, 1.8), wind * 1.32, cov * 0.82);

        float detailW = clamp(cloudDetail, 0.25, 1.0);
        float cloudAlphaRaw = clamp(d0 * 0.58 + d1 * 0.34 * detailW + d2 * 0.24 * detailW, 0.0, 1.0);

        vec2 sunStep = sunDir.xz / (sunElev + 0.25) * 0.16;
        float shadowSample = sampleCloudField(projBase * 0.72 + sunStep, wind, cov);
        float directLight = clamp(1.0 - shadowSample * 0.78, 0.18, 1.0);

        float silverLining = pow(sunCos, 12.0) * (1.0 - cloudAlphaRaw * 0.65) * 0.85;

        vec3 cloudDark = mix(vec3(0.16, 0.19, 0.25), vec3(0.14, 0.12, 0.16), duskFactor);
        vec3 cloudLit = mix(vec3(0.84, 0.82, 0.79), vec3(0.96, 0.67, 0.44), duskFactor);
        vec3 cloudCol = mix(cloudDark, cloudLit, directLight) + sunTint * silverLining * sunIntensity;

        float horizonFade = smoothstep(0.012, 0.24, elev);
        float finalCloudAlpha = cloudAlphaRaw * horizonFade * (0.45 + 0.55 * cov);
        cloudCol = mix(horizonCol, cloudCol, 0.35 + 0.65 * horizonFade);

        skyCol = mix(skyCol, cloudCol, finalCloudAlpha);
      }

      vec3 groundCol = mix(horizonCol * 0.62, vec3(0.11, 0.11, 0.13), smoothstep(0.0, 0.35, -elev));
      float aboveMask = smoothstep(-0.04, 0.03, elev);
      vec3 finalCol = mix(groundCol, skyCol, aboveMask);

      float hazeBand = exp(-abs(elev) * 10.0) * clamp(hazeStrength, 0.0, 1.0);
      finalCol = mix(finalCol, horizonCol * (0.9 + 0.2 * mieGlow), hazeBand * 0.65);

      gl_FragColor = vec4(finalCol, 1.0);
    }
  `,
};

export class AtmosphericSky {
  private readonly scene: Scene;
  private readonly resources: ResourceTracker;
  private readonly eventBus: EventBus;

  private shaderMaterial: ShaderMaterial | null = null;

  private state: SkyAtmosphereState = {
    sunElevationDeg: 24,
    sunAzimuthDeg: 38,
    cloudDensity: 0.58,
    hazeStrength: 0.68,
  };

  private readonly sunDirection = new Vector3();
  private elapsedSec = 0;
  private cloudDetailFactor = 0.85;

  constructor(
    scene: Scene,
    resources: ResourceTracker,
    eventBus: EventBus,
    useWGSL: boolean,
    initialConfig: GraphicsConfig
  ) {
    this.scene = scene;
    this.resources = resources;
    this.eventBus = eventBus;

    ShaderLibrary.register(ATMOSPHERIC_SKY_SHADER);

    const dome = this.resources.trackMesh(
      MeshBuilder.CreateSphere(
        "sb-atmospheric-sky-dome",
        { diameter: 420, segments: 32, sideOrientation: Mesh.BACKSIDE },
        this.scene
      )
    );
    dome.isPickable = false;
    dome.infiniteDistance = true;
    dome.applyFog = false;

    const fallbackMat = this.resources.trackMaterial(new PBRMaterial("sb-sky-fallback-mat", this.scene));
    fallbackMat.unlit = true;
    fallbackMat.albedoColor = new Color3(0.16, 0.18, 0.24);
    fallbackMat.disableLighting = true;

    const created = ShaderLibrary.createValidatedMaterial({
      spec: ATMOSPHERIC_SKY_SHADER,
      materialName: "sb-atmospheric-sky-mat",
      scene: this.scene,
      mesh: dome,
      useWGSL,
      fallbackMaterial: fallbackMat,
      onStatusChange: (status, details) => {
        if (status === "fallback") {
          this.shaderMaterial = null;
        }
        this.eventBus.emit("shader:statusChanged", {
          shaderName: ATMOSPHERIC_SKY_SHADER.name,
          status,
          details,
        });
      },
    });

    if (created) {
      created.material.backFaceCulling = false;
      created.material.disableDepthWrite = true;
      this.resources.trackMaterial(created.material);
      this.shaderMaterial = created.material;
    }

    this.recomputeSunDirection();
    this.applyQualityConfig(initialConfig);
    this.syncUniforms();
    Logger.info("AtmosphericSky", `Initialized atmospheric sky (${useWGSL ? "WGSL" : "GLSL"}).`);
  }

  public getState(): Readonly<SkyAtmosphereState> {
    return this.state;
  }

  public getSunDirection(): Vector3 {
    return this.sunDirection;
  }

  public getElapsedSec(): number {
    return this.elapsedSec;
  }

  public setSunElevation(deg: number): void {
    this.state.sunElevationDeg = Math.max(5, Math.min(75, deg));
    this.recomputeSunDirection();
    this.syncUniforms();
  }

  public setSunAzimuth(deg: number): void {
    this.state.sunAzimuthDeg = ((deg % 360) + 360) % 360;
    this.recomputeSunDirection();
    this.syncUniforms();
  }

  public setCloudDensity(density: number): void {
    this.state.cloudDensity = Math.max(0, Math.min(1, density));
    this.syncUniforms();
  }

  public applyQualityConfig(config: GraphicsConfig): void {
    switch (config.textureQuality) {
      case "low":
        this.cloudDetailFactor = 0.28;
        break;
      case "medium":
        this.cloudDetailFactor = 0.62;
        break;
      case "high":
        this.cloudDetailFactor = 0.88;
        break;
      case "ultra":
      default:
        this.cloudDetailFactor = 1.0;
        break;
    }
    this.syncUniforms();
  }

  public update(deltaSec: number): void {
    this.elapsedSec = (this.elapsedSec + deltaSec) % GameConfig.stability.shaderTimeWrapSec;
    if (this.shaderMaterial) {
      this.shaderMaterial.setFloat("time", this.elapsedSec);
    }
  }

  private recomputeSunDirection(): void {
    const elevRad = (this.state.sunElevationDeg * Math.PI) / 180;
    const azimRad = (this.state.sunAzimuthDeg * Math.PI) / 180;
    const cosE = Math.cos(elevRad);
    this.sunDirection.set(
      cosE * Math.cos(azimRad),
      Math.sin(elevRad),
      cosE * Math.sin(azimRad)
    );
    this.sunDirection.normalize();
  }

  private syncUniforms(): void {
    if (!this.shaderMaterial) return;
    const sunElev = Math.max(0.05, this.sunDirection.y);
    const sunIntensity = 0.85 + 0.35 * Math.min(1, sunElev * 2.0);
    this.shaderMaterial.setVector3("sunDirection", this.sunDirection);
    this.shaderMaterial.setFloat("time", this.elapsedSec);
    this.shaderMaterial.setFloat("cloudDensity", this.state.cloudDensity);
    this.shaderMaterial.setFloat("hazeStrength", this.state.hazeStrength);
    this.shaderMaterial.setFloat("sunIntensity", sunIntensity);
    this.shaderMaterial.setFloat("cloudDetail", this.cloudDetailFactor);
  }

  public dispose(): void {
    this.shaderMaterial = null;
  }
}
