import { Scene, type AbstractMesh } from "@babylonjs/core";
import type { CharacterBodyType } from "../characters/CharacterAssetProfile";
import { PlayerCharacterController } from "../characters/PlayerCharacterController";
import { FreeCameraController } from "../camera/FreeCameraController";
import { ArenaBoundary } from "../environment/ArenaBoundary";
import { ArenaLighting } from "../environment/ArenaLighting";
import { ArenaMaterials } from "../environment/ArenaMaterials";
import { ArenaNavigation } from "../environment/ArenaNavigation";
import { ArenaTerrain } from "../environment/ArenaTerrain";
import { ArenaValidator } from "../environment/ArenaValidator";
import { AtmosphericDetails } from "../environment/AtmosphericDetails";
import { AtmosphericSky } from "../environment/AtmosphericSky";
import { BattlefieldRuins } from "../environment/BattlefieldRuins";
import { ColiseumPlatforms } from "../environment/ColiseumPlatforms";
import { EnvironmentalPolish } from "../environment/EnvironmentalPolish";
import { RuinedStatues } from "../environment/RuinedStatues";
import { TempleArchitecture } from "../environment/TempleArchitecture";
import { TempleCollisions } from "../environment/TempleCollisions";
import { TempleMaterials } from "../environment/TempleMaterials";
import type { GraphicsConfig } from "../rendering/GraphicsSettings";
import { Logger } from "../utils/Logger";
import { ResourceTracker } from "../utils/ResourceTracker";
import { BaseScene } from "./BaseScene";

/**
 * Module 02A + 02B.1–02B.5 + 02C + 02D.5 — PvP Coliseum & Integrated GLB Player Scene:
 * - Preserves all approved arena terrain, architecture, platforms, ruins, polish, lighting & collisions
 * - Integrates the rigged & morphed humanoid GLB onto the Rapier-driven PlayerCharacterController
 * - Retains Rapier capsule authority and safe automatic fallback if GLB loading fails
 * - Provides optional lightweight runtime diagnostics & collider wireframe debug view
 */
export class ArenaScene extends BaseScene {
  private readonly resources = new ResourceTracker("ArenaScene");

  private cameraController: FreeCameraController | null = null;
  private player: PlayerCharacterController | null = null;
  private materials: ArenaMaterials | null = null;
  private terrain: ArenaTerrain | null = null;
  private templeMaterials: TempleMaterials | null = null;
  private boundary: ArenaBoundary | null = null;
  private temple: TempleArchitecture | null = null;
  private platforms: ColiseumPlatforms | null = null;
  private statues: RuinedStatues | null = null;
  private ruins: BattlefieldRuins | null = null;
  private polish: EnvironmentalPolish | null = null;
  private collisions: TempleCollisions | null = null;
  private sky: AtmosphericSky | null = null;
  private atmosphericDetails: AtmosphericDetails | null = null;
  private lighting: ArenaLighting | null = null;

  private arenaPrimaryShadowCasters: AbstractMesh[] = [];
  private arenaDetailShadowCasters: AbstractMesh[] = [];

  private diagPanelEl: HTMLDivElement | null = null;
  private diagBodyEl: HTMLDivElement | null = null;
  private diagAbort = new AbortController();
  private diagVisible = false;
  private diagRefreshAccum = 0;
  private staminaHudEl: HTMLDivElement | null = null;

  public async initialize(): Promise<void> {
    const engine = this.core.renderer.getEngine();
    const scene = new Scene(engine);
    this.scene = scene;
    this.core.physics.createWorld({ x: 0, y: -9.81, z: 0 });
  }

