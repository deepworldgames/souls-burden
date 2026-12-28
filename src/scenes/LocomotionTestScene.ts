import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  ShadowGenerator,
  Vector3,
} from "@babylonjs/core";
import { FreeCameraController } from "../camera/FreeCameraController";
import type { CharacterBodyType } from "../characters/CharacterAssetProfile";
import type { CharacterMorphPresetId } from "../characters/CharacterMorphProfile";
import {
  PlayerCharacterController,
  type ProgrammaticMovementCommand,
} from "../characters/PlayerCharacterController";
import { SHADOW_MAP_SIZE, type GraphicsConfig } from "../rendering/GraphicsSettings";
import { Logger } from "../utils/Logger";
import { ResourceTracker } from "../utils/ResourceTracker";
import { BaseScene } from "./BaseScene";

type ShowcaseModeId =
  | "manual"
  | "walk"
  | "run"
  | "sprint"
  | "strafe_l"
  | "strafe_r"
  | "strafe_back"
  | "pivot"
  | "stop"
  | "jump"
  | "backstep"
  | "dodge"
  | "crouch_idle"
  | "crouch_walk"
  | "crouch_run"
  | "crouch_sprint"
  | "crouch_strafe";

const SHOWCASE_BUTTONS: ReadonlyArray<{ id: ShowcaseModeId; label: string }> = [
  { id: "manual", label: "Manual (Play)" },
  { id: "walk", label: "Walk" },
  { id: "run", label: "Run" },
  { id: "sprint", label: "Sprint" },
  { id: "strafe_l", label: "Strafe L" },
  { id: "strafe_r", label: "Strafe R" },
  { id: "strafe_back", label: "Strafe Back" },
  { id: "pivot", label: "Pivot 180°" },
  { id: "stop", label: "Stop" },
  { id: "jump", label: "Jump" },
  { id: "backstep", label: "Backstep" },
  { id: "dodge", label: "Dodge Roll" },
  { id: "crouch_idle", label: "Crouch Idle" },
  { id: "crouch_walk", label: "Crouch Walk" },
  { id: "crouch_run", label: "Crouch Run" },
  { id: "crouch_sprint", label: "Crouch Sprint" },
  { id: "crouch_strafe", label: "Crouch Strafe" },
];

/**
 * Module 02D.6 Dedicated Locomotion & Animation Test Scene (`?scene=locomotion-test`):
 * - Flat metric test floor + navigable ramp + overhead crouch-clearance beam (1.42m underside)
 * - Supports live player control AND one-click manual showcase triggers for every
 *   locomotion category (Walk, Run, Sprint, Strafe, Pivot, Stop, Jump, Backstep,
 *   Dodge, Crouch, Crouch Strafe) on both Male & Female characters + Morph presets
 * - Displays live optional diagnostics for all 12 metrics specified in Part 18
 */
export class LocomotionTestScene extends BaseScene {
  private readonly resources = new ResourceTracker("LocomotionTestScene");

  private cameraController: FreeCameraController | null = null;
  private player: PlayerCharacterController | null = null;
  private sunLight: DirectionalLight | null = null;
  private shadowGenerator: ShadowGenerator | null = null;

  private showcaseMode: ShowcaseModeId = "manual";
  private showcaseTimer = 0;
  private showDiagnostics = true;
  private diagAccum = 0;

  private panelEl: HTMLDivElement | null = null;
  private diagEl: HTMLDivElement | null = null;
  private panelAbort = new AbortController();

  private static sampleStudioFloorHeight(x: number, z: number): number {
    // Navigable ramp along +X (x in [5..11], z in [-3..3]) rising 0m -> 1.2m
    if (x >= 5 && x <= 11 && z >= -3 && z <= 3) {
      return ((x - 5) / 6) * 1.2;
    }
    if (x > 11 && x <= 15 && z >= -3 && z <= 3) {
      return 1.2;
    }
    return 0;
  }

