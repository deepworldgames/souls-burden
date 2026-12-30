import {
  Color3,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  Vector3,
  type AbstractMesh,
  type Mesh,
  type Scene,
} from "@babylonjs/core";
import { POSES } from "../combat/CombatPoses";
import { BladeTrail } from "../combat/BladeTrail";
import type { TrainingEnemy } from "../combat/TrainingEnemy";
import { CombatStateMachine } from "../combat/CombatStateMachine";
import { CombatAnimator } from "../combat/CombatAnimator";
import { EquipmentController } from "../combat/EquipmentController";
import type { AssetManager } from "../core/AssetManager";
import { ArenaNavigation } from "../environment/ArenaNavigation";
import type { InputManager } from "../input/InputManager";
import type { KinematicCharacterHandle, PhysicsManager } from "../physics/PhysicsManager";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";
import type { CharacterBodyType } from "./CharacterAssetProfile";
import {
  CharacterAnimationController,
  type AnimationDriverMode,
} from "./CharacterAnimationController";
import type { WalkableHeightSampler } from "./CharacterFootPlacementController.js";
import {
  CharacterLocomotionBlendSpace,
  type BlendSpaceSample,
} from "./CharacterLocomotionBlendSpace.js";
import {
  AdvancedLocomotionStateMachine,
  CharacterLocomotionStateMachine,
  type AdvancedLocomotionSnapshot,
  type LocomotionStateId,
  type LocomotionStateSnapshot,
} from "./CharacterLocomotionState.js";
import {
  CharacterModelLoader,
  type CharacterModelLoadResult,
} from "./CharacterModelLoader";
import { CharacterMorphController } from "./CharacterMorphController";
import { CharacterAppearanceController } from "./CharacterAppearanceController";
import type { HumanoidMorphTargetId } from "./CharacterMorphProfile";
import {
  CharacterPhysicalMotionTracker,
  DEFAULT_CHARACTER_MOVEMENT_CONFIG,
  classifyTurnVectorsToRef,
  classifyYawTurnToRef,
  createTurnClassificationResult,
  resolveTargetMovementSpeed,
  sanitizeDeltaSec,
  type AdvancedLocomotionStateId,
  type CharacterMotionSnapshot,
  type CharacterMovementConfig,
  type DodgeDirectionId,
  type EvasionActionId,
  type MotionDirectionSector,
  type SupportFoot,
  type TurnClassificationId,
} from "./CharacterMovementConfig.js";

export interface PlayerMovementState {
  readonly grounded: boolean;
  readonly moving: boolean;
  readonly sprinting: boolean;
  readonly horizontalSpeed: number;
  readonly verticalSpeed: number;
}

export interface ProgrammaticMovementCommand {
  readonly moveX: number;
  readonly moveY: number;
  readonly walkMode?: boolean;
  readonly sprint?: boolean;
  readonly crouch?: boolean;
  readonly strafeMode?: boolean;
  readonly jump?: boolean;
  readonly dodge?: boolean;
  readonly cameraYaw?: number;
}

export interface PlayerRuntimeDiagnostics {
  readonly bodyType: CharacterBodyType;
  readonly glbLoaded: boolean;
  readonly fallbackCapsuleActive: boolean;
  readonly skeletonCompatible: boolean;
  readonly morphCompatible: boolean;
  readonly bodyMorphTargetCount: number;
  readonly eyeMorphTargetCount: number;
  readonly morphTargetCount: number;
  readonly locomotionState: LocomotionStateId;
  readonly advancedState: AdvancedLocomotionStateId;
  readonly directionSector: MotionDirectionSector;
  readonly localMoveX: number;
  readonly localMoveZ: number;
  readonly desiredSpeed: number;
  readonly horizontalSpeed: number;
  readonly actualHorizontalSpeed: number;
  readonly verticalSpeed: number;
  readonly stepDistanceMeters: number;
  readonly physicallyBlocked: boolean;
  readonly blockedRatio: number;
  readonly inputIntensity: number;
  readonly facingYaw: number;
  readonly angularVelocityRad: number;
  readonly turnClassification: TurnClassificationId;
  readonly cyclePhase: number;
  readonly supportFoot: SupportFoot;
  readonly grounded: boolean;
  readonly crouching: boolean;
  readonly strafeMode: boolean;
  readonly capsuleHeightMeters: number;
  readonly animationMode: AnimationDriverMode;
  readonly activeAnimationGroup: string | null;
  readonly proceduralFallbackActive: boolean;
  readonly colliderPosition: { readonly x: number; readonly y: number; readonly z: number };
  readonly visualRootPosition: { readonly x: number; readonly y: number; readonly z: number };
  readonly footToGroundDeltaMeters: number;
  readonly colliderDebugVisible: boolean;
}

interface MutableMotionSnapshot {
  grounded: boolean;
  horizontalSpeed: number;
  actualHorizontalSpeed: number;
  verticalSpeed: number;
  stepDistanceMeters: number;
  physicallyBlocked: boolean;
  blockedRatio: number;
  moving: boolean;
  walkMode: boolean;
  sprinting: boolean;
  crouching: boolean;
  crouchBlend: number;
  strafeMode: boolean;
  desiredSpeed: number;
  inputIntensity: number;
  localMoveX: number;
  localMoveZ: number;
  facingYaw: number;
  angularVelocityRad: number;
  desiredTurnDeltaRad: number;
  turnClassification: TurnClassificationId;
  pivotRequested: boolean;
  braking: boolean;
  evasionAction: EvasionActionId;
  evasionProgress: number;
  dodgeDirection: DodgeDirectionId;
  jumpTriggered: boolean;
  worldX: number;
  worldY: number;
  worldZ: number;
  capsuleHalfHeight: number;
}

/**
 * Module 02C + 02D.5 + 02D.6.1 Player Controller:
 * - Rapier3D kinematic capsule remains 100% authoritative for collisions,
 *   gravity, slopes, stairs, jumping, crouch capsule resizing, backsteps, and dodges.
 * - Strictly separates Movement Intent (player input / desired velocity) from
 *   Actual Physical Movement (measured via `CharacterPhysicalMotionTracker` across
 *   matched fixed physics intervals after Rapier resolves collisions).
 * - Uses `getKinematicCharacterPositionToRef` and pre-allocated turn/motion structs
 *   to avoid hot-path wrapper allocations.
 */
