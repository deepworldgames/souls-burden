import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  ShaderMaterial,
  ShadowGenerator,
  Vector3,
} from "@babylonjs/core";
import { GameConfig } from "../core/GameConfig";
import { SHADOW_MAP_SIZE, type GraphicsConfig } from "../rendering/GraphicsSettings";
import { ShaderLibrary, VALIDATION_BEACON_SHADER } from "../rendering/ShaderLibrary";
import { Logger } from "../utils/Logger";
import { ResourceTracker } from "../utils/ResourceTracker";
import { BaseScene } from "./BaseScene";

export class TestScene extends BaseScene {
  private readonly resources = new ResourceTracker("TestScene");

  private camera: ArcRotateCamera | null = null;
  private sunLight: DirectionalLight | null = null;
  private shadowGenerator: ShadowGenerator | null = null;

  private groundTexture: DynamicTexture | null = null;
  private sharedCubeMaterial: PBRMaterial | null = null;
  private floatingOrb: Mesh | null = null;
  private beaconShaderMat: ShaderMaterial | null = null;

  private readonly shadowCasters: Mesh[] = [];
  private readonly dynamicCubes: Array<{ bodyId: string; mesh: Mesh }> = [];
  private readonly maxDynamicCubes = 24;
  private cubeSpawnCounter = 0;

  private elapsedSec = 0;
  private soakTestEnabled = false;
  private soakSpawnTimer = 0;

  private readonly tmpForward = new Vector3();
  private readonly tmpRight = new Vector3();
  private readonly tmpDisplacement = new Vector3();
  private readonly worldUp = Vector3.Up();
  private readonly localForward = Vector3.Forward();

  public async initialize(): Promise<void> {
    const engine = this.core.renderer.getEngine();
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.045, 0.055, 0.085, 1.0);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.012;
    scene.fogColor = new Color3(0.05, 0.06, 0.09);

