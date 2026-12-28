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
import { CharacterAppearanceController } from "../characters/CharacterAppearanceController";
import type { CharacterBodyType } from "../characters/CharacterAssetProfile";
import {
  CREATOR_CATEGORIES,
  CREATOR_CONTROLS,
  type CreatorCategoryId,
} from "../characters/CharacterCreatorSchema";
import {
  CharacterModelLoader,
  type CharacterModelLoadResult,
} from "../characters/CharacterModelLoader";
import { CharacterMorphController } from "../characters/CharacterMorphController";
import {
  CHARACTER_MORPH_PRESETS,
  type CharacterMorphPresetId,
  type HumanoidMorphTargetId,
} from "../characters/CharacterMorphProfile";
import {
  CharacterMorphTester,
  type CharacterMorphAuditReport,
  type MorphRigCombinedAuditReport,
} from "../characters/CharacterMorphTester";
import {
  CharacterRigTester,
  type RigTestPoseId,
} from "../characters/CharacterRigTester";
import { SHADOW_MAP_SIZE, type GraphicsConfig } from "../rendering/GraphicsSettings";
import { Logger } from "../utils/Logger";
import { ResourceTracker } from "../utils/ResourceTracker";
import { BaseScene } from "./BaseScene";

const MORPH_STORAGE_KEY = "sb_character_morphs_v1";

interface LoadedMaleCreatorRig {
  readonly bodyType: CharacterBodyType;
  readonly anchor: TransformNode;
  readonly loadResult: CharacterModelLoadResult;
  readonly morphController: CharacterMorphController;
  readonly appearanceController: CharacterAppearanceController;
  readonly morphAudit: CharacterMorphAuditReport;
  readonly combinedAudit: MorphRigCombinedAuditReport;
  readonly rigTester: CharacterRigTester | null;
}

const POSE_BUTTONS: ReadonlyArray<{ id: RigTestPoseId; label: string }> = [
  { id: "bind", label: "Bind" },
  { id: "arms_raise", label: "Shoulders" },
  { id: "elbow_curl", label: "Elbows" },
  { id: "combat_squat", label: "Squat" },
  { id: "spine_twist", label: "Spine" },
  { id: "walk_cycle", label: "Walk" },
];

/**
 * Soul's Burden Character Creator & Morph Validator (Male-Only Consolidation):
 * - Loads the complete pre-assembled Male character directly (no gender selector)
 * - Integrates 8 real-time categories (Corpo, Rosto, Olhos, Nariz, Boca, Sobrancelhas, Cabelo, Pele)
 * - Drives both 38+8 glTF morph targets and PBR skin/eyes/hair/eyebrows in real time
 * - Persists character customization to localStorage and preserves rig compatibility
 */
export class MorphTestScene extends BaseScene {
  private readonly resources = new ResourceTracker("MorphTestScene");

  private camera: ArcRotateCamera | null = null;
  private sunLight: DirectionalLight | null = null;
  private shadowGenerator: ShadowGenerator | null = null;
  private modelLoader: CharacterModelLoader | null = null;

  private character: LoadedMaleCreatorRig | null = null;
  private activeCategory: CreatorCategoryId = "rosto";
  private activePose: RigTestPoseId = "bind";

  private panelEl: HTMLDivElement | null = null;
  private controlListEl: HTMLDivElement | null = null;
  private panelAbort = new AbortController();