export class PlayerCharacterController {
  /** Capsule center mesh (fallback visual & camera follow target reference). */
  public readonly visual: Mesh;
  /** Independent root TransformNode positioned at character feet (Y = ground). */
  public readonly visualRoot: TransformNode;

  private readonly scene: Scene;
  private readonly physics: PhysicsManager;
  private readonly cfg: CharacterMovementConfig;
  private readonly character: KinematicCharacterHandle;
  private readonly fallbackMaterial: StandardMaterial;
  private readonly debugColliderMaterial: StandardMaterial;

  private readonly horizontalVelocity = new Vector3();
  private readonly desiredVelocity = new Vector3();
  private readonly desiredTranslation = { x: 0, y: 0, z: 0 };
  private readonly tmpPhysicsPos = { x: 0, y: 0, z: 0 };
  private readonly turnResult = createTurnClassificationResult();
  private readonly physicalTracker = new CharacterPhysicalMotionTracker();

  private readonly movementStateBacking = {
    grounded: false,
    moving: false,
    sprinting: false,
    horizontalSpeed: 0,
    verticalSpeed: 0,
  };
  private readonly motionBacking: MutableMotionSnapshot = {
    grounded: false,
    horizontalSpeed: 0,
    actualHorizontalSpeed: 0,
    verticalSpeed: 0,
    stepDistanceMeters: 0,
    physicallyBlocked: false,
    blockedRatio: 0,
    moving: false,
    walkMode: false,
    sprinting: false,
    crouching: false,
    crouchBlend: 0,
    strafeMode: false,
    desiredSpeed: 0,
    inputIntensity: 0,
    localMoveX: 0,
    localMoveZ: 1,
    facingYaw: 0,
    angularVelocityRad: 0,
    desiredTurnDeltaRad: 0,
    turnClassification: "none",
    pivotRequested: false,
    braking: false,
    evasionAction: "none",
    evasionProgress: 0,
    dodgeDirection: "forward",
    jumpTriggered: false,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    capsuleHalfHeight: DEFAULT_CHARACTER_MOVEMENT_CONFIG.standingCapsuleHalfHeight,
  };

  private readonly locomotionMachine = new CharacterLocomotionStateMachine();
  private readonly advancedLocomotion = new AdvancedLocomotionStateMachine();
  private readonly blendSpace: CharacterLocomotionBlendSpace;

  private heightSampler: WalkableHeightSampler = ArenaNavigation.sampleWalkableHeight;
  private modelLoader: CharacterModelLoader | null = null;
  private loadResult: CharacterModelLoadResult | null = null;
  private morphController: CharacterMorphController | null = null;
  private appearanceController: CharacterAppearanceController | null = null;
  private animationController: CharacterAnimationController | null = null;
  private activeBodyType: CharacterBodyType = "male";
  private savedMorphState: Record<HumanoidMorphTargetId, number> | null = null;
  private attachGeneration = 0;
  private equipment: EquipmentController | null = null;
  public readonly combat = new CombatStateMachine();
  private readonly combatAnimator = new CombatAnimator(POSES);
  private bladeTrail: BladeTrail | null = null;
  public encounter: TrainingEnemy | null = null;
  public get feet(): Vector3 { return this.visualRoot.position; }

  private glbActive = false;
  private colliderDebugVisible = false;
  private verticalVelocity = 0;
  private grounded = false;
  private moving = false;
  private walkMode = false;
  private sprinting = false;
  private crouchRequested = false;
  private crouching = false;
  private crouchBlend = 0;
  private strafeToggled = false;
  private strafeActive = false;
  private facingYaw = 0;
  private angularVelocityRad = 0;
  private desiredTurnDeltaRad = 0;
  private turnClassification: TurnClassificationId = "none";
  private preferredTurnDir: -1 | 1 = 1;
  private pivotRequested = false;
  private pivotCooldownSec = 0;
  private braking = false;
  private inputIntensity = 0;
  private desiredSpeed = 0;
  private localMoveX = 0;
  private localMoveZ = 1;

  // Real physical tracking synchronized strictly with Rapier fixed timestep
  private lastFixedStepSec = 1 / 60;
  private pendingStepDistance = 0;
  private lastStepDistanceSample = 0;
  private lastDesiredWorldDirX = 0;
  private lastDesiredWorldDirZ = 1;
  private hasMoveInputLastStep = false;

  // Evasion physical impulse state (Rapier-driven!)
  private evasionAction: EvasionActionId = "none";
  private evasionElapsedSec = 0;
  private evasionDurationSec = 0.56;
  private evasionCooldownSec = 0;
  private evasionDirX = 0;
  private evasionDirZ = 1;
  private dodgeDirection: DodgeDirectionId = "forward";
  private jumpTriggeredThisStep = false;

  private programmaticCommand: ProgrammaticMovementCommand | null = null;
  private disposed = false;

