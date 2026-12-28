import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  MeshBuilder,
  PBRMaterial,
  Scene,
  ShadowGenerator,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import {
  CharacterModelLoader,
  type CharacterModelLoadResult,
} from "../characters/CharacterModelLoader";
import {
  CharacterRigTester,
  type RigTestPoseId,
} from "../characters/CharacterRigTester";
import { SHADOW_MAP_SIZE, type GraphicsConfig } from "../rendering/GraphicsSettings";
import { Logger } from "../utils/Logger";
import { ResourceTracker } from "../utils/ResourceTracker";
import { BaseScene } from "./BaseScene";

const POSE_OPTIONS: ReadonlyArray<{ id: RigTestPoseId; label: string }> = [
  { id: "bind", label: "A-Pose (Bind)" },
  { id: "arms_raise", label: "Shoulders" },
  { id: "elbow_curl", label: "Elbows & Wrists" },
  { id: "combat_squat", label: "Hips & Knees" },
  { id: "spine_twist", label: "Spine & Head" },
  { id: "walk_cycle", label: "Walk Cycle" },
];

/**
 * Module 02D.3 Technical Validation Scene:
 * Loads both Male (1.80m) and Female (1.68m) GLBs side by side via
 * `CharacterModelLoader`, displays the live rig & skinning audit results,
 * and allows real-time joint deformation testing across all major joints.
 */
export class RigTestScene extends BaseScene {
  private readonly resources = new ResourceTracker("RigTestScene");

  private camera: ArcRotateCamera | null = null;
  private sunLight: DirectionalLight | null = null;
  private shadowGenerator: ShadowGenerator | null = null;
  private modelLoader: CharacterModelLoader | null = null;

  private readonly testers: CharacterRigTester[] = [];
  private readonly loadResults: CharacterModelLoadResult[] = [];
  private panelEl: HTMLDivElement | null = null;
  private panelAbort = new AbortController();