  public async load(): Promise<void> {
    if (!this.scene || this.disposed) return;
    const scene = this.scene;
    const config = this.core.quality.getEffectiveConfig();

    // 1. Third-person / exploration camera (Desktop + Mobile + Gamepad)
    this.cameraController = new FreeCameraController(scene, this.resources);
    this.cameraController.setViewDistance(config.viewDistance);

    // 2. Module 02A + 02B.2 PBR Terrain materials & seamless circular arena ground
    this.materials = new ArenaMaterials(scene, this.resources, config);
    this.terrain = new ArenaTerrain(
      scene,
      this.materials,
      this.resources,
      this.core.physics,
      config
    );

    // 3. Architectural & environmental polish PBR materials (world-planar UV2 cloud shadows)
    this.templeMaterials = new TempleMaterials(
      scene,
      this.materials,
      this.resources,
      config
    );

    // 4. Coliseum perimeter, North temple + sparse covers, platforms, statues, ruins & polish
    this.boundary = new ArenaBoundary(scene, this.templeMaterials, this.resources, config);
    this.temple = new TempleArchitecture(scene, this.templeMaterials, this.resources, config);
    this.platforms = new ColiseumPlatforms(scene, this.templeMaterials, this.resources, config);
    this.statues = new RuinedStatues(scene, this.templeMaterials, this.resources, config);
    this.ruins = new BattlefieldRuins(scene, this.templeMaterials, this.resources, config);
    this.polish = new EnvironmentalPolish(scene, this.templeMaterials, this.resources, config);

    // 5. Static Rapier3D collisions
    this.collisions = new TempleCollisions(this.core.physics);

    // 5B. Rapier kinematic player controller + Module 02D.5 GLB visual integration (default: male)
    this.player = new PlayerCharacterController(scene, this.core.physics, this.resources);
    this.cameraController.setFollowTarget(this.player.getPosition());
    await this.player.attachCharacterVisual(this.core.assets, "male");
    if (this.disposed) return;
    this.mountStaminaHud();

    // 6. Dynamic dual-backend (WGSL / GLSL) atmospheric sky, dust motes & lighting
    this.sky = new AtmosphericSky(
      scene,
      this.resources,
      this.core.eventBus,
      this.core.renderer.isWGSLSupported(),
      config
    );

    this.atmosphericDetails = new AtmosphericDetails(
      scene,
      this.sky,
      this.resources,
      config
    );

    this.lighting = new ArenaLighting(
      scene,
      this.sky,
      this.materials,
      this.resources,
      config
    );

    this.arenaPrimaryShadowCasters = [
      ...this.terrain.getShadowCasters(),
      ...this.boundary.getShadowCasters(),
      ...this.temple.getShadowCasters(),
      ...this.platforms.getShadowCasters(),
      ...this.statues.getShadowCasters(),
      ...this.ruins.getShadowCasters(),
      ...this.polish.getShadowCasters(),
    ];
    this.arenaDetailShadowCasters = [
      ...this.terrain.getDetailShadowCasters(),
      ...this.ruins.getDetailShadowCasters(),
      ...this.polish.getDetailShadowCasters(),
    ];
    this.refreshShadowCasters();

    // 7. Capability-checked post-processing pipeline + synchronized sun-angle exposure
    this.core.postProcessing.attach(scene, this.cameraController.camera, config);
    this.lighting.syncToSky();

    const unsubQuality = this.core.eventBus.on("graphics:qualityChanged", ({ config: nextCfg }) => {
      if (this.disposed) return;
      this.applyGraphicsConfig(nextCfg);
    });
    this.resources.trackCleanup(unsubQuality);

    const validation = ArenaValidator.run(
      scene,
      this.collisions.getSummary(),
      this.lighting.getActiveShadowCasterCount()
    );

    if (
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("debug") === "character"
    ) {
      this.setCharacterDiagnosticsVisible(true);
    }

    Logger.info("ArenaScene", "Module 02D.5 Character Runtime Integration & Locomotion Foundation loaded.", {
      resources: this.resources.getCounts(),
      collisions: this.collisions.getSummary(),
      validationPassed: validation.passed,
      playerDiagnostics: this.player.getDiagnostics(),
      pvpSpawns: ArenaNavigation.getPvPSpawnAnchors().length,
      flankingRoutes: ArenaNavigation.getFlankingRoutes().length,
    });
  }