  constructor(
    scene: Scene,
    physics: PhysicsManager,
    resources: ResourceTracker,
    options?: {
      readonly spawnX?: number;
      readonly spawnZ?: number;
      readonly heightSampler?: WalkableHeightSampler;
      readonly config?: Partial<CharacterMovementConfig>;
    }
  ) {
    this.scene = scene;
    this.physics = physics;
    this.cfg = {
      ...DEFAULT_CHARACTER_MOVEMENT_CONFIG,
      ...options?.config,
    };
    this.blendSpace = new CharacterLocomotionBlendSpace(this.cfg);
    if (options?.heightSampler) {
      this.heightSampler = options.heightSampler;
    }

    const startX = options?.spawnX ?? 0;
    const startZ = options?.spawnZ ?? -23.0;
    const groundY = this.heightSampler(startX, startZ);
    const footOffsetY = this.getCurrentVisualFootOffsetY(this.cfg.standingCapsuleHalfHeight);
    const startY = groundY + footOffsetY + 0.04;

    this.character = physics.createKinematicCharacter(
      { x: startX, y: startY, z: startZ },
      this.cfg.standingCapsuleHalfHeight,
      this.cfg.capsuleRadius
    );
    this.physicalTracker.reset(startX, startY, startZ);

    this.visual = resources.trackMesh(
      MeshBuilder.CreateCapsule(
        "sb-player-proxy-capsule",
        {
          height: this.cfg.standingCapsuleHalfHeight * 2 + this.cfg.capsuleRadius * 2,
          radius: this.cfg.capsuleRadius,
          tessellation: 16,
          subdivisions: 2,
        },
        scene
      )
    );
    this.visual.isPickable = false;
    this.visual.position.set(startX, startY, startZ);

    const material = resources.trackMaterial(
      new StandardMaterial("sb-player-proxy-material", scene)
    );
    material.diffuseColor = new Color3(0.48, 0.31, 0.16);
    material.emissiveColor = new Color3(0.08, 0.035, 0.012);
    material.specularColor = new Color3(0.12, 0.1, 0.08);
    this.fallbackMaterial = material;
    this.visual.material = material;

    const debugMat = resources.trackMaterial(
      new StandardMaterial("sb-player-collider-debug-material", scene)
    );
    debugMat.emissiveColor = new Color3(0.22, 0.92, 0.56);
    debugMat.diffuseColor = new Color3(0.1, 0.4, 0.25);
    debugMat.wireframe = true;
    debugMat.alpha = 0.65;
    debugMat.disableLighting = true;
    this.debugColliderMaterial = debugMat;

    this.visualRoot = resources.trackDisposable(
      new TransformNode("sb-player-visual-root", scene)
    );
    this.visualRoot.position.set(startX, startY - footOffsetY, startZ);
    this.visualRoot.rotation.set(0, this.facingYaw, 0);
  }

  public setGroundHeightSampler(sampler: WalkableHeightSampler): void {
    this.heightSampler = sampler;
  }

  public setProgrammaticCommand(command: ProgrammaticMovementCommand | null): void {
    this.programmaticCommand = command;
  }

  public setStrafeMode(enabled: boolean): void {
    this.strafeToggled = enabled;
  }

  public setCrouchRequested(crouch: boolean): void {
    this.crouchRequested = crouch;
  }