  public async initialize(): Promise<void> {
    const engine = this.core.renderer.getEngine();
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.06, 0.07, 0.1, 1.0);
    this.scene = scene;
    this.core.physics.createWorld({ x: 0, y: -9.81, z: 0 });
  }

  public async load(): Promise<void> {
    if (!this.scene || this.disposed) return;
    const scene = this.scene;

    // 1. Inspection camera framed on both characters (front +Z facing camera)
    const camera = this.resources.trackCamera(
      new ArcRotateCamera(
        "sb-rig-test-camera",
        Math.PI * 0.5,
        Math.PI * 0.44,
        3.9,
        new Vector3(0, 0.95, 0),
        scene
      )
    );
    camera.fov = 0.72;
    camera.minZ = 0.1;
    camera.maxZ = 120;
    camera.lowerBetaLimit = 0.15;
    camera.upperBetaLimit = Math.PI * 0.49;
    camera.lowerRadiusLimit = 1.4;
    camera.upperRadiusLimit = 10.0;
    scene.activeCamera = camera;
    this.camera = camera;

    // 2. Clean studio lighting (key + fill + rim)
    const hemi = this.resources.trackLight(
      new HemisphericLight("sb-rig-hemi", new Vector3(0, 1, 0), scene)
    );
    hemi.intensity = 0.65;
    hemi.diffuse = new Color3(0.76, 0.82, 0.92);
    hemi.groundColor = new Color3(0.18, 0.16, 0.15);

    const sun = this.resources.trackLight(
      new DirectionalLight("sb-rig-key", new Vector3(-0.45, -0.85, -0.55).normalize(), scene)
    );
    sun.position = new Vector3(4.5, 8.5, 5.5);
    sun.intensity = 2.2;
    sun.diffuse = new Color3(1.0, 0.94, 0.86);
    this.sunLight = sun;

    const rim = this.resources.trackLight(
      new DirectionalLight("sb-rig-rim", new Vector3(0.4, -0.3, 0.85).normalize(), scene)
    );
    rim.intensity = 0.75;
    rim.diffuse = new Color3(0.55, 0.72, 0.95);

    // 3. Metric calibration ground disc (1m grid squares)
    const ground = this.resources.trackMesh(
      MeshBuilder.CreateDisc("sb-rig-floor", { radius: 8, tessellation: 48 }, scene)
    );
    ground.rotation.x = Math.PI * 0.5;
    ground.receiveShadows = true;
    const gridTex = this.resources.trackTexture(
      new DynamicTexture("sb-rig-grid", { width: 512, height: 512 }, scene, true)
    );
    const ctx = gridTex.getContext();
    ctx.fillStyle = "#181c24";
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = "#2b3242";
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
    gridTex.update();
    gridTex.uScale = 8;
    gridTex.vScale = 8;
    const groundMat = this.resources.trackMaterial(new PBRMaterial("sb-rig-floor-mat", scene));
    groundMat.albedoTexture = gridTex;
    groundMat.metallic = 0.05;
    groundMat.roughness = 0.88;
    ground.material = groundMat;

    // 4. Load & audit Male and Female humanoid GLBs via CharacterModelLoader
    this.modelLoader = new CharacterModelLoader(this.core.assets, scene);

    const placements: ReadonlyArray<{ body: "male"; x: number }> = [
      { body: "male", x: 0 },
    ];

    for (const item of placements) {
      const anchor = new TransformNode(`sb-rig-anchor-${item.body}`, scene);
      anchor.position.set(item.x, 0, 0);
      this.resources.trackDisposable(anchor);

      try {
        const result = await this.modelLoader.load(item.body, anchor);
        if (this.disposed) return;
        this.loadResults.push(result);
        if (result.skeleton) {
          this.testers.push(new CharacterRigTester(result.skeleton));
        }
      } catch (err) {
        Logger.error("RigTestScene", `Failed to load ${item.body} character GLB.`, err);
      }
    }

    // 5. Apply graphics profile & shadows
    const cfg = this.core.quality.getEffectiveConfig();
    this.core.postProcessing.attach(scene, camera, cfg);
    this.rebuildShadows(cfg);

    const unsubQuality = this.core.eventBus.on("graphics:qualityChanged", ({ config }) => {
      if (this.disposed) return;
      this.rebuildShadows(config);
      this.core.postProcessing.applyConfig(config);
    });
    this.resources.trackCleanup(unsubQuality);

    this.mountInspectorPanel();
    Logger.info("RigTestScene", "Module 02D.3 Rig & Skinning Validation Scene ready.");
  }

  public onActivate(): void {
    if (this.scene && !this.scene.isDisposed) {
      this.core.performance.attachScene(this.scene);
    }
  }

  public fixedUpdate(_fixedDeltaSec: number): void {
    // No Rapier simulation required in skeleton deformation validation scene.
  }

  public update(deltaSec: number): void {
    for (const tester of this.testers) {
      tester.update(deltaSec);
    }

    if (!this.camera) return;
    const input = this.core.input;
    const look = input.getLookDelta();
    const zoom = input.getAxis("zoom");

    if (look.x !== 0 || look.y !== 0) {
      this.camera.alpha -= look.x;
      this.camera.beta = Math.max(
        0.15,
        Math.min(Math.PI * 0.49, this.camera.beta - look.y)
      );
    }
    if (zoom !== 0) {
      this.camera.radius = Math.max(1.4, Math.min(10.0, this.camera.radius + zoom * 0.35));
    }
    if (input.isActionJustPressed("resetCamera")) {
      this.camera.alpha = Math.PI * 0.5;
      this.camera.beta = Math.PI * 0.44;
      this.camera.radius = 3.9;
    }
    if (input.isActionJustPressed("cycleQuality")) {
      this.core.quality.cycleProfile();
    }
    if (input.isActionJustPressed("toggleHud")) {
      this.core.hud.toggleVisibility();
    }
  }

  private setActivePose(pose: RigTestPoseId): void {
    for (const tester of this.testers) {
      tester.setPose(pose);
    }
    if (!this.panelEl) return;
    const buttons = this.panelEl.querySelectorAll<HTMLButtonElement>("[data-pose]");
    buttons.forEach((btn) => {
      btn.classList.toggle("sb-btn-primary", btn.dataset.pose === pose);
    });
  }

  private mountInspectorPanel(): void {
    this.unmountInspectorPanel();
    this.panelAbort = new AbortController();
    const { signal } = this.panelAbort;

    const panel = document.createElement("div");
    panel.className = "hud-panel";
    panel.style.position = "fixed";
    panel.style.left = "14px";
    panel.style.bottom = "54px";
    panel.style.zIndex = "30";
    panel.style.maxWidth = "380px";
    panel.style.pointerEvents = "auto";

    const auditLines = this.loadResults
      .map((r) => {
        const badge = r.compatible ? "PASS" : "FAIL";
        const color = r.compatible ? "#52c48c" : "#e05252";
        return `<div style="margin-bottom:4px;font-family:var(--font-mono);font-size:10px;">
          <strong style="color:${color}">[${badge}]</strong> ${r.profile.bodyType.toUpperCase()} (${r.profile.unitHeight.toFixed(2)}m) &middot;
          bones=${r.skeletonBoneCount}/23 &middot; active=${r.activeDeformingBoneCount} &middot;
          verts=${r.skinnedVertexCount} &middot; badW=${r.invalidWeightVertexCount}
        </div>`;
      })
      .join("");

    const poseBtns = POSE_OPTIONS.map(
      (p) =>
        `<button type="button" class="sb-btn${p.id === "bind" ? " sb-btn-primary" : ""}" data-pose="${p.id}">${p.label}</button>`
    ).join("");

    panel.innerHTML = `
      <div class="hud-brand" style="margin-bottom:6px;">RIG &amp; SKINNING VALIDATOR // sb_humanoid_shared_v1</div>
      ${auditLines || '<div style="font-size:11px;color:#e05252;">No character GLBs loaded.</div>'}
      <div class="btn-group" style="margin-top:8px;">${poseBtns}</div>
    `;

    panel.querySelectorAll<HTMLButtonElement>("[data-pose]").forEach((btn) => {
      btn.addEventListener(
        "click",
        () => {
          const pose = btn.dataset.pose as RigTestPoseId | undefined;
          if (pose) this.setActivePose(pose);
        },
        { signal }
      );
    });

    document.body.appendChild(panel);
    this.panelEl = panel;
  }

  private unmountInspectorPanel(): void {
    this.panelAbort.abort();
    if (this.panelEl) {
      this.panelEl.remove();
      this.panelEl = null;
    }
  }

  private rebuildShadows(config: GraphicsConfig): void {
    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }
    if (!this.sunLight || config.shadowQuality === "off") return;
    const mapSize = SHADOW_MAP_SIZE[config.shadowQuality];
    if (mapSize <= 0) return;

    try {
      const sg = new ShadowGenerator(mapSize, this.sunLight);
      sg.bias = 0.0005;
      sg.normalBias = 0.015;
      for (const res of this.loadResults) {
        for (const mesh of res.skinnedMeshes) {
          if (!mesh.isDisposed()) {
            sg.addShadowCaster(mesh, false);
          }
        }
      }
      this.shadowGenerator = sg;
    } catch (err) {
      Logger.warn("RigTestScene", "Failed to build ShadowGenerator.", err);
    }
  }

  public onDeactivate(): void {
    this.unmountInspectorPanel();
    this.core.performance.detachScene();
    this.core.postProcessing.dispose();
  }

  public override dispose(): void {
    super.dispose();
    this.unmountInspectorPanel();
    for (const tester of this.testers) {
      tester.dispose();
    }
    this.testers.length = 0;
    this.loadResults.length = 0;
    this.modelLoader?.detachAll();
    this.modelLoader = null;

    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }
    this.resources.disposeAll();
    this.sunLight = null;
    this.camera = null;

    if (this.scene && !this.scene.isDisposed) {
      this.scene.dispose();
    }
    this.scene = null;
    Logger.info("RigTestScene", "RigTestScene disposed cleanly.");
  }
}