  public async initialize(): Promise<void> {
    const engine = this.core.renderer.getEngine();
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.055, 0.065, 0.095, 1.0);
    this.scene = scene;
    this.core.physics.createWorld({ x: 0, y: -9.81, z: 0 });
  }

  public async load(): Promise<void> {
    if (!this.scene || this.disposed) return;
    const scene = this.scene;

    const camera = this.resources.trackCamera(
      new ArcRotateCamera(
        "sb-morph-test-camera",
        Math.PI * 0.5,
        Math.PI * 0.44,
        2.85,
        new Vector3(0.22, 0.96, 0),
        scene
      )
    );
    camera.fov = 0.68;
    camera.minZ = 0.08;
    camera.maxZ = 120;
    camera.lowerBetaLimit = 0.12;
    camera.upperBetaLimit = Math.PI * 0.495;
    camera.lowerRadiusLimit = 0.55;
    camera.upperRadiusLimit = 9.0;
    scene.activeCamera = camera;
    this.camera = camera;

    const hemi = this.resources.trackLight(
      new HemisphericLight("sb-morph-hemi", new Vector3(0, 1, 0), scene)
    );
    hemi.intensity = 0.62;
    hemi.diffuse = new Color3(0.76, 0.82, 0.92);
    hemi.groundColor = new Color3(0.16, 0.14, 0.13);

    const sun = this.resources.trackLight(
      new DirectionalLight("sb-morph-key", new Vector3(-0.48, -0.78, -0.62).normalize(), scene)
    );
    sun.position = new Vector3(4.5, 8.2, 5.8);
    sun.intensity = 2.35;
    sun.diffuse = new Color3(1.0, 0.94, 0.86);
    this.sunLight = sun;

    const rim = this.resources.trackLight(
      new DirectionalLight("sb-morph-rim", new Vector3(0.55, -0.25, 0.8).normalize(), scene)
    );
    rim.intensity = 0.85;
    rim.diffuse = new Color3(0.55, 0.72, 0.96);

    const ground = this.resources.trackMesh(
      MeshBuilder.CreateDisc("sb-morph-floor", { radius: 8, tessellation: 48 }, scene)
    );
    ground.rotation.x = Math.PI * 0.5;
    ground.receiveShadows = true;
    const gridTex = this.resources.trackTexture(
      new DynamicTexture("sb-morph-grid", { width: 512, height: 512 }, scene, true)
    );
    const ctx = gridTex.getContext();
    ctx.fillStyle = "#151921";
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = "#283040";
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
    }
    gridTex.update();
    gridTex.uScale = 8;
    gridTex.vScale = 8;
    const groundMat = this.resources.trackMaterial(new PBRMaterial("sb-morph-floor-mat", scene));
    groundMat.albedoTexture = gridTex;
    groundMat.metallic = 0.05;
    groundMat.roughness = 0.88;
    ground.material = groundMat;

    // Load Male Character directly
    this.modelLoader = new CharacterModelLoader(this.core.assets, scene);
    const anchor = new TransformNode("sb-morph-anchor-male", scene);
    anchor.position.set(0, 0, 0);
    this.resources.trackDisposable(anchor);

    try {
      const loadResult = await this.modelLoader.load("male", anchor);
      if (this.disposed) return;

      const morphController = new CharacterMorphController("male", loadResult.meshes);
      const savedAppearance = CharacterAppearanceController.loadFromStorage();
      const appearanceController = new CharacterAppearanceController(
        scene,
        "male",
        loadResult.bodyMesh,
        loadResult.eyeMesh,
        loadResult.skeleton,
        {
          isMobile: this.core.renderer.getCapabilities().isMobile,
          ...(savedAppearance ?? {}),
        }
      );

      // Restore saved morphs if available
      try {
        const rawMorphs = window.localStorage.getItem(MORPH_STORAGE_KEY);
        if (rawMorphs) {
          morphController.applyValues(JSON.parse(rawMorphs) as Partial<Record<HumanoidMorphTargetId, number>>);
        }
      } catch {
        // Ignore storage errors
      }
      appearanceController.applyMorphValues(morphController.exportState());

      const morphAudit = CharacterMorphTester.audit(morphController, loadResult.meshes);
      const rigTester = loadResult.skeleton ? new CharacterRigTester(loadResult.skeleton) : null;
      const combinedAudit = CharacterMorphTester.auditMorphWithRig(
        morphController,
        rigTester,
        loadResult.meshes
      );

      this.character = {
        bodyType: "male",
        anchor,
        loadResult,
        morphController,
        appearanceController,
        morphAudit,
        combinedAudit,
        rigTester,
      };
    } catch (err) {
      Logger.error("MorphTestScene", "Failed to load male character.", err);
    }

    const cfg = this.core.quality.getEffectiveConfig();
    this.core.postProcessing.attach(scene, camera, cfg);
    this.rebuildShadows(cfg);

    const unsubQuality = this.core.eventBus.on("graphics:qualityChanged", ({ config }) => {
      if (this.disposed) return;
      this.rebuildShadows(config);
      this.core.postProcessing.applyConfig(config);
    });
    this.resources.trackCleanup(unsubQuality);

    this.mountCreatorPanel();
    this.focusCamera("head_closeup");
    Logger.info("MorphTestScene", "Male Character Creator Scene ready.");
  }

  public onActivate(): void {
    if (this.scene && !this.scene.isDisposed) {
      this.core.performance.attachScene(this.scene);
    }
  }

  public fixedUpdate(_fixedDeltaSec: number): void {}

  public update(deltaSec: number): void {
    this.character?.rigTester?.update(deltaSec);
    if (!this.camera) return;

    const input = this.core.input;
    const look = input.getLookDelta();
    const zoom = input.getAxis("zoom");

    if (look.x !== 0 || look.y !== 0) {
      this.camera.alpha -= look.x;
      this.camera.beta = Math.max(0.12, Math.min(Math.PI * 0.495, this.camera.beta - look.y));
    }
    if (zoom !== 0) {
      this.camera.radius = Math.max(0.55, Math.min(9.0, this.camera.radius + zoom * 0.25));
    }
    if (input.isActionJustPressed("resetCamera")) {
      this.focusCamera("full_body");
    }
    if (input.isActionJustPressed("cycleQuality")) {
      this.core.quality.cycleProfile();
    }
    if (input.isActionJustPressed("toggleHud")) {
      this.core.hud.toggleVisibility();
    }
  }

  private focusCamera(mode: "full_body" | "head_closeup"): void {
    if (!this.camera) return;
    if (mode === "head_closeup") {
      this.camera.target.set(0.08, 1.65, 0);
      this.camera.alpha = Math.PI * 0.5;
      this.camera.beta = Math.PI * 0.48;
      this.camera.radius = 0.85;
    } else {
      this.camera.target.set(0.22, 0.94, 0);
      this.camera.alpha = Math.PI * 0.5;
      this.camera.beta = Math.PI * 0.44;
      this.camera.radius = 2.85;
    }
  }

  private setActivePose(pose: RigTestPoseId): void {
    this.activePose = pose;
    this.character?.rigTester?.setPose(pose);
    this.updateActiveButtons();
  }

  private saveCharacter(): void {
    if (!this.character) return;
    this.character.appearanceController.saveToStorage();
    try {
      window.localStorage.setItem(
        MORPH_STORAGE_KEY,
        JSON.stringify(this.character.morphController.exportState())
      );
    } catch {
      // Ignore storage errors
    }
    Logger.info("MorphTestScene", "Male character customization saved.");
  }

  private mountCreatorPanel(): void {
    this.unmountCreatorPanel();
    this.panelAbort = new AbortController();
    const { signal } = this.panelAbort;

    const panel = document.createElement("div");
    panel.className = "hud-panel";
    panel.style.position = "fixed";
    panel.style.left = "12px";
    panel.style.top = "66px";
    panel.style.bottom = "48px";
    panel.style.width = "336px";
    panel.style.zIndex = "32";
    panel.style.display = "flex";
    panel.style.flexDirection = "column";
    panel.style.gap = "7px";
    panel.style.overflow = "hidden";
    panel.style.pointerEvents = "auto";

    const ch = this.character;
    const ok = ch ? ch.loadResult.compatible && ch.morphAudit.passed && ch.combinedAudit.passed : false;
    const auditSummary = ch
      ? `<div style="font-family:var(--font-mono);font-size:10px;line-height:1.35;">
          <strong style="color:${ok ? "#52c48c" : "#e05252"}">[${ok ? "PASS" : "WARN"}]</strong> MASCULINO (1.80m) &middot;
          morphs=${ch.morphAudit.verifiedTargets}/${ch.morphAudit.expectedTargets} &middot;
          eyes=${ch.morphAudit.eyeDeltaVerifiedTargets}/${ch.morphAudit.expectedEyeSyncedTargets} &middot;
          rig=${ch.combinedAudit.posesPassed}/${ch.combinedAudit.posesTested}
        </div>`
      : `<div style="font-size:10px;color:#e05252;">Erro ao carregar personagem masculino.</div>`;

    const catButtons = CREATOR_CATEGORIES.map(
      (cat) =>
        `<button type="button" class="sb-btn" style="padding:3px 6px;font-size:10px;" data-cat="${cat.id}">${cat.label}</button>`
    ).join("");

    const presetButtons = CHARACTER_MORPH_PRESETS.map(
      (preset) =>
        `<button type="button" class="sb-btn" style="padding:3px 6px;font-size:10px;" data-preset="${preset.id}">${preset.label}</button>`
    ).join("");

    const poseButtons = POSE_BUTTONS.map(
      (p) =>
        `<button type="button" class="sb-btn" style="padding:3px 6px;font-size:10px;" data-pose="${p.id}">${p.label}</button>`
    ).join("");

    panel.innerHTML = `
      <div class="hud-brand" style="font-size:11px;">CRIADOR DE PERSONAGEM // MASCULINO</div>
      <div>${auditSummary}</div>

      <div class="btn-group" style="gap:4px;">
        <button type="button" class="sb-btn" data-cam="head_closeup">Foco Rosto</button>
        <button type="button" class="sb-btn" data-cam="full_body">Corpo Inteiro</button>
        <button type="button" class="sb-btn sb-btn-primary" data-action="save">Salvar</button>
        <button type="button" class="sb-btn" data-action="random">Aleatório</button>
        <button type="button" class="sb-btn" data-action="reset">Resetar</button>
      </div>

      <div class="btn-group" style="gap:4px;">${presetButtons}</div>

      <div style="font-size:10px;opacity:0.75;text-transform:uppercase;letter-spacing:0.06em;">Categorias (8)</div>
      <div class="btn-group" style="gap:4px;">${catButtons}</div>

      <div id="sb-morph-slider-list" style="flex:1;overflow-y:auto;padding-right:4px;display:flex;flex-direction:column;gap:7px;border-top:1px solid rgba(255,255,255,0.08);padding-top:6px;"></div>

      <div style="border-top:1px solid rgba(255,255,255,0.08);padding-top:6px;">
        <div style="font-size:10px;opacity:0.75;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:4px;">Teste de Rig + Morph</div>
        <div class="btn-group" style="gap:4px;">${poseButtons}</div>
      </div>
    `;

    panel.querySelectorAll<HTMLButtonElement>("[data-cam]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.focusCamera(btn.dataset.cam === "head_closeup" ? "head_closeup" : "full_body");
      }, { signal });
    });

    panel.querySelectorAll<HTMLButtonElement>("[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cat = btn.dataset.cat as CreatorCategoryId | undefined;
        if (!cat) return;
        this.activeCategory = cat;
        const spec = CREATOR_CATEGORIES.find((c) => c.id === cat);
        if (spec) this.focusCamera(spec.cameraFocus);
        this.refreshControlRows();
        this.updateActiveButtons();
      }, { signal });
    });

    panel.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const presetId = btn.dataset.preset as CharacterMorphPresetId | undefined;
        if (!presetId || !this.character) return;
        this.character.morphController.applyPreset(presetId);
        this.character.appearanceController.applyMorphValues(this.character.morphController.exportState());
        this.refreshControlRows();
      }, { signal });
    });

    panel.querySelector<HTMLButtonElement>('[data-action="save"]')?.addEventListener("click", () => {
      this.saveCharacter();
    }, { signal });

    panel.querySelector<HTMLButtonElement>('[data-action="random"]')?.addEventListener("click", () => {
      this.character?.morphController.randomize(1);
      if (this.character) {
        this.character.appearanceController.applyMorphValues(this.character.morphController.exportState());
      }
      this.refreshControlRows();
    }, { signal });

    panel.querySelector<HTMLButtonElement>('[data-action="reset"]')?.addEventListener("click", () => {
      this.character?.morphController.resetAll();
      this.character?.appearanceController.applyState({
        skinToneHex: "#ebd0be",
        skinRoughness: 0.52,
        subsurfaceIntensity: 0.28,
        irisColorHex: "#4b6e56",
        hairColorHex: "#2a201a",
        eyebrowColorHex: "#2a201a",
        hairStyle: "Curto Clássico",
        hairLengthScale: 1.0,
        eyebrowThickness: 1.0,
      });
      if (this.character) {
        this.character.appearanceController.applyMorphValues(this.character.morphController.exportState());
      }
      this.refreshControlRows();
    }, { signal });

    panel.querySelectorAll<HTMLButtonElement>("[data-pose]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pose = btn.dataset.pose as RigTestPoseId | undefined;
        if (pose) this.setActivePose(pose);
      }, { signal });
    });

    document.body.appendChild(panel);
    this.panelEl = panel;
    this.controlListEl = panel.querySelector<HTMLDivElement>("#sb-morph-slider-list");
    this.refreshControlRows();
    this.updateActiveButtons();
  }

  private refreshControlRows(): void {
    if (!this.controlListEl || !this.character) return;
    const { morphController, appearanceController } = this.character;
    const appState = appearanceController.getState();
    const controls = CREATOR_CONTROLS.filter((c) => c.category === this.activeCategory);

    this.controlListEl.innerHTML = "";
    for (const ctrl of controls) {
      const row = document.createElement("div");
      row.style.display = "flex";
      row.style.flexDirection = "column";
      row.style.gap = "2px";

      const header = document.createElement("div");
      header.style.display = "flex";
      header.style.justifyContent = "space-between";
      header.style.fontSize = "11px";

      const nameEl = document.createElement("span");
      nameEl.textContent = ctrl.label;
      header.appendChild(nameEl);

      if (ctrl.kind === "morph") {
        const val = morphController.getValue(ctrl.morphId);
        const valEl = document.createElement("span");
        valEl.style.fontFamily = "var(--font-mono)";
        valEl.textContent = val.toFixed(2);
        header.appendChild(valEl);

        const input = document.createElement("input");
        input.type = "range";
        input.min = String(ctrl.min);
        input.max = String(ctrl.max);
        input.step = "0.01";
        input.value = String(val);
        input.style.width = "100%";
        input.addEventListener("input", () => {
          const next = Number(input.value);
          valEl.textContent = next.toFixed(2);
          morphController.setValue(ctrl.morphId, next);
          appearanceController.applyMorphValues(morphController.exportState());
        });
        row.appendChild(header);
        row.appendChild(input);
      } else if (ctrl.kind === "material_scalar") {
        const val = appState[ctrl.materialKey];
        const valEl = document.createElement("span");
        valEl.style.fontFamily = "var(--font-mono)";
        valEl.textContent = val.toFixed(2);
        header.appendChild(valEl);

        const input = document.createElement("input");
        input.type = "range";
        input.min = String(ctrl.min);
        input.max = String(ctrl.max);
        input.step = "0.01";
        input.value = String(val);
        input.style.width = "100%";
        input.addEventListener("input", () => {
          const next = Number(input.value);
          valEl.textContent = next.toFixed(2);
          appearanceController.applyState({ [ctrl.materialKey]: next });
        });
        row.appendChild(header);
        row.appendChild(input);
      } else if (ctrl.kind === "color") {
        const hex = appState[ctrl.materialKey];
        const input = document.createElement("input");
        input.type = "color";
        input.value = hex;
        input.style.width = "48px";
        input.style.height = "22px";
        input.style.border = "none";
        input.style.background = "transparent";
        input.addEventListener("input", () => {
          appearanceController.applyState({ [ctrl.materialKey]: input.value });
        });
        header.appendChild(input);
        row.appendChild(header);
      } else if (ctrl.kind === "preset") {
        const select = document.createElement("select");
        select.className = "sb-select";
        select.style.width = "100%";
        for (const opt of ctrl.options) {
          const o = document.createElement("option");
          o.value = opt;
          o.textContent = opt;
          if (opt === appState.hairStyle) o.selected = true;
          select.appendChild(o);
        }
        select.addEventListener("change", () => {
          appearanceController.setHairStyle(select.value);
        });
        row.appendChild(header);
        row.appendChild(select);
      }

      this.controlListEl.appendChild(row);
    }
  }

  private updateActiveButtons(): void {
    if (!this.panelEl) return;
    this.panelEl.querySelectorAll<HTMLButtonElement>("[data-cat]").forEach((b) => {
      b.classList.toggle("sb-btn-primary", b.dataset.cat === this.activeCategory);
    });
    this.panelEl.querySelectorAll<HTMLButtonElement>("[data-pose]").forEach((b) => {
      b.classList.toggle("sb-btn-primary", b.dataset.pose === this.activePose);
    });
  }

  private unmountCreatorPanel(): void {
    this.panelAbort.abort();
    if (this.panelEl) {
      this.panelEl.remove();
      this.panelEl = null;
      this.controlListEl = null;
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
      for (const mesh of this.character?.loadResult.skinnedMeshes ?? []) {
        if (!mesh.isDisposed()) sg.addShadowCaster(mesh, false);
      }
      this.shadowGenerator = sg;
    } catch (err) {
      Logger.warn("MorphTestScene", "Failed to build ShadowGenerator.", err);
    }
  }

  public onDeactivate(): void {
    this.unmountCreatorPanel();
    this.core.performance.detachScene();
    this.core.postProcessing.dispose();
  }

  public override dispose(): void {
    super.dispose();
    this.unmountCreatorPanel();
    if (this.character) {
      this.character.rigTester?.dispose();
      this.character.morphController.dispose();
      this.character.appearanceController.dispose();
      this.character = null;
    }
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
    Logger.info("MorphTestScene", "MorphTestScene disposed cleanly.");
  }
}