  public async initialize(): Promise<void> {
    const engine = this.core.renderer.getEngine();
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.055, 0.065, 0.09, 1.0);
    this.scene = scene;
    this.core.physics.createWorld({ x: 0, y: -9.81, z: 0 });
  }

  public async load(): Promise<void> {
    if (!this.scene || this.disposed) return;
    const scene = this.scene;
    const cfg = this.core.quality.getEffectiveConfig();

    this.cameraController = new FreeCameraController(scene, this.resources);
    this.cameraController.setViewDistance(cfg.viewDistance);

    // Lighting
    const hemi = this.resources.trackLight(
      new HemisphericLight("sb-loco-hemi", new Vector3(0, 1, 0), scene)
    );
    hemi.intensity = 0.65;
    hemi.diffuse = new Color3(0.76, 0.82, 0.92);
    hemi.groundColor = new Color3(0.18, 0.16, 0.14);

    const sun = this.resources.trackLight(
      new DirectionalLight("sb-loco-sun", new Vector3(-0.45, -0.82, -0.55).normalize(), scene)
    );
    sun.position = new Vector3(10, 18, 12);
    sun.intensity = 2.25;
    sun.diffuse = new Color3(1.0, 0.94, 0.86);
    this.sunLight = sun;

    // 1. Metric Floor (80m x 80m) + Rapier static floor collider
    const floor = this.resources.trackMesh(
      MeshBuilder.CreateGround("sb-loco-floor", { width: 80, height: 80, subdivisions: 2 }, scene)
    );
    floor.receiveShadows = true;
    const gridTex = this.resources.trackTexture(
      new DynamicTexture("sb-loco-grid", { width: 512, height: 512 }, scene, true)
    );
    const ctx = gridTex.getContext();
    ctx.fillStyle = "#171b23";
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = "#2b3446";
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
    }
    gridTex.update();
    gridTex.uScale = 20;
    gridTex.vScale = 20;
    const floorMat = this.resources.trackMaterial(new PBRMaterial("sb-loco-floor-mat", scene));
    floorMat.albedoTexture = gridTex;
    floorMat.metallic = 0.05;
    floorMat.roughness = 0.88;
    floor.material = floorMat;

    this.core.physics.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 40, y: 0.5, z: 40 });

    // 2. Navigable slope ramp + elevated landing deck (tests slope foot alignment!)
    const stoneMat = this.resources.trackMaterial(new PBRMaterial("sb-loco-stone", scene));
    stoneMat.albedoColor = new Color3(0.32, 0.34, 0.38);
    stoneMat.metallic = 0.05;
    stoneMat.roughness = 0.85;

    const rampSlopeRad = Math.atan2(1.2, 6.0);
    const rampLen = Math.hypot(6.0, 1.2);
    const ramp = this.resources.trackMesh(
      MeshBuilder.CreateBox("sb-loco-ramp", { width: rampLen, height: 0.24, depth: 6.0 }, scene)
    );
    ramp.position.set(8.0, 0.48, 0);
    ramp.rotationQuaternion = Quaternion.RotationAxis(Vector3.Forward(), rampSlopeRad);
    ramp.receiveShadows = true;
    ramp.material = stoneMat;
    this.core.physics.addStaticOrientedBox(
      { x: 8.0, y: 0.48, z: 0 },
      { x: rampLen * 0.5, y: 0.12, z: 3.0 },
      {
        x: ramp.rotationQuaternion.x,
        y: ramp.rotationQuaternion.y,
        z: ramp.rotationQuaternion.z,
        w: ramp.rotationQuaternion.w,
      }
    );

    const deck = this.resources.trackMesh(
      MeshBuilder.CreateBox("sb-loco-deck", { width: 4.0, height: 1.2, depth: 6.0 }, scene)
    );
    deck.position.set(13.0, 0.6, 0);
    deck.receiveShadows = true;
    deck.material = stoneMat;
    this.core.physics.addStaticBox({ x: 13.0, y: 0.6, z: 0 }, { x: 2.0, y: 0.6, z: 3.0 });

    // 3. Overhead Crouch-Clearance Gate (underside at Y = 1.42m: blocks standing 1.72m, clears crouched 1.16m!)
    const beamMat = this.resources.trackMaterial(new PBRMaterial("sb-loco-beam", scene));
    beamMat.albedoColor = new Color3(0.48, 0.34, 0.22);
    beamMat.metallic = 0.12;
    beamMat.roughness = 0.72;

    const beam = this.resources.trackMesh(
      MeshBuilder.CreateBox("sb-loco-crouch-beam", { width: 5.0, height: 0.36, depth: 1.6 }, scene)
    );
    beam.position.set(-6.0, 1.60, 0);
    beam.material = beamMat;
    this.core.physics.addStaticBox({ x: -6.0, y: 1.60, z: 0 }, { x: 2.5, y: 0.18, z: 0.8 });

    // 3B. Solid Wall-Block Test Barrier (z = 7.0m: verify phase freezes when running into wall!)
    const wall = this.resources.trackMesh(
      MeshBuilder.CreateBox("sb-loco-test-wall", { width: 8.0, height: 3.0, depth: 0.6 }, scene)
    );
    wall.position.set(0, 1.5, 7.0);
    wall.receiveShadows = true;
    wall.material = stoneMat;
    this.core.physics.addStaticBox({ x: 0, y: 1.5, z: 7.0 }, { x: 4.0, y: 1.5, z: 0.3 });

    // 4. Player Character Controller (Rapier-driven + Male GLB default)
    this.player = new PlayerCharacterController(scene, this.core.physics, this.resources, {
      spawnX: 0,
      spawnZ: 0,
      heightSampler: LocomotionTestScene.sampleStudioFloorHeight,
    });
    this.cameraController.setFollowTarget(this.player.getPosition());
    await this.player.attachCharacterVisual(this.core.assets, "male");
    if (this.disposed) return;

    this.core.postProcessing.attach(scene, this.cameraController.camera, cfg);
    this.rebuildShadows(cfg);

    const unsubQuality = this.core.eventBus.on("graphics:qualityChanged", ({ config }) => {
      if (this.disposed) return;
      this.rebuildShadows(config);
      this.core.postProcessing.applyConfig(config);
    });
    this.resources.trackCleanup(unsubQuality);

    this.mountTestPanel();
    Logger.info("LocomotionTestScene", "Module 02D.6 Locomotion Test Scene ready.");
  }

  public onActivate(): void {
    if (this.scene && !this.scene.isDisposed) {
      this.core.performance.attachScene(this.scene);
    }
  }

  public fixedUpdate(fixedDeltaSec: number): void {
    if (!this.player) return;

    this.updateShowcaseCommand(fixedDeltaSec);

    this.player.fixedUpdate(
      fixedDeltaSec,
      this.core.input,
      this.cameraController?.getYaw() ?? 0
    );
    this.core.physics.step(fixedDeltaSec);
    this.player.syncVisual();
  }

  public update(deltaSec: number): void {
    this.player?.updateVisuals(deltaSec);
    this.cameraController?.update(deltaSec, this.core.input);

    if (this.showDiagnostics) {
      this.diagAccum += deltaSec;
      if (this.diagAccum >= 0.08) {
        this.diagAccum = 0;
        this.refreshDiagnostics();
      }
    }

    if (this.core.input.isActionJustPressed("cycleQuality")) {
      this.core.quality.cycleProfile();
    }
    if (this.core.input.isActionJustPressed("toggleHud")) {
      this.core.hud.toggleVisibility();
    }
  }

  private setShowcaseMode(mode: ShowcaseModeId): void {
    this.showcaseMode = mode;
    this.showcaseTimer = 0;
    if (mode === "manual") {
      this.player?.setProgrammaticCommand(null);
    }
    this.updateActiveButtons();
  }

  private updateShowcaseCommand(dt: number): void {
    if (!this.player || this.showcaseMode === "manual") return;
    this.showcaseTimer += dt;
    const camYaw = this.cameraController?.getYaw() ?? 0;
    let cmd: ProgrammaticMovementCommand = { moveX: 0, moveY: 0, cameraYaw: camYaw };

    switch (this.showcaseMode) {
      case "walk":
        cmd = { moveX: 0, moveY: 1, walkMode: true, crouch: false, strafeMode: false, cameraYaw: camYaw };
        break;
      case "run":
        cmd = { moveX: 0, moveY: 1, walkMode: false, sprint: false, crouch: false, strafeMode: false, cameraYaw: camYaw };
        break;
      case "sprint":
        cmd = { moveX: 0, moveY: 1, sprint: true, crouch: false, strafeMode: false, cameraYaw: camYaw };
        break;
      case "strafe_l":
        cmd = { moveX: -1, moveY: 0, crouch: false, strafeMode: true, cameraYaw: camYaw };
        break;
      case "strafe_r":
        cmd = { moveX: 1, moveY: 0, crouch: false, strafeMode: true, cameraYaw: camYaw };
        break;
      case "strafe_back":
        cmd = { moveX: 0, moveY: -1, crouch: false, strafeMode: true, cameraYaw: camYaw };
        break;
      case "pivot": {
        const dirY = Math.floor(this.showcaseTimer / 1.4) % 2 === 0 ? 1 : -1;
        cmd = { moveX: 0, moveY: dirY, sprint: true, crouch: false, strafeMode: false, cameraYaw: camYaw };
        break;
      }
      case "stop": {
        const runPhase = (this.showcaseTimer % 2.4) < 1.2;
        cmd = { moveX: 0, moveY: runPhase ? 1 : 0, sprint: runPhase, crouch: false, strafeMode: false, cameraYaw: camYaw };
        break;
      }
      case "jump": {
        const fireJump = this.showcaseTimer % 1.6 < dt * 1.5;
        cmd = { moveX: 0, moveY: 0.75, jump: fireJump, crouch: false, strafeMode: false, cameraYaw: camYaw };
        break;
      }
      case "backstep": {
        const fire = this.showcaseTimer % 1.4 < dt * 1.5;
        cmd = { moveX: 0, moveY: 0, dodge: fire, crouch: false, strafeMode: false, cameraYaw: camYaw };
        break;
      }
      case "dodge": {
        const fire = this.showcaseTimer % 1.4 < dt * 1.5;
        cmd = { moveX: 0, moveY: 1, dodge: fire, crouch: false, strafeMode: false, cameraYaw: camYaw };
        break;
      }
      case "crouch_idle":
        cmd = { moveX: 0, moveY: 0, crouch: true, strafeMode: false, cameraYaw: camYaw };
        break;
      case "crouch_walk":
        cmd = { moveX: 0, moveY: 1, walkMode: true, crouch: true, strafeMode: false, cameraYaw: camYaw };
        break;
      case "crouch_run":
        cmd = { moveX: 0, moveY: 1, sprint: false, crouch: true, strafeMode: false, cameraYaw: camYaw };
        break;
      case "crouch_sprint":
        cmd = { moveX: 0, moveY: 1, sprint: true, crouch: true, strafeMode: false, cameraYaw: camYaw };
        break;
      case "crouch_strafe": {
        const sx = Math.floor(this.showcaseTimer / 1.8) % 2 === 0 ? 1 : -1;
        cmd = { moveX: sx, moveY: 0, crouch: true, strafeMode: true, cameraYaw: camYaw };
        break;
      }
    }

    this.player.setProgrammaticCommand(cmd);
  }

  private async switchBodyType(body: CharacterBodyType): Promise<void> {
    if (!this.player || this.disposed) return;
    await this.player.attachCharacterVisual(this.core.assets, body);
    if (this.disposed) return;
    this.rebuildShadows(this.core.quality.getEffectiveConfig());
    this.updateActiveButtons();
    this.refreshDiagnostics();
  }

  private applyMorphPreset(preset: CharacterMorphPresetId): void {
    const mc = this.player?.getMorphController();
    if (!mc) return;
    mc.applyPreset(preset);
    this.player?.applyMorphValues(mc.exportState());
  }

  private mountTestPanel(): void {
    this.unmountTestPanel();
    this.panelAbort = new AbortController();
    const { signal } = this.panelAbort;

    const panel = document.createElement("div");
    panel.className = "hud-panel";
    panel.style.position = "fixed";
    panel.style.left = "12px";
    panel.style.top = "66px";
    panel.style.bottom = "48px";
    panel.style.width = "332px";
    panel.style.zIndex = "32";
    panel.style.display = "flex";
    panel.style.flexDirection = "column";
    panel.style.gap = "6px";
    panel.style.overflowY = "auto";
    panel.style.pointerEvents = "auto";

    const modeButtons = SHOWCASE_BUTTONS.map(
      (b) =>
        `<button type="button" class="sb-btn" style="padding:3px 6px;font-size:10px;" data-mode="${b.id}">${b.label}</button>`
    ).join("");

    panel.innerHTML = `
      <div class="hud-brand" style="font-size:11px;">LOCOMOTION &amp; ANIMATION LAB // M02D.6.2</div>
      <div class="btn-group" style="gap:4px;">
        <button type="button" class="sb-btn" style="padding:3px 6px;font-size:10px;" data-preset="default">Neutral</button>
        <button type="button" class="sb-btn" style="padding:3px 6px;font-size:10px;" data-preset="heavy_warden">Colossal</button>
        <button type="button" class="sb-btn" style="padding:3px 6px;font-size:10px;" data-action="collider">Collider</button>
        <button type="button" class="sb-btn" style="padding:3px 6px;font-size:10px;" data-action="diag">Diag</button>
      </div>
      <div style="font-size:10px;opacity:0.78;">Triggers (or Play: WASD / Alt=Walk / Shift=Sprint / C=Crouch / Ctrl=Dodge / Tab or RMB=Strafe / Space=Jump)</div>
      <div class="btn-group" style="gap:4px;">${modeButtons}</div>
      <div id="sb-loco-diag" style="font-family:var(--font-mono);font-size:10px;line-height:1.42;border-top:1px solid rgba(255,255,255,0.1);padding-top:6px;"></div>
    `;

    panel.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.mode as ShowcaseModeId | undefined;
        if (mode) this.setShowcaseMode(mode);
      }, { signal });
    });
    panel.querySelectorAll<HTMLButtonElement>("[data-body]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const body = btn.dataset.body as CharacterBodyType | undefined;
        if (body) void this.switchBodyType(body);
      }, { signal });
    });
    panel.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = btn.dataset.preset as CharacterMorphPresetId | undefined;
        if (preset) this.applyMorphPreset(preset);
      }, { signal });
    });
    panel.querySelector<HTMLButtonElement>('[data-action="collider"]')?.addEventListener("click", () => {
      if (!this.player) return;
      this.player.setColliderDebugVisible(!this.player.isColliderDebugVisible());
      this.updateActiveButtons();
    }, { signal });
    panel.querySelector<HTMLButtonElement>('[data-action="diag"]')?.addEventListener("click", () => {
      this.showDiagnostics = !this.showDiagnostics;
      if (this.diagEl) this.diagEl.style.display = this.showDiagnostics ? "block" : "none";
      this.updateActiveButtons();
    }, { signal });

    document.body.appendChild(panel);
    this.panelEl = panel;
    this.diagEl = panel.querySelector<HTMLDivElement>("#sb-loco-diag");
    this.updateActiveButtons();
    this.refreshDiagnostics();
  }

  private refreshDiagnostics(): void {
    if (!this.diagEl || !this.player) return;
    const d = this.player.getDiagnostics();
    const fp = this.player.getAnimationController()?.getFootPlacementDiagnostics();
    this.diagEl.innerHTML = `
      <div>State: <strong>${d.advancedState.toUpperCase()}</strong> (core: ${d.locomotionState})</div>
      <div>Input: <strong>${(d.inputIntensity * 100).toFixed(0)}%</strong> &middot; Desired: <strong>${d.desiredSpeed.toFixed(2)} m/s</strong></div>
      <div>Actual H/V: <strong>${d.actualHorizontalSpeed.toFixed(2)}</strong> / <strong>${d.verticalSpeed.toFixed(2)} m/s</strong> ${d.physicallyBlocked ? '<strong style="color:#e05252">[WALL BLOCKED]</strong>' : ''}</div>
      <div>Step Dist: <strong>${(d.stepDistanceMeters * 100).toFixed(2)} cm</strong> &middot; Local: (${d.localMoveX.toFixed(2)}, ${d.localMoveZ.toFixed(2)}) [${d.directionSector}]</div>
      <div>Turn/Pivot: <strong>${d.turnClassification.toUpperCase()}</strong> &middot; Yaw: ${((d.facingYaw * 180) / Math.PI).toFixed(1)}&deg; (${d.angularVelocityRad.toFixed(2)} r/s)</div>
      <div>Cycle Phase: <strong>${d.cyclePhase.toFixed(2)}</strong> &middot; Support: <strong>${d.supportFoot.toUpperCase()}</strong></div>
      <div>Contact: <strong>${d.grounded ? "GROUNDED" : "AIRBORNE"}</strong> &middot; Foot &Delta;Y: ${(d.footToGroundDeltaMeters * 100).toFixed(1)} cm</div>
      <div>Crouch: <strong>${d.crouching ? "ON" : "OFF"}</strong> (${d.capsuleHeightMeters.toFixed(2)}m) &middot; Strafe: <strong>${d.strafeMode ? "ON" : "OFF"}</strong></div>
      <div>Anim Driver: <strong>${d.animationMode.toUpperCase()}</strong> &middot; Clip: ${d.activeAnimationGroup ?? "none"}</div>
      <div>Slope Pitch/Roll: ${fp ? `${((fp.slopePitchRad * 180) / Math.PI).toFixed(1)}° / ${((fp.slopeRollRad * 180) / Math.PI).toFixed(1)}°` : "n/a"}</div>
    `;
  }

  private updateActiveButtons(): void {
    if (!this.panelEl || !this.player) return;
    const body = this.player.getBodyType();
    this.panelEl.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => {
      b.classList.toggle("sb-btn-primary", b.dataset.mode === this.showcaseMode);
    });
    this.panelEl.querySelectorAll<HTMLButtonElement>("[data-body]").forEach((b) => {
      b.classList.toggle("sb-btn-primary", b.dataset.body === body);
    });
    this.panelEl
      .querySelector<HTMLButtonElement>('[data-action="collider"]')
      ?.classList.toggle("sb-btn-primary", this.player.isColliderDebugVisible());
    this.panelEl
      .querySelector<HTMLButtonElement>('[data-action="diag"]')
      ?.classList.toggle("sb-btn-primary", this.showDiagnostics);
  }

  private unmountTestPanel(): void {
    this.panelAbort.abort();
    if (this.panelEl) {
      this.panelEl.remove();
      this.panelEl = null;
      this.diagEl = null;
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
      for (const caster of this.player?.getShadowCasters() ?? []) {
        if (!caster.isDisposed()) sg.addShadowCaster(caster, false);
      }
      this.shadowGenerator = sg;
    } catch (err) {
      Logger.warn("LocomotionTestScene", "Failed to build ShadowGenerator.", err);
    }
  }

  public onDeactivate(): void {
    this.unmountTestPanel();
    this.core.performance.detachScene();
    this.core.postProcessing.dispose();
  }

  public override dispose(): void {
    super.dispose();
    this.unmountTestPanel();
    this.player?.dispose();
    this.player = null;
    this.core.physics.clearWorld();
    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }
    this.resources.disposeAll();
    this.sunLight = null;
    this.cameraController = null;
    if (this.scene && !this.scene.isDisposed) {
      this.scene.dispose();
    }
    this.scene = null;
    Logger.info("LocomotionTestScene", "LocomotionTestScene disposed cleanly.");
  }
}