    this.scene = scene;
    this.core.physics.createWorld({ x: 0, y: -9.81, z: 0 });
  }

  public async load(): Promise<void> {
    if (!this.scene || this.disposed) return;
    const scene = this.scene;

    const camera = this.resources.trackCamera(
      new ArcRotateCamera(
        "sb-test-camera",
        -Math.PI / 2.6,
        Math.PI / 3.1,
        16,
        new Vector3(0, 1.4, 0),
        scene
      )
    );
    camera.fov = 0.85;
    camera.minZ = 0.2;
    camera.lowerBetaLimit = 0.25;
    camera.upperBetaLimit = Math.PI / 2.12;
    camera.lowerRadiusLimit = 5;
    camera.upperRadiusLimit = 38;
    scene.activeCamera = camera;
    this.camera = camera;

    this.createSkyDome(scene);

    const hemi = this.resources.trackLight(
      new HemisphericLight("sb-hemi-light", new Vector3(0, 1, 0), scene)
    );
    hemi.intensity = 0.45;
    hemi.diffuse = new Color3(0.55, 0.65, 0.85);
    hemi.groundColor = new Color3(0.12, 0.1, 0.13);

    const sun = this.resources.trackLight(
      new DirectionalLight("sb-sun-light", new Vector3(-0.6, -1.0, 0.45).normalize(), scene)
    );
    sun.position = new Vector3(14, 24, -10);
    sun.intensity = 2.4;
    sun.diffuse = new Color3(1.0, 0.9, 0.76);
    sun.specular = new Color3(1.0, 0.92, 0.8);
    this.sunLight = sun;

    const cubeMat = this.resources.trackMaterial(new PBRMaterial("sb-shared-cube-mat", scene));
    cubeMat.albedoColor = new Color3(0.58, 0.44, 0.26);
    cubeMat.metallic = 0.65;
    cubeMat.roughness = 0.38;
    this.sharedCubeMaterial = cubeMat;

    this.createGround(scene);
    this.createPrimitiveTestObjects(scene);

    this.spawnPhysicsCube(new Vector3(-1.4, 5.5, 0.6), true);
    this.spawnPhysicsCube(new Vector3(0.2, 7.2, -0.5), true);
    this.spawnPhysicsCube(new Vector3(1.5, 8.8, 0.2), true);

    const initialConfig = this.core.quality.getEffectiveConfig();
    this.core.postProcessing.attach(scene, camera, initialConfig);
    this.applyGraphicsConfig(initialConfig);

    const unsubQuality = this.core.eventBus.on("graphics:qualityChanged", ({ config }) => {
      if (this.disposed) return;
      this.applyGraphicsConfig(config);
      this.core.postProcessing.applyConfig(config);
    });
    this.resources.trackCleanup(unsubQuality);

    Logger.info("TestScene", "Technical test environment constructed.", this.resources.getCounts());
  }

  public onActivate(): void {
    if (this.scene && !this.scene.isDisposed) {
      this.core.performance.attachScene(this.scene);
    }
  }

  public fixedUpdate(fixedDeltaSec: number): void {
    this.core.physics.step(fixedDeltaSec);
  }

  public update(deltaSec: number): void {
    this.elapsedSec = (this.elapsedSec + deltaSec) % GameConfig.stability.shaderTimeWrapSec;

    if (this.floatingOrb && !this.floatingOrb.isDisposed()) {
      this.floatingOrb.position.y = 2.6 + Math.sin(this.elapsedSec * 2.1) * 0.28;
      this.floatingOrb.rotation.y = (this.floatingOrb.rotation.y + deltaSec * 0.7) % (Math.PI * 2);
    }

    if (this.beaconShaderMat) {
      this.beaconShaderMat.setFloat("time", this.elapsedSec);
    }

    if (this.soakTestEnabled) {
      this.soakSpawnTimer += deltaSec;
      if (this.soakSpawnTimer >= 0.28) {
        this.soakSpawnTimer = 0;
        this.spawnPhysicsCube(undefined, true);
      }
    }

    this.handleUnifiedInput(deltaSec);
  }

  public toggleSoakTest(): boolean {
    this.soakTestEnabled = !this.soakTestEnabled;
    this.soakSpawnTimer = 0;
    Logger.info("TestScene", `Long-session soak stress mode: ${this.soakTestEnabled ? "ON" : "OFF"}`);
    return this.soakTestEnabled;
  }

  public isSoakTestEnabled(): boolean {
    return this.soakTestEnabled;
  }

  public spawnPhysicsCube(position?: Vector3, silent = false): void {
    if (!this.scene || this.scene.isDisposed || !this.sharedCubeMaterial) return;

    if (this.dynamicCubes.length >= this.maxDynamicCubes) {
      const oldest = this.dynamicCubes.shift();
      if (oldest) {
        this.core.physics.removeBody(oldest.bodyId);
        this.removeShadowCaster(oldest.mesh);
        this.resources.untrackAndDisposeMesh(oldest.mesh, false);
      }
    }

    const size = 0.85;
    const cube = this.resources.trackMesh(
      MeshBuilder.CreateBox(`sb-phys-cube-${++this.cubeSpawnCounter}`, { size }, this.scene)
    );
    if (position) {
      cube.position.copyFrom(position);
    } else {
      cube.position.set(
        (Math.random() - 0.5) * 4.5,
        6.5 + Math.random() * 2.5,
        (Math.random() - 0.5) * 4.5
      );
    }

    cube.material = this.sharedCubeMaterial;
    cube.receiveShadows = true;

    this.registerShadowCaster(cube);
    const synced = this.core.physics.addDynamicBox(cube, {
      x: size * 0.5,
      y: size * 0.5,
      z: size * 0.5,
    });

    this.dynamicCubes.push({ bodyId: synced.id, mesh: cube });
    if (!silent) {
      this.core.audio.playTestChime(380 + Math.random() * 140);
    }
  }

  private handleUnifiedInput(deltaSec: number): void {
    if (!this.camera) return;

    const input = this.core.input;
    const move = input.getMoveVector();
    const look = input.getLookDelta();
    const zoom = input.getAxis("zoom");

    if (look.x !== 0 || look.y !== 0) {
      this.camera.alpha -= look.x;
      this.camera.beta = Math.max(
        this.camera.lowerBetaLimit ?? 0.25,
        Math.min(this.camera.upperBetaLimit ?? 1.5, this.camera.beta - look.y)
      );
    }

    if (zoom !== 0) {
      this.camera.radius = Math.max(
        this.camera.lowerRadiusLimit ?? 5,
        Math.min(this.camera.upperRadiusLimit ?? 38, this.camera.radius + zoom * 1.4)
      );
    }

    if (move.x !== 0 || move.y !== 0) {
      const speed = input.isActionDown("sprint") ? 14 : 7.5;
      this.camera.getDirectionToRef(this.localForward, this.tmpForward);
      this.tmpForward.y = 0;
      if (this.tmpForward.lengthSquared() > 0.0001) {
        this.tmpForward.normalize();
      }
      Vector3.CrossToRef(this.worldUp, this.tmpForward, this.tmpRight);
      if (this.tmpRight.lengthSquared() > 0.0001) {
        this.tmpRight.normalize();
      }

      this.tmpDisplacement.set(
        (this.tmpForward.x * move.y + this.tmpRight.x * move.x) * speed * deltaSec,
        0,
        (this.tmpForward.z * move.y + this.tmpRight.z * move.x) * speed * deltaSec
      );

      this.camera.target.addInPlace(this.tmpDisplacement);
      this.camera.target.x = Math.max(-18, Math.min(18, this.camera.target.x));
      this.camera.target.z = Math.max(-18, Math.min(18, this.camera.target.z));
    }

    if (input.isActionJustPressed("interact")) {
      this.spawnPhysicsCube();
    }

    if (input.isActionJustPressed("dodge")) {
      this.camera.target.set(0, 1.4, 0);
      this.camera.alpha = -Math.PI / 2.6;
      this.camera.beta = Math.PI / 3.1;
      this.camera.radius = 16;
    }

    if (input.isActionJustPressed("cycleQuality")) {
      this.core.quality.cycleProfile();
    }

    if (input.isActionJustPressed("toggleHud")) {
      this.core.hud.toggleVisibility();
    }
  }

  private createSkyDome(scene: Scene): void {
    const sky = this.resources.trackMesh(
      MeshBuilder.CreateSphere(
        "sb-sky-dome",
        { diameter: 240, segments: 24, sideOrientation: Mesh.BACKSIDE },
        scene
      )
    );
    sky.isPickable = false;
    sky.infiniteDistance = true;

    const skyTex = this.resources.trackTexture(
      new DynamicTexture("sb-sky-grad", { width: 64, height: 256 }, scene, false)
    );
    const ctx = skyTex.getContext();
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, "#090d18");
    grad.addColorStop(0.45, "#141c2d");
    grad.addColorStop(0.62, "#242838");
    grad.addColorStop(1.0, "#0b0d12");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 256);
    skyTex.update();

    const skyMat = this.resources.trackMaterial(new PBRMaterial("sb-sky-mat", scene));
    skyMat.unlit = true;
    skyMat.albedoTexture = skyTex;
    skyMat.disableLighting = true;
    sky.material = skyMat;
  }

  private createGround(scene: Scene): void {
    const ground = this.resources.trackMesh(
      MeshBuilder.CreateGround("sb-ground", { width: 44, height: 44, subdivisions: 2 }, scene)
    );
    ground.receiveShadows = true;

    const gridTex = this.resources.trackTexture(
      new DynamicTexture("sb-ground-grid", { width: 512, height: 512 }, scene, true)
    );
    const ctx = gridTex.getContext();
    ctx.fillStyle = "#1a1e28";
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = "#262c3b";
    ctx.lineWidth = 2;
    const step = 64;
    for (let i = 0; i <= 512; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(201, 164, 92, 0.35)";
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 508, 508);
    gridTex.update();
    gridTex.uScale = 11;
    gridTex.vScale = 11;
    this.groundTexture = gridTex;

    const groundMat = this.resources.trackMaterial(new PBRMaterial("sb-ground-mat", scene));
    groundMat.albedoTexture = gridTex;
    groundMat.metallic = 0.12;
    groundMat.roughness = 0.84;
    ground.material = groundMat;

    this.core.physics.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 22, y: 0.5, z: 22 });
  }

  private createPrimitiveTestObjects(scene: Scene): void {
    const pedestal = this.resources.trackMesh(
      MeshBuilder.CreateCylinder(
        "sb-pedestal",
        { diameterTop: 2.8, diameterBottom: 3.4, height: 0.7, tessellation: 8 },
        scene
      )
    );
    pedestal.position.set(0, 0.35, 0);
    pedestal.receiveShadows = true;
    const stoneMat = this.resources.trackMaterial(new PBRMaterial("sb-stone-mat", scene));
    stoneMat.albedoColor = new Color3(0.24, 0.26, 0.31);
    stoneMat.metallic = 0.2;
    stoneMat.roughness = 0.76;
    pedestal.material = stoneMat;
    this.registerShadowCaster(pedestal);
    this.core.physics.addStaticBox({ x: 0, y: 0.35, z: 0 }, { x: 1.5, y: 0.35, z: 1.5 });

    const orb = this.resources.trackMesh(
      MeshBuilder.CreateSphere("sb-calibration-orb", { diameter: 1.15, segments: 32 }, scene)
    );
    orb.position.set(0, 2.6, 0);
    const orbMat = this.resources.trackMaterial(new PBRMaterial("sb-orb-mat", scene));
    orbMat.albedoColor = new Color3(0.85, 0.62, 0.3);
    orbMat.emissiveColor = new Color3(0.95, 0.45, 0.16);
    orbMat.emissiveIntensity = 1.65;
    orbMat.metallic = 0.85;
    orbMat.roughness = 0.2;
    orb.material = orbMat;
    this.registerShadowCaster(orb);
    this.floatingOrb = orb;

    const pillarMat = this.resources.trackMaterial(new PBRMaterial("sb-pillar-mat", scene));
    pillarMat.albedoColor = new Color3(0.32, 0.34, 0.39);
    pillarMat.metallic = 0.55;
    pillarMat.roughness = 0.45;

    const pillarCoords = [
      new Vector3(-6.5, 2.2, -6.5),
      new Vector3(6.5, 2.2, -6.5),
      new Vector3(-6.5, 2.2, 6.5),
      new Vector3(6.5, 2.2, 6.5),
    ];

    pillarCoords.forEach((coord, idx) => {
      const pillar = this.resources.trackMesh(
        MeshBuilder.CreateBox(
          `sb-monolith-${idx}`,
          { width: 1.2, height: 4.4, depth: 1.2 },
          scene
        )
      );
      pillar.position.copyFrom(coord);
      pillar.receiveShadows = true;
      pillar.material = pillarMat;
      this.registerShadowCaster(pillar);
      this.core.physics.addStaticBox(
        { x: coord.x, y: coord.y, z: coord.z },
        { x: 0.6, y: 2.2, z: 0.6 }
      );
    });

    const beacon = this.resources.trackMesh(
      MeshBuilder.CreateTorusKnot(
        "sb-shader-beacon",
        { radius: 0.9, tube: 0.22, radialSegments: 48, tubularSegments: 16 },
        scene
      )
    );
    beacon.position.set(5.2, 2.0, 0);

    const createdShader = ShaderLibrary.createValidatedMaterial({
      spec: VALIDATION_BEACON_SHADER,
      materialName: "sb-beacon-shader-mat",
      scene,
      mesh: beacon,
      useWGSL: this.core.renderer.isWGSLSupported(),
      fallbackMaterial: orbMat,
      onStatusChange: (status, details) => {
        if (this.disposed) return;
        if (status === "fallback") {
          this.beaconShaderMat = null;
        }
        this.core.eventBus.emit("shader:statusChanged", {
          shaderName: VALIDATION_BEACON_SHADER.name,
          status,
          details,
        });
      },
    });

    if (createdShader) {
      this.resources.trackMaterial(createdShader.material);
      createdShader.material.setFloat("time", 0);
      this.beaconShaderMat = createdShader.material;
    }

    this.registerShadowCaster(beacon);
  }

  private registerShadowCaster(mesh: Mesh): void {
    this.shadowCasters.push(mesh);
    if (this.shadowGenerator) {
      this.shadowGenerator.addShadowCaster(mesh, true);
    }
  }

  private removeShadowCaster(mesh: Mesh): void {
    const idx = this.shadowCasters.indexOf(mesh);
    if (idx !== -1) this.shadowCasters.splice(idx, 1);
    if (this.shadowGenerator) {
      this.shadowGenerator.removeShadowCaster(mesh, true);
    }
  }

  private applyGraphicsConfig(config: GraphicsConfig): void {
    if (this.camera) {
      this.camera.maxZ = config.viewDistance;
    }

    if (this.groundTexture) {
      this.groundTexture.anisotropicFilteringLevel = config.anisotropicFiltering;
    }

    this.rebuildShadowGenerator(config);
  }

  private rebuildShadowGenerator(config: GraphicsConfig): void {
    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }

    if (!this.sunLight || config.shadowQuality === "off") {
      return;
    }

    const mapSize = SHADOW_MAP_SIZE[config.shadowQuality];
    if (mapSize <= 0) return;

    try {
      const sg = new ShadowGenerator(mapSize, this.sunLight);
      sg.bias = 0.0008;
      sg.normalBias = 0.02;

      if (config.shadowQuality === "ultra" || config.shadowQuality === "high") {
        sg.usePercentageCloserFiltering = true;
        sg.filteringQuality =
          config.shadowQuality === "ultra"
            ? ShadowGenerator.QUALITY_HIGH
            : ShadowGenerator.QUALITY_MEDIUM;
      } else {
        sg.useBlurExponentialShadowMap = true;
        sg.blurKernel = 16;
      }

      for (const caster of this.shadowCasters) {
        if (!caster.isDisposed()) {
          sg.addShadowCaster(caster, true);
        }
      }

      this.shadowGenerator = sg;
    } catch (err) {
      Logger.warn("TestScene", "Failed to build ShadowGenerator; shadows disabled.", err);
    }
  }

  public onDeactivate(): void {
    this.soakTestEnabled = false;
    this.core.performance.detachScene();
    this.core.postProcessing.dispose();
  }

  public override dispose(): void {
    super.dispose();
    this.soakTestEnabled = false;

    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }

    this.core.physics.clearWorld();
    this.dynamicCubes.length = 0;
    this.shadowCasters.length = 0;

    this.resources.disposeAll();

    this.groundTexture = null;
    this.sharedCubeMaterial = null;
    this.floatingOrb = null;
    this.beaconShaderMat = null;
    this.sunLight = null;
    this.camera = null;

    if (this.scene && !this.scene.isDisposed) {
      this.scene.dispose();
    }
    this.scene = null;
    Logger.info("TestScene", "TestScene resources cleanly disposed (0 tracked leaks).");
  }
}