  public onActivate(): void {
    if (this.scene && !this.scene.isDisposed) {
      this.core.performance.attachScene(this.scene);
    }
  }

  public fixedUpdate(fixedDeltaSec: number): void {
    this.player?.fixedUpdate(
      fixedDeltaSec,
      this.core.input,
      this.cameraController?.getYaw() ?? 0
    );
    this.core.physics.step(fixedDeltaSec);
    this.player?.syncVisual();
  }

  public update(deltaSec: number): void {
    const input = this.core.input;

    this.player?.updateVisuals(deltaSec);
    this.cameraController?.update(deltaSec, input);
    this.sky?.update(deltaSec);
    this.lighting?.update(deltaSec);

    if (this.diagVisible) {
      this.diagRefreshAccum += deltaSec;
      if (this.diagRefreshAccum >= 0.12) {
        this.diagRefreshAccum = 0;
        this.updateDiagnosticsContent();
      }
    }

    if (input.isActionJustPressed("cycleQuality")) {
      this.core.quality.cycleProfile();
    }
    if (input.isActionJustPressed("toggleEquipment")) this.player?.toggleEquipment();
    if (input.isActionJustPressed("toggleHud")) {
      this.core.hud.toggleVisibility();
    }
  }

  public getPlayerController(): PlayerCharacterController | null {
    return this.player;
  }

  public async setPlayerBodyType(bodyType: CharacterBodyType): Promise<void> {
    if (!this.player || this.disposed) return;
    await this.player.attachCharacterVisual(this.core.assets, bodyType);
    if (this.disposed) return;
    this.refreshShadowCasters();
    this.updateDiagnosticsContent();
  }

  public toggleCharacterDiagnostics(): boolean {
    this.setCharacterDiagnosticsVisible(!this.diagVisible);
    return this.diagVisible;
  }

  public setCharacterDiagnosticsVisible(visible: boolean): void {
    this.diagVisible = visible;
    if (visible) {
      this.mountDiagnosticsPanel();
      this.updateDiagnosticsContent();
    } else {
      this.unmountDiagnosticsPanel();
    }
  }

  public setSunElevation(deg: number): void {
    this.sky?.setSunElevation(deg);
    this.lighting?.syncToSky();
    this.atmosphericDetails?.syncToSky();
  }

  public setSunAzimuth(deg: number): void {
    this.sky?.setSunAzimuth(deg);
    this.lighting?.syncToSky();
    this.atmosphericDetails?.syncToSky();
  }

  public setCloudDensity(density: number): void {
    this.sky?.setCloudDensity(density);
    this.lighting?.syncToSky();
    this.atmosphericDetails?.syncToSky();
  }

  public setCameraSpeed(speed: number): void {
    this.cameraController?.setMoveSpeed(speed);
  }

  public resetCamera(): void {
    this.cameraController?.resetView();
  }

  private mountStaminaHud(): void {
    if (typeof document === "undefined" || this.staminaHudEl) return;
    document.getElementById("sb-arena-stamina-hud")?.remove();

    const root = document.createElement("div");
    root.id = "sb-arena-stamina-hud";
    root.style.position = "fixed";
    root.style.top = "16px";
    root.style.right = "18px";
    root.style.width = "min(220px, 38vw)";
    root.style.zIndex = "24";
    root.style.pointerEvents = "none";
    root.style.fontFamily = "var(--font-mono, monospace)";
    root.style.color = "#e5e7eb";
    root.style.textShadow = "0 1px 3px rgba(0,0,0,.9)";

    const label = document.createElement("div");
    label.textContent = "STAMINA";
    label.style.fontSize = "10px";
    label.style.fontWeight = "700";
    label.style.letterSpacing = ".16em";
    label.style.marginBottom = "5px";

    const track = document.createElement("div");
    track.style.height = "9px";
    track.style.overflow = "hidden";
    track.style.borderRadius = "999px";
    track.style.border = "1px solid rgba(226,232,240,.55)";
    track.style.background = "rgba(8,12,16,.78)";
    track.style.boxShadow = "0 2px 8px rgba(0,0,0,.45)";

    const fill = document.createElement("div");
    fill.id = "hud-stamina-fill";
    fill.style.width = "100%";
    fill.style.height = "100%";
    fill.style.borderRadius = "inherit";
    fill.style.background = "linear-gradient(90deg,#8b9e42,#bed65c)";
    fill.style.transition = "width 80ms linear, opacity 120ms linear";

    track.appendChild(fill);
    root.append(label, track);
    document.body.appendChild(root);
    this.staminaHudEl = root;
  }