  public async attachCharacterVisual(
    assets: AssetManager,
    bodyType: CharacterBodyType = "male"
  ): Promise<CharacterModelLoadResult | null> {
    if (this.disposed || this.scene.isDisposed) return null;

    const token = ++this.attachGeneration;
    if (this.morphController) {
      this.savedMorphState = this.morphController.exportState();
    }
    this.detachCharacterVisual();
    this.activeBodyType = bodyType;

    try {
      const loader = this.modelLoader ?? new CharacterModelLoader(assets, this.scene);
      this.modelLoader = loader;

      const result = await loader.load(bodyType, this.visualRoot);
      if (this.disposed || this.scene.isDisposed || token !== this.attachGeneration) {
        loader.detach(bodyType);
        return null;
      }

      this.loadResult = result;

      if (!result.compatible) {
        Logger.warn(
          "PlayerCharacterController",
          `Character GLB "${result.profile.id}" failed compatibility audit; keeping fallback capsule visible.`,
          { auditIssues: result.auditIssues }
        );
        loader.detach(bodyType);
        this.loadResult = null;
        this.glbActive = false;
        this.refreshCapsuleVisibility();
        return result;
      }

      for (const mesh of result.meshes) {
        mesh.isPickable = false;
        mesh.receiveShadows = true;
      }

      this.morphController = new CharacterMorphController(bodyType, result.meshes);
      if (this.savedMorphState) {
        this.morphController.applyValues(this.savedMorphState);
      } else {
        const storedMorphs = CharacterAppearanceController.loadMorphsFromStorage();
        if (storedMorphs) this.morphController.applyValues(storedMorphs);
      }

      const isMobilePlatform =
        typeof navigator !== "undefined" &&
        (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
          (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
      this.appearanceController = new CharacterAppearanceController(
        this.scene,
        bodyType,
        result.bodyMesh,
        result.eyeMesh,
        result.skeleton,
        {
          isMobile: isMobilePlatform,
          ...(CharacterAppearanceController.loadFromStorage() ?? {}),
        }
      );
      this.appearanceController.applyMorphValues(this.morphController.exportState());

      this.animationController = new CharacterAnimationController(
        result.skeleton,
        result.container.animationGroups
      );
      this.syncMorphHeightScaleToAnimator();

      this.equipment ??= new EquipmentController(this.scene);
      await this.equipment.attach(assets, result.skeleton);
      if (this.disposed || this.scene.isDisposed || token !== this.attachGeneration) return null;

      this.glbActive = true;
      this.syncVisual();
      this.refreshCapsuleVisibility();

      Logger.info(
        "PlayerCharacterController",
        `Attached verified ${bodyType} GLB character to player visualRoot.`,
        {
          bones: result.skeletonBoneCount,
          bodyMorphs: result.bodyMorphTargetCount,
          eyeMorphs: result.eyeMorphTargetCount,
          animationMode: this.animationController.getMode(),
        }
      );
      return result;
    } catch (err) {
      if (token !== this.attachGeneration) return null;
      Logger.warn(
        "PlayerCharacterController",
        `Failed to load ${bodyType} character GLB; retaining fallback proxy capsule.`,
        err
      );
      this.glbActive = false;
      this.refreshCapsuleVisibility();
      return null;
    }
  }

  public fixedUpdate(deltaSec: number, input: InputManager, cameraYaw: number): void {
    if (this.disposed) return;

    const rawDt = sanitizeDeltaSec(deltaSec, 0.1);
    const dt = rawDt > 1e-4 ? rawDt : 1 / 60;
    this.lastFixedStepSec = dt;
    this.jumpTriggeredThisStep = false;
    this.pivotRequested = false;

    if (this.evasionCooldownSec > 0) {
      this.evasionCooldownSec = Math.max(0, this.evasionCooldownSec - dt);
    }
    if (this.pivotCooldownSec > 0) {
      this.pivotCooldownSec = Math.max(0, this.pivotCooldownSec - dt);
    }

    // 1. Gather Movement Intent (player input or showcase command)
    const cmd = this.programmaticCommand;
    const effectiveCamYaw = cmd?.cameraYaw ?? cameraYaw;
    this.combat.update(dt, {
      attackPressed: !cmd && input.isActionJustPressed("primaryAction"),
      attackDown: !cmd && input.isActionDown("primaryAction"),
      blockDown: !cmd && input.isActionDown("secondaryAction"),
      parryPressed: !cmd && input.isActionJustPressed("parry"),
      cancelPressed: !cmd && input.isActionJustPressed("dodge"),
      canAct: this.grounded && this.evasionAction === "none",
      hasWeapon: this.equipment?.isEquipped("mainHand") ?? false,
      hasShield: this.equipment?.isEquipped("offHand") ?? false,
      riposteReady: this.encounter?.canRiposte(this.getPosition().x, this.getPosition().z, this.facingYaw) ?? false,
    });
    const lockYaw = this.encounter?.update(
      dt, this.combat, this.getPosition().x, this.getPosition().z, this.facingYaw
    );
    if (lockYaw !== null && lockYaw !== undefined) this.facingYaw = lockYaw;
    const rawMoveX = (cmd ? cmd.moveX : input.getAxis("moveX")) * this.combat.moveScale;
    const rawMoveY = (cmd ? cmd.moveY : input.getAxis("moveY")) * this.combat.moveScale;
    const inputMag = Math.min(1, Math.hypot(rawMoveX, rawMoveY));
    const hasMoveInput = inputMag > this.cfg.inputDeadzone;

    if (!cmd) {
      if (input.isActionJustPressed("crouch")) {
        this.crouchRequested = !this.crouchRequested;
      }
      if (input.isActionJustPressed("strafeLock")) {
        this.strafeToggled = !this.strafeToggled;
      }
    } else {
      if (cmd.crouch !== undefined) this.crouchRequested = cmd.crouch;
      if (cmd.strafeMode !== undefined) this.strafeToggled = cmd.strafeMode;
    }

    const walkModifier = cmd ? Boolean(cmd.walkMode) : input.isActionDown("walkToggle");
    const sprintHeld = this.combat.state === "CombatIdle" && (cmd ? Boolean(cmd.sprint) : input.isActionDown("sprint"));
    const holdStrafe = !cmd && input.isActionDown("secondaryAction");
    const jumpPressed = !this.combat.busy && (cmd ? Boolean(cmd.jump) : input.isActionJustPressed("jump"));
    const dodgePressed = !this.combat.busy && (cmd ? Boolean(cmd.dodge) : input.isActionJustPressed("dodge"));

    this.strafeActive = this.strafeToggled || holdStrafe;
    this.walkMode = walkModifier;
    this.inputIntensity = inputMag;
    this.hasMoveInputLastStep = hasMoveInput;

    // 2. Physical Crouch Capsule Resizing (Rapier authoritative + overhead clearance probe)
    this.updatePhysicalCrouchState(dt);

    // 3. Transform input vector into world-space movement direction relative to camera
    const sinCam = Math.sin(effectiveCamYaw);
    const cosCam = Math.cos(effectiveCamYaw);
    let worldDirX = rawMoveX * cosCam + rawMoveY * sinCam;
    let worldDirZ = rawMoveY * cosCam - rawMoveX * sinCam;
    const worldDirLen = Math.hypot(worldDirX, worldDirZ);
    if (worldDirLen > 1e-4) {
      worldDirX /= worldDirLen;
      worldDirZ /= worldDirLen;
    } else {
      worldDirX = 0;
      worldDirZ = 0;
    }
    this.lastDesiredWorldDirX = worldDirX;
    this.lastDesiredWorldDirZ = worldDirZ;

    // 4. Trigger Backstep / Dodge Roll / Strafe Dodge (Rapier-propelled!)
    if (
      dodgePressed &&
      this.grounded &&
      this.evasionAction === "none" &&
      this.evasionCooldownSec <= 0
    ) {
      this.startEvasionAction(hasMoveInput, worldDirX, worldDirZ);
    }

    // 5. Compute Desired Velocity & Robust Angular Turn / 180° Pivot Classification
    const prevPhysical = this.physicalTracker.getLatest();
    const currentSpeed = Math.hypot(this.horizontalVelocity.x, this.horizontalVelocity.z);
    const actualSpeed = prevPhysical.actualHorizontalSpeed;
    this.braking = false;
    this.turnClassification = "none";

    if (this.evasionAction !== "none") {
      this.evasionElapsedSec += dt;
      const t = Math.min(1, this.evasionElapsedSec / Math.max(0.05, this.evasionDurationSec));
      const baseImpulse =
        this.evasionAction === "backstep" ? this.cfg.backstepImpulse : this.cfg.dodgeImpulse;
      const speedCurve = t < 0.65 ? 1.0 - t * 0.25 : Math.max(0.12, ((1 - t) / 0.35) * 0.85);
      const evadeSpeed = baseImpulse * speedCurve;
      this.horizontalVelocity.set(this.evasionDirX * evadeSpeed, 0, this.evasionDirZ * evadeSpeed);
      this.desiredSpeed = evadeSpeed;
      this.moving = true;
      this.sprinting = false;

      if (this.evasionElapsedSec >= this.evasionDurationSec) {
        this.evasionAction = "none";
        this.evasionElapsedSec = 0;
        this.evasionCooldownSec = this.cfg.evadeCooldownSec;
      }
    } else {
      let targetSpeed = resolveTargetMovementSpeed(
        inputMag,
        walkModifier,
        sprintHeld,
        this.crouching,
        this.cfg
      );

      const sinFace = Math.sin(this.facingYaw);
      const cosFace = Math.cos(this.facingYaw);
      const tempLocalX = worldDirX * cosFace - worldDirZ * sinFace;
      const tempLocalZ = worldDirX * sinFace + worldDirZ * cosFace;

      if (this.strafeActive && hasMoveInput) {
        if (tempLocalZ < -0.35) {
          targetSpeed *= this.cfg.strafeBackwardMultiplier;
        } else if (Math.abs(tempLocalX) > 0.35) {
          targetSpeed *= this.cfg.strafeLateralMultiplier;
        }
      }

      this.desiredSpeed = targetSpeed;
      this.moving = hasMoveInput && targetSpeed > 0.05;
      this.sprinting = this.moving && sprintHeld && !walkModifier && inputMag > 0.72;
      this.desiredVelocity.set(worldDirX * targetSpeed, 0, worldDirZ * targetSpeed);

      let accelRate = this.cfg.airAcceleration;
      if (this.grounded) {
        if (!this.moving) {
          this.braking = actualSpeed > 0.65;
          accelRate =
            actualSpeed > 2.4 ? this.cfg.brakingDeceleration : this.cfg.groundDeceleration;
        } else if (currentSpeed > 0.4 && worldDirLen > 1e-4) {
          // Robust dot + cross + acos turn classification (works cleanly at 179°/180°/181°/-180°)
          const turn = classifyTurnVectorsToRef(
            this.horizontalVelocity.x,
            this.horizontalVelocity.z,
            worldDirX,
            worldDirZ,
            actualSpeed,
            this.preferredTurnDir,
            this.cfg,
            this.turnResult
          );
          this.turnClassification = turn.classification;
          if (turn.turnDirection !== 0) {
            this.preferredTurnDir = turn.turnDirection;
          }

          if (turn.shouldPivot && !this.crouching && !this.strafeActive && this.pivotCooldownSec <= 0) {
            this.pivotRequested = true;
            this.pivotCooldownSec = this.cfg.pivotCooldownSec;
            accelRate = this.cfg.directionChangeAcceleration;
          } else if (turn.dotProduct < 0.5) {
            accelRate = this.cfg.directionChangeAcceleration;
          } else {
            accelRate = this.cfg.groundAcceleration;
          }
        } else {
          accelRate = this.cfg.groundAcceleration;
        }
      }

      const maxDeltaV = accelRate * dt;
      const dvX = this.desiredVelocity.x - this.horizontalVelocity.x;
      const dvZ = this.desiredVelocity.z - this.horizontalVelocity.z;
      const dvMag = Math.hypot(dvX, dvZ);
      if (dvMag <= maxDeltaV || dvMag < 1e-5) {
        this.horizontalVelocity.x = this.desiredVelocity.x;
        this.horizontalVelocity.z = this.desiredVelocity.z;
      } else {
        const s = maxDeltaV / dvMag;
        this.horizontalVelocity.x += dvX * s;
        this.horizontalVelocity.z += dvZ * s;
      }
    }

    // 6. Vertical Gravity & Jump Impulse
    if (this.grounded) {
      if (this.verticalVelocity < 0) this.verticalVelocity = -1.0;
      if (jumpPressed && this.evasionAction === "none") {
        if (this.crouching) {
          this.crouchRequested = false;
          this.tryStandUpFromCrouch();
        }
        this.verticalVelocity = this.cfg.jumpImpulse;
        this.grounded = false;
        this.jumpTriggeredThisStep = true;
      }
    } else {
      this.verticalVelocity -= this.cfg.gravity * dt;
    }

    // 7. Apply Authoritative Rapier3D Kinematic Displacement
    this.desiredTranslation.x = this.horizontalVelocity.x * dt;
    this.desiredTranslation.y = this.verticalVelocity * dt;
    this.desiredTranslation.z = this.horizontalVelocity.z * dt;

    this.grounded = this.physics.moveKinematicCharacter(
      this.character,
      this.desiredTranslation
    );
    if (this.grounded && this.verticalVelocity < 0) {
      this.verticalVelocity = -1.0;
    }

    // 8. Body Orientation & Angular Kinematics (using robust classifyYawTurnToRef)
    let targetYaw = this.facingYaw;
    if (this.evasionAction === "dodge_roll") {
      targetYaw = Math.atan2(this.evasionDirX, this.evasionDirZ);
    } else if (this.strafeActive) {
      targetYaw = effectiveCamYaw;
    } else if (hasMoveInput && worldDirLen > 1e-4) {
      targetYaw = Math.atan2(worldDirX, worldDirZ);
    }

    const yawTurn = classifyYawTurnToRef(
      this.facingYaw,
      targetYaw,
      actualSpeed,
      this.preferredTurnDir,
      this.cfg,
      this.turnResult
    );
    const yawDelta = yawTurn.signedAngleRad;
    this.desiredTurnDeltaRad = yawDelta;
    if (yawTurn.turnDirection !== 0) {
      this.preferredTurnDir = yawTurn.turnDirection;
    }
    if (this.turnClassification === "none" && yawTurn.classification !== "none") {
      this.turnClassification = yawTurn.classification;
    }

    const maxYawRate = this.sprinting
      ? this.cfg.sprintRotationSpeedRad
      : this.cfg.rotationSpeedRad;
    const desiredAngularVel = Math.max(
      -maxYawRate,
      Math.min(maxYawRate, yawDelta * 12.0)
    );
    const maxAngDelta = this.cfg.rotationAccelerationRad * dt;
    const angDiff = desiredAngularVel - this.angularVelocityRad;
    if (Math.abs(angDiff) <= maxAngDelta) {
      this.angularVelocityRad = desiredAngularVel;
    } else {
      this.angularVelocityRad += Math.sign(angDiff) * maxAngDelta;
    }

    if (Math.abs(yawDelta) > 1e-4) {
      const stepYaw = this.angularVelocityRad * dt;
      if (Math.abs(stepYaw) >= Math.abs(yawDelta)) {
        this.facingYaw = targetYaw;
        this.angularVelocityRad = 0;
      } else {
        this.facingYaw += stepYaw;
      }
      this.facingYaw = Math.atan2(Math.sin(this.facingYaw), Math.cos(this.facingYaw));
    } else {
      this.angularVelocityRad *= Math.exp(-dt * 14.0);
    }

    this.visual.rotation.y = this.facingYaw;
    this.visualRoot.rotation.y = this.facingYaw;
  }

  /**
   * Call immediately after `physics.step(fixedStep)` to sample the authoritative
   * post-collision Rapier position, compute real physical displacement across the
   * exact fixed interval, and synchronize collider proxy + foot-anchored GLB root.
   */
  public syncVisual(): void {
    if (this.disposed) return;

    this.physics.getKinematicCharacterPositionToRef(this.character, this.tmpPhysicsPos);
    const px = this.tmpPhysicsPos.x;
    const py = this.tmpPhysicsPos.y;
    const pz = this.tmpPhysicsPos.z;

    const physStep = this.physicalTracker.recordFixedStep(
      px,
      py,
      pz,
      this.lastFixedStepSec,
      this.desiredSpeed
    );
    this.pendingStepDistance += physStep.stepDistanceMeters;

    // Reconcile internal horizontalVelocity against wall-blocked collisions so
    // velocity cannot wind up artificially against solid obstacles while wall-sliding remains smooth.
    if (physStep.physicallyBlocked) {
      this.horizontalVelocity.x *= 0.25;
      this.horizontalVelocity.z *= 0.25;
    } else if (physStep.blockedRatio > 0.35 && this.grounded) {
      this.horizontalVelocity.x =
        this.horizontalVelocity.x * 0.5 + physStep.actualVelX * 0.5;
      this.horizontalVelocity.z =
        this.horizontalVelocity.z * 0.5 + physStep.actualVelZ * 0.5;
    }

    // Project REAL physical velocity (or orientation intent when turning in place) into local space
    const sinF = Math.sin(this.facingYaw);
    const cosF = Math.cos(this.facingYaw);
    if (physStep.actualHorizontalSpeed > 0.08) {
      const vxN = physStep.actualVelX / physStep.actualHorizontalSpeed;
      const vzN = physStep.actualVelZ / physStep.actualHorizontalSpeed;
      this.localMoveX = vxN * cosF - vzN * sinF;
      this.localMoveZ = vxN * sinF + vzN * cosF;
    } else if (this.hasMoveInputLastStep && !physStep.physicallyBlocked) {
      this.localMoveX = this.lastDesiredWorldDirX * cosF - this.lastDesiredWorldDirZ * sinF;
      this.localMoveZ = this.lastDesiredWorldDirX * sinF + this.lastDesiredWorldDirZ * cosF;
    } else {
      this.localMoveX = 0;
      this.localMoveZ = 1;
    }

    const footOffsetY = this.getCurrentVisualFootOffsetY(this.character.halfHeight);
    if (!this.visual.isDisposed()) {
      this.visual.position.set(px, py, pz);
    }
    this.visualRoot.position.set(px, py - footOffsetY, pz);
    this.visualRoot.rotation.y = this.facingYaw;
  }

  /** Call every render frame to drive 2D Blend Space, locomotion states, and procedural animation. */
  public updateVisuals(deltaSec: number): void {
    if (this.disposed) return;
    const dt = sanitizeDeltaSec(deltaSec, 0.1);

    const moveState = this.getMovementState();
    this.locomotionMachine.update(dt, moveState);

    const stepDist = this.pendingStepDistance;
    this.lastStepDistanceSample = stepDist;
    this.pendingStepDistance = 0;

    const motion = this.buildMotionSnapshot(stepDist);

    // 1. Update 2D Directional Blend Space using STRICT real physical speed & displacement
    const blendSample = this.blendSpace.update(
      dt,
      motion.actualHorizontalSpeed,
      motion.stepDistanceMeters,
      motion.localMoveX,
      motion.localMoveZ,
      motion.crouchBlend,
      motion.strafeMode,
      motion.grounded
    );

    // 2. Update Advanced Soulslike Locomotion State Machine
    const advSnap = this.advancedLocomotion.update(dt, motion, blendSample.supportFoot);

    // 3. Drive single-writer Skeleton Animation + Foot Placement Controller
    const armed = Boolean(this.equipment?.isEquipped("mainHand") || this.equipment?.isEquipped("offHand"));
    const foe = this.encounter, here = this.getPosition();
    const angle = foe ? Math.atan2(foe.x - here.x, foe.z - here.z) - this.facingYaw : 0;
    const near = foe !== null && Math.hypot(foe.x - here.x, foe.z - here.z) < 8;
    this.combatAnimator.update(dt, this.combat, armed, {
      walk: blendSample.walkWeight,
      run: blendSample.runWeight,
      sprint: blendSample.sprintWeight,
      phase: blendSample.cyclePhase,
      speed: motion.actualHorizontalSpeed,
      lookYaw: near ? Math.max(-0.8, Math.min(0.8, Math.atan2(Math.sin(angle), Math.cos(angle)))) : 0,
    });
    if (this.animationController) this.animationController.combatOverlay = this.combatAnimator.overlay;
    const staminaBar = typeof document !== "undefined" ? document.getElementById("hud-stamina-fill") : null;
    if (staminaBar) {
      staminaBar.style.width = `${this.combat.stamina}%`;
      const spent = this.combat.state === "Exhausted" || this.combat.state === "GuardBroken";
      staminaBar.style.opacity = spent ? "0.4" : "1";
    }
    this.animationController?.updateAdvanced(
      dt,
      motion,
      advSnap,
      blendSample,
      this.heightSampler
    );
    this.bladeTrail ??= new BladeTrail(this.scene);
    this.bladeTrail.update(dt, this.equipment?.getMount("mainHand") ?? null, this.combatAnimator.trail);
  }

  private updatePhysicalCrouchState(dt: number): void {
    if (this.crouchRequested && !this.crouching && this.grounded && this.evasionAction === "none") {
      if (
        this.physics.resizeKinematicCharacter(
          this.character,
          this.cfg.crouchCapsuleHalfHeight,
          this.cfg.capsuleRadius
        )
      ) {
        this.crouching = true;
        this.syncProxyCapsuleVisualScale();
      }
    } else if (!this.crouchRequested && this.crouching) {
      this.tryStandUpFromCrouch();
    }

    const targetBlend = this.crouching ? 1 : 0;
    const blendRate = 1 - Math.exp(-dt * 10.5);
    this.crouchBlend += (targetBlend - this.crouchBlend) * blendRate;
    if (Math.abs(this.crouchBlend - targetBlend) < 0.002) {
      this.crouchBlend = targetBlend;
    }
  }

  private tryStandUpFromCrouch(): boolean {
    if (!this.crouching) return true;
    const stoodUp = this.physics.resizeKinematicCharacter(
      this.character,
      this.cfg.standingCapsuleHalfHeight,
      this.cfg.capsuleRadius
    );
    if (stoodUp) {
      this.crouching = false;
      this.syncProxyCapsuleVisualScale();
    }
    return stoodUp;
  }

  private syncProxyCapsuleVisualScale(): void {
    if (this.visual.isDisposed()) return;
    const standH = this.cfg.standingCapsuleHalfHeight * 2 + this.cfg.capsuleRadius * 2;
    const curH = this.character.halfHeight * 2 + this.character.radius * 2;
    this.visual.scaling.y = curH / standH;
  }

  private startEvasionAction(hasMoveInput: boolean, worldDirX: number, worldDirZ: number): void {
    const sinF = Math.sin(this.facingYaw);
    const cosF = Math.cos(this.facingYaw);

    if (!hasMoveInput) {
      this.evasionAction = "backstep";
      this.evasionDurationSec = this.cfg.backstepDurationSec;
      this.evasionElapsedSec = 0;
      this.evasionDirX = -sinF;
      this.evasionDirZ = -cosF;
      this.dodgeDirection = "backward";
      return;
    }

    this.evasionDirX = worldDirX;
    this.evasionDirZ = worldDirZ;
    this.evasionElapsedSec = 0;
    this.evasionDurationSec = this.cfg.dodgeDurationSec;

    if (this.strafeActive) {
      const lx = worldDirX * cosF - worldDirZ * sinF;
      const lz = worldDirX * sinF + worldDirZ * cosF;
      this.evasionAction = "strafe_dodge";
      if (lz < -0.5) {
        this.dodgeDirection = "backward";
      } else if (lx < -0.35) {
        this.dodgeDirection = "left";
      } else if (lx > 0.35) {
        this.dodgeDirection = "right";
      } else {
        this.dodgeDirection = "forward";
      }
    } else {
      this.evasionAction = "dodge_roll";
      this.dodgeDirection = "forward";
    }
  }

  private getCurrentVisualFootOffsetY(capsuleHalfHeight: number): number {
    return capsuleHalfHeight + this.cfg.capsuleRadius + this.cfg.controllerSkinOffset;
  }

  private syncMorphHeightScaleToAnimator(): void {
    if (!this.animationController || !this.morphController) return;
    const hInf = this.morphController.getSignedInfluence("body_height");
    const legInf = this.morphController.getSignedInfluence("body_leg_length");
    this.animationController.setMorphProportionScale(1 + hInf * 0.055 + legInf * 0.045);
  }

  private buildMotionSnapshot(stepDistanceMeters: number): CharacterMotionSnapshot {
    const p = this.visualRoot.position;
    const phys = this.physicalTracker.getLatest();

    this.motionBacking.grounded = this.grounded;
    this.motionBacking.horizontalSpeed = phys.actualHorizontalSpeed;
    this.motionBacking.actualHorizontalSpeed = phys.actualHorizontalSpeed;
    this.motionBacking.verticalSpeed = this.verticalVelocity;
    this.motionBacking.stepDistanceMeters = stepDistanceMeters;
    this.motionBacking.physicallyBlocked = phys.physicallyBlocked;
    this.motionBacking.blockedRatio = phys.blockedRatio;

    this.motionBacking.moving = this.moving;
    this.motionBacking.walkMode = this.walkMode;
    this.motionBacking.sprinting = this.sprinting;
    this.motionBacking.crouching = this.crouching;
    this.motionBacking.crouchBlend = this.crouchBlend;
    this.motionBacking.strafeMode = this.strafeActive;
    this.motionBacking.desiredSpeed = this.desiredSpeed;
    this.motionBacking.inputIntensity = this.inputIntensity;

    this.motionBacking.localMoveX = this.localMoveX;
    this.motionBacking.localMoveZ = this.localMoveZ;
    this.motionBacking.facingYaw = this.facingYaw;
    this.motionBacking.angularVelocityRad = this.angularVelocityRad;
    this.motionBacking.desiredTurnDeltaRad = this.desiredTurnDeltaRad;
    this.motionBacking.turnClassification = this.turnClassification;
    this.motionBacking.pivotRequested = this.pivotRequested;
    this.motionBacking.braking = this.braking;

    this.motionBacking.evasionAction = this.evasionAction;
    this.motionBacking.evasionProgress =
      this.evasionAction !== "none"
        ? Math.min(1, this.evasionElapsedSec / Math.max(0.05, this.evasionDurationSec))
        : 0;
    this.motionBacking.dodgeDirection = this.dodgeDirection;
    this.motionBacking.jumpTriggered = this.jumpTriggeredThisStep;
    this.motionBacking.worldX = p.x;
    this.motionBacking.worldY = p.y;
    this.motionBacking.worldZ = p.z;
    this.motionBacking.capsuleHalfHeight = this.character.halfHeight;
    return this.motionBacking;
  }

  public getPosition(): Vector3 {
    return this.visual.position;
  }

  public getVisualRoot(): TransformNode {
    return this.visualRoot;
  }

  public getYaw(): number {
    return this.facingYaw;
  }

  public getBodyType(): CharacterBodyType {
    return this.activeBodyType;
  }

  public isGlbActive(): boolean {
    return this.glbActive;
  }

  public getCharacterLoadResult(): CharacterModelLoadResult | null {
    return this.loadResult;
  }

  public getMorphController(): CharacterMorphController | null {
    return this.morphController;
  }

  public getAppearanceController(): CharacterAppearanceController | null {
    return this.appearanceController;
  }

  public applyMorphValues(values: Partial<Record<HumanoidMorphTargetId, number>>): boolean {
    if (!this.morphController) return false;
    this.morphController.applyValues(values);
    this.syncMorphHeightScaleToAnimator();
    return true;
  }

  public exportMorphState(): Record<HumanoidMorphTargetId, number> | null {
    return this.morphController ? this.morphController.exportState() : null;
  }

  public resetMorphs(): void {
    this.morphController?.resetAll();
    this.syncMorphHeightScaleToAnimator();
  }

  public getLocomotionState(): LocomotionStateSnapshot {
    return this.locomotionMachine.getSnapshot();
  }

  public getAdvancedLocomotionState(): AdvancedLocomotionSnapshot {
    return this.advancedLocomotion.getSnapshot();
  }

  public getBlendSpaceSample(): BlendSpaceSample {
    return this.blendSpace.getSample();
  }

  public getMotionSnapshot(): CharacterMotionSnapshot {
    return this.motionBacking;
  }

  public getAnimationController(): CharacterAnimationController | null {
    return this.animationController;
  }

  public getShadowCasters(): AbstractMesh[] {
    // Skinned character self-shadowing produces large shadow-map acne facets
    // over the face and torso at Arena's wide 112m shadow frustum. Keep the
    // player receiving world shadows (mesh.receiveShadows=true), but exclude
    // the animated GLB from the shadow map caster list until a dedicated
    // character shadow pass is available.
    if (this.glbActive && this.loadResult) {
      return [];
    }
    return this.visual.isDisposed() ? [] : [this.visual];
  }

  public setColliderDebugVisible(visible: boolean): void {
    this.colliderDebugVisible = visible;
    this.refreshCapsuleVisibility();
  }

  public isColliderDebugVisible(): boolean {
    return this.colliderDebugVisible;
  }

  public getMovementState(): PlayerMovementState {
    const phys = this.physicalTracker.getLatest();
    this.movementStateBacking.grounded = this.grounded;
    this.movementStateBacking.moving = this.moving && !phys.physicallyBlocked;
    this.movementStateBacking.sprinting = this.sprinting && !phys.physicallyBlocked;
    this.movementStateBacking.horizontalSpeed = phys.actualHorizontalSpeed;
    this.movementStateBacking.verticalSpeed = this.verticalVelocity;
    return this.movementStateBacking;
  }

  /** On-demand diagnostic snapshot (called only at ~8–12 Hz when debug UI is visible). */
  public getDiagnostics(): PlayerRuntimeDiagnostics {
    const colPos = this.visual.position;
    const rootPos = this.visualRoot.position;
    const groundY = this.heightSampler(rootPos.x, rootPos.z);
    const locSnap = this.locomotionMachine.getSnapshot();
    const advSnap = this.advancedLocomotion.getSnapshot();
    const blend = this.blendSpace.getSample();
    const phys = this.physicalTracker.getLatest();

    return {
      bodyType: this.activeBodyType,
      glbLoaded: this.glbActive,
      fallbackCapsuleActive: !this.glbActive,
      skeletonCompatible: this.loadResult?.rigCompatible ?? false,
      morphCompatible: this.loadResult?.morphCompatible ?? false,
      bodyMorphTargetCount: this.loadResult?.bodyMorphTargetCount ?? 0,
      eyeMorphTargetCount: this.loadResult?.eyeMorphTargetCount ?? 0,
      morphTargetCount: this.loadResult?.morphTargetCount ?? 0,
      locomotionState: locSnap.current,
      advancedState: advSnap.state,
      directionSector: blend.directionSector,
      localMoveX: blend.localX,
      localMoveZ: blend.localZ,
      desiredSpeed: this.desiredSpeed,
      horizontalSpeed: phys.actualHorizontalSpeed,
      actualHorizontalSpeed: phys.actualHorizontalSpeed,
      verticalSpeed: this.verticalVelocity,
      stepDistanceMeters: this.lastStepDistanceSample,
      physicallyBlocked: phys.physicallyBlocked,
      blockedRatio: phys.blockedRatio,
      inputIntensity: this.inputIntensity,
      facingYaw: this.facingYaw,
      angularVelocityRad: this.angularVelocityRad,
      turnClassification: this.turnClassification,
      cyclePhase: blend.cyclePhase,
      supportFoot: blend.supportFoot,
      grounded: this.grounded,
      crouching: this.crouching,
      strafeMode: this.strafeActive,
      capsuleHeightMeters: this.character.halfHeight * 2 + this.character.radius * 2,
      animationMode: this.animationController?.getMode() ?? "inactive",
      activeAnimationGroup: this.animationController?.getActiveAnimationGroupName() ?? null,
      proceduralFallbackActive: this.animationController?.isUsingProceduralFallback() ?? false,
      colliderPosition: { x: colPos.x, y: colPos.y, z: colPos.z },
      visualRootPosition: { x: rootPos.x, y: rootPos.y, z: rootPos.z },
      footToGroundDeltaMeters: rootPos.y - groundY,
      colliderDebugVisible: this.colliderDebugVisible,
    };
  }

  private refreshCapsuleVisibility(): void {
    if (this.visual.isDisposed()) return;
    if (!this.glbActive) {
      this.visual.material = this.fallbackMaterial;
      this.visual.isVisible = true;
    } else if (this.colliderDebugVisible) {
      this.visual.material = this.debugColliderMaterial;
      this.visual.isVisible = true;
    } else {
      this.visual.isVisible = false;
    }
  }

  public toggleEquipment(): void {
    this.equipment?.toggleAll();
  }

  private detachCharacterVisual(): void {
    this.equipment?.detach();
    this.animationController?.dispose();
    this.animationController = null;
    this.morphController?.dispose();
    this.morphController = null;
    this.appearanceController?.dispose();
    this.appearanceController = null;
    this.modelLoader?.detachAll();
    this.loadResult = null;
    this.glbActive = false;
    this.locomotionMachine.reset();
    this.advancedLocomotion.reset();
    this.blendSpace.reset();
    this.refreshCapsuleVisibility();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.attachGeneration++;
    this.bladeTrail?.dispose();
    this.programmaticCommand = null;
    this.detachCharacterVisual();
    this.savedMorphState = null;
    this.modelLoader = null;
    this.physics.disposeKinematicCharacter(this.character);
  }
}