  private unmountStaminaHud(): void {
    this.staminaHudEl?.remove();
    this.staminaHudEl = null;
  }

  private refreshShadowCasters(): void {
    if (!this.lighting) return;
    const playerCasters = this.player?.getShadowCasters() ?? [];
    this.lighting.setShadowCasters(
      [...this.arenaPrimaryShadowCasters, ...playerCasters],
      this.arenaDetailShadowCasters
    );
  }

  private mountDiagnosticsPanel(): void {
    if (this.diagPanelEl) return;
    this.diagAbort = new AbortController();
    const { signal } = this.diagAbort;

    const panel = document.createElement("div");
    panel.className = "hud-panel";
    panel.style.position = "fixed";
    panel.style.left = "12px";
    panel.style.bottom = "52px";
    panel.style.width = "318px";
    panel.style.zIndex = "28";
    panel.style.pointerEvents = "auto";
    panel.style.fontFamily = "var(--font-mono)";
    panel.style.fontSize = "10px";
    panel.style.lineHeight = "1.45";

    panel.innerHTML = `
      <div class="hud-brand" style="margin-bottom:5px;font-size:10px;">CHARACTER RUNTIME DIAGNOSTICS // 02D.6.2</div>
      <div id="sb-char-diag-body"></div>
      <div class="btn-group" style="margin-top:6px;gap:4px;">
        <button id="sb-diag-collider" type="button" class="sb-btn" style="padding:3px 6px;font-size:10px;">Show Collider</button>

      </div>
    `;

    panel.querySelector<HTMLButtonElement>("#sb-diag-collider")?.addEventListener(
      "click",
      () => {
        if (!this.player) return;
        this.player.setColliderDebugVisible(!this.player.isColliderDebugVisible());
        this.updateDiagnosticsContent();
      },
      { signal }
    );
    
    

    document.body.appendChild(panel);
    this.diagPanelEl = panel;
    this.diagBodyEl = panel.querySelector<HTMLDivElement>("#sb-char-diag-body");
  }

  private updateDiagnosticsContent(): void {
    if (!this.diagBodyEl || !this.player) return;
    const d = this.player.getDiagnostics();
    const fmt = (v: { x: number; y: number; z: number }) =>
      `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;

    this.diagBodyEl.innerHTML = `
      <div>Profile: <strong>${d.bodyType.toUpperCase()}</strong> &middot; GLB: <strong style="color:${d.glbLoaded ? "#52c48c" : "#e05252"}">${d.glbLoaded ? "ACTIVE" : "FALLBACK CAPSULE"}</strong></div>
      <div>Skeleton: <strong>${d.skeletonCompatible ? "PASS (23)" : "FAIL"}</strong> &middot; Morphs: <strong>B:${d.bodyMorphTargetCount}/38 E:${d.eyeMorphTargetCount}/8 (${d.morphCompatible ? "OK" : "FAIL"})</strong></div>
      <div>State: <strong>${d.advancedState.toUpperCase()}</strong> [${d.directionSector}] &middot; Act/Des: <strong>${d.actualHorizontalSpeed.toFixed(2)}/${d.desiredSpeed.toFixed(2)} m/s</strong></div>
      <div>Pivot: <strong>${d.turnClassification.toUpperCase()}</strong> &middot; Step: ${(d.stepDistanceMeters * 100).toFixed(1)}cm ${d.physicallyBlocked ? '<strong style="color:#e05252">[BLOCKED]</strong>' : ''}</div>
      <div>Phase: <strong>${d.cyclePhase.toFixed(2)}</strong> &middot; Foot: <strong>${d.supportFoot.toUpperCase()}</strong> &middot; Crouch: <strong>${d.crouching ? "ON" : "OFF"}</strong> &middot; Strafe: <strong>${d.strafeMode ? "ON" : "OFF"}</strong></div>
      <div>Anim Mode: <strong>${d.animationMode.toUpperCase()}</strong> &middot; Clip: <strong>${d.activeAnimationGroup ?? "none"}</strong></div>
      <div>Collider: ${fmt(d.colliderPosition)}</div>
      <div>VisualRoot: ${fmt(d.visualRootPosition)}</div>
      <div>Foot-Ground &Delta;Y: <strong>${(d.footToGroundDeltaMeters * 100).toFixed(1)} cm</strong></div>
    `;

    const colBtn = this.diagPanelEl?.querySelector<HTMLButtonElement>("#sb-diag-collider");
    if (colBtn) {
      colBtn.classList.toggle("sb-btn-primary", d.colliderDebugVisible);
      colBtn.textContent = d.colliderDebugVisible ? "Hide Collider" : "Show Collider";
    }
  }

  private unmountDiagnosticsPanel(): void {
    this.diagAbort.abort();
    if (this.diagPanelEl) {
      this.diagPanelEl.remove();
      this.diagPanelEl = null;
      this.diagBodyEl = null;
    }
  }

  private applyGraphicsConfig(config: GraphicsConfig): void {
    this.cameraController?.setViewDistance(config.viewDistance);
    this.materials?.applyQualityConfig(config);
    this.terrain?.applyQualityConfig(config);
    this.templeMaterials?.applyQualityConfig(config);
    this.boundary?.applyQualityConfig(config);
    this.temple?.applyQualityConfig(config);
    this.platforms?.applyQualityConfig(config);
    this.statues?.applyQualityConfig(config);
    this.ruins?.applyQualityConfig(config);
    this.polish?.applyQualityConfig(config);
    this.sky?.applyQualityConfig(config);
    this.atmosphericDetails?.applyQualityConfig(config);
    this.lighting?.applyQualityConfig(config);
    this.core.postProcessing.applyConfig(config);
    this.lighting?.syncToSky();
  }

  public onDeactivate(): void {
    this.unmountDiagnosticsPanel();
    this.core.performance.detachScene();
    this.core.postProcessing.dispose();
  }

  public override dispose(): void {
    super.dispose();
    this.unmountDiagnosticsPanel();
    this.unmountStaminaHud();
    this.lighting?.dispose();
    this.atmosphericDetails?.dispose();
    this.sky?.dispose();
    this.polish?.dispose();
    this.ruins?.dispose();
    this.statues?.dispose();
    this.platforms?.dispose();
    this.temple?.dispose();
    this.boundary?.dispose();
    this.terrain?.dispose();

    this.player?.dispose();
    this.player = null;
    this.arenaPrimaryShadowCasters = [];
    this.arenaDetailShadowCasters = [];
    this.core.physics.clearWorld();
    this.resources.disposeAll();

    this.lighting = null;
    this.atmosphericDetails = null;
    this.sky = null;
    this.collisions = null;
    this.polish = null;
    this.ruins = null;
    this.statues = null;
    this.platforms = null;
    this.temple = null;
    this.boundary = null;
    this.templeMaterials = null;
    this.terrain = null;
    this.materials = null;
    this.cameraController = null;

    if (this.scene && !this.scene.isDisposed) {
      this.scene.dispose();
    }
    this.scene = null;
    Logger.info("ArenaScene", "ArenaScene resources cleanly disposed.");
  }
}
