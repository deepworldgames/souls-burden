import {
  Quaternion,
  type AnimationGroup,
  type Skeleton,
  type TransformNode,
} from "@babylonjs/core";
import { HUMANOID_REQUIRED_BONES, type HumanoidBoneName } from "./CharacterAssetProfile";
import {
  CharacterFootPlacementController,
  type FootPlacementDiagnostics,
  type WalkableHeightSampler,
} from "./CharacterFootPlacementController.js";
import {
  CharacterLocomotionBlendSpace,
  type BlendSpaceSample,
} from "./CharacterLocomotionBlendSpace.js";
import type {
  AdvancedLocomotionSnapshot,
  LocomotionStateId,
  LocomotionStateSnapshot,
} from "./CharacterLocomotionState.js";
import {
  MAX_BLEND_STEP_DISTANCE,
  MAX_PHYSICAL_HORIZONTAL_SPEED,
  PHYSICAL_POSITION_NOISE_EPSILON,
  sanitizeDeltaSec,
  sanitizeFinite,
  type CharacterAnimationParameters,
  type CharacterMotionSnapshot,
} from "./CharacterMovementConfig.js";
import {
  CharacterProceduralAnimationLibrary,
  PROCEDURAL_BONE_NAMES,
  createProceduralPoseBuffer,
  type ProceduralBoneName,
  type ProceduralPoseBuffer,
} from "./CharacterProceduralAnimationLibrary.js";
import { Logger } from "../utils/Logger";

export type AnimationDriverMode =
  | "animation-groups"
  | "hybrid"
  | "procedural-fallback"
  | "inactive";

interface BoundJointState {
  readonly name: HumanoidBoneName;
  readonly node: TransformNode;
  readonly bindRotation: Quaternion;
  readonly bindPositionX: number;
  readonly bindPositionY: number;
  readonly bindPositionZ: number;
  currentRx: number;
  currentRy: number;
  currentRz: number;
}

const ALL_LOCOMOTION_STATES: readonly LocomotionStateId[] = [
  "idle",
  "walk",
  "run",
  "sprint",
  "jump",
  "fall",
  "landing",
];

const CLIP_NAME_PATTERNS: Readonly<Record<LocomotionStateId, readonly string[]>> = {
  idle: ["idle", "stand", "breath"],
  walk: ["walk"],
  run: ["run", "jog"],
  sprint: ["sprint", "dash"],
  jump: ["jump", "leap"],
  fall: ["fall", "air"],
  landing: ["land", "recover"],
};

/**
 * Minimum coverage for a clip to drive the complete locomotion skeleton.
 * Upper-body-only resources (for example Move_Upper_Run_Curve_*) must not
 * replace the procedural full-body gait until a true layered clip mixer exists.
 */
const REQUIRED_FULL_BODY_LOCOMOTION_BONES = [
  "pelvis", "spine_01", "spine_02", "spine_03",
  "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l",
  "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r",
  "thigh_l", "calf_l", "foot_l",
  "thigh_r", "calf_r", "foot_r",
] as const;

export function hasCompleteLocomotionClipCoverage(
  matchedBoneNames: ReadonlySet<string>
): boolean {
  return REQUIRED_FULL_BODY_LOCOMOTION_BONES.every((name) => matchedBoneNames.has(name));
}

/**
 * Region-specific blend rate multipliers for organic biomechanical follow-through:
 * - Pelvis & lower limbs track ground contact crisply (1.10–1.15x) so PvP controls
 *   stay responsive with zero foot-sluggishness.
 * - Spine, clavicles, arms, and head trail slightly behind (0.78–0.94x) so weight
 *   transfer and directional changes propagate naturally up the kinematic chain.
 */
const BONE_BLEND_RATE_SCALE: Readonly<Record<ProceduralBoneName, number>> = {
  root: 1.0,
  pelvis: 1.12,
  spine_01: 0.96,
  spine_02: 0.91,
  spine_03: 0.86,
  neck: 0.80,
  head: 0.76,
  clavicle_l: 0.86,
  upperarm_l: 0.85,
  lowerarm_l: 0.88,
  hand_l: 0.82,
  clavicle_r: 0.86,
  upperarm_r: 0.85,
  lowerarm_r: 0.88,
  hand_r: 0.82,
  thigh_l: 1.12,
  calf_l: 1.14,
  foot_l: 1.16,
  toe_l: 1.14,
  thigh_r: 1.12,
  calf_r: 1.14,
  foot_r: 1.16,
  toe_r: 1.14,
};

interface MutableAnimParams {
  state: CharacterAnimationParameters["state"];
  previousState: CharacterAnimationParameters["previousState"];
  stateTimeSec: number;
  stateProgress: number;
  horizontalSpeed: number;
  verticalSpeed: number;
  normalizedSpeed: number;
  localMoveX: number;
  localMoveZ: number;
  directionSector: CharacterAnimationParameters["directionSector"];
  crouchBlend: number;
  strafeBlend: number;
  angularVelocityRad: number;
  turnDirection: number;
  bankAngleRad: number;
  cyclePhase: number;
  supportFoot: CharacterAnimationParameters["supportFoot"];
  leftFootStance: number;
  rightFootStance: number;
  jumpOrigin: CharacterAnimationParameters["jumpOrigin"];
  dodgeDirection: CharacterAnimationParameters["dodgeDirection"];
  impactIntensity: number;
  grounded: boolean;
}

/**
 * Character locomotion animation executor:
 * - Preserves full and partial-coverage `AnimationGroup` support (`animation-groups`
 *   and `hybrid`) for future authored glTF clips.
 * - Drives the biomechanical procedural pose library, 2D directional blend space,
 *   and phase/slope-aware foot placement controller with region-specific follow-through
 *   and shortest-arc angular interpolation.
 * - Guarantees strict single-writer authority on all 23 bones every frame with
 *   zero per-frame heap allocations and zero accumulated rotation drift.
 */
export class CharacterAnimationController {
  private readonly joints = new Map<HumanoidBoneName, BoundJointState>();
  private readonly clipByState = new Map<LocomotionStateId, AnimationGroup>();
  private readonly allBoundClips: AnimationGroup[] = [];
  private readonly tmpDelta = new Quaternion();
  private readonly tmpFinal = new Quaternion();

  private readonly poseLibrary = new CharacterProceduralAnimationLibrary();
  private readonly footPlacement = new CharacterFootPlacementController();
  private readonly fallbackBlendSpace = new CharacterLocomotionBlendSpace();
  private readonly poseBuffer: ProceduralPoseBuffer = createProceduralPoseBuffer();
  private readonly animParams: MutableAnimParams = {
    state: "idle",
    previousState: "idle",
    stateTimeSec: 0,
    stateProgress: 0,
    horizontalSpeed: 0,
    verticalSpeed: 0,
    normalizedSpeed: 0,
    localMoveX: 0,
    localMoveZ: 1,
    directionSector: "neutral",
    crouchBlend: 0,
    strafeBlend: 0,
    angularVelocityRad: 0,
    turnDirection: 0,
    bankAngleRad: 0,
    cyclePhase: 0,
    supportFoot: "left",
    leftFootStance: 1,
    rightFootStance: 1,
    jumpOrigin: "idle",
    dodgeDirection: "forward",
    impactIntensity: 0,
    grounded: true,
  };

  private mode: AnimationDriverMode = "inactive";
  private activeDriver: "authored" | "procedural" | "none" = "none";
  private activeClipName: string | null = null;
  private pelvisBindHeightMeters = 0.96;
  private morphHeightScale = 1.0;
  private currentPelvisX = 0;
  private currentPelvisY = 0;
  private currentPelvisZ = 0;
  private smoothedBankRad = 0;
  private disposed = false;

  constructor(
    skeleton: Skeleton | null,
    animationGroups: readonly AnimationGroup[] = []
  ) {
    if (!skeleton) {
      Logger.warn("CharacterAnimationController", "No skeleton provided; animation controller inactive.");
      return;
    }

    this.captureBindPose(skeleton);
    this.auditAndBindClips(animationGroups);

    const coveredCount = this.clipByState.size;
    if (coveredCount === ALL_LOCOMOTION_STATES.length) {
      this.mode = "animation-groups";
      Logger.info("CharacterAnimationController", `Full authored clip coverage (${coveredCount}/7 states).`);
    } else if (coveredCount > 0 && this.joints.size > 0) {
      this.mode = "hybrid";
      Logger.info(
        "CharacterAnimationController",
        `Partial authored clip coverage (${coveredCount}/7 states); hybrid procedural fallback enabled.`,
        {
          authoredStates: this.getCoveredStates(),
          fallbackStates: this.getFallbackStates(),
        }
      );
    } else if (this.joints.size > 0) {
      this.mode = "procedural-fallback";
      Logger.info(
        "CharacterAnimationController",
        `No GLB AnimationGroups found; activated biomechanical procedural animation engine (${this.joints.size} joints, pelvisY=${this.pelvisBindHeightMeters.toFixed(2)}m).`
      );
    }
  }

  public getMode(): AnimationDriverMode {
    return this.mode;
  }

  public isUsingProceduralFallback(): boolean {
    if (this.mode === "procedural-fallback") return true;
    if (this.mode === "hybrid") return this.activeDriver === "procedural";
    return false;
  }

  public getCoveredStates(): readonly LocomotionStateId[] {
    return ALL_LOCOMOTION_STATES.filter((state) => this.clipByState.has(state));
  }

  public getFallbackStates(): readonly LocomotionStateId[] {
    return ALL_LOCOMOTION_STATES.filter((state) => !this.clipByState.has(state));
  }

  public isStateAuthored(state: LocomotionStateId): boolean {
    return this.clipByState.has(state);
  }

  public getActiveAnimationGroupName(): string | null {
    return this.activeClipName;
  }

  public getAvailableClipCount(): number {
    return this.allBoundClips.length;
  }

  public getAnimationParameters(): CharacterAnimationParameters {
    return this.animParams;
  }

  public getFootPlacementDiagnostics(): FootPlacementDiagnostics {
    return this.footPlacement.getDiagnostics();
  }

  /** Updates effective pelvis height scaling when height/leg morph targets are customized. */
  public setMorphProportionScale(scale: number): void {
    if (Number.isFinite(scale)) {
      this.morphHeightScale = Math.max(0.84, Math.min(1.16, scale));
    }
  }

  /**
   * Backwards-compatible Module 02D.5 update entry point.
   * Strictly requires real `physicalStepDistanceMeters` to advance grounded
   * walk/run/sprint cycles without fabricating distance from desired speed.
   * When omitted or zero on the ground, holds the character safely in `idle`.
   */
  public update(
    deltaSec: number,
    locomotion: LocomotionStateSnapshot,
    physicalStepDistanceMeters = 0
  ): void {
    if (this.disposed || this.mode === "inactive") return;
    const dt = sanitizeDeltaSec(deltaSec, 0.1);
    const grounded = locomotion.current !== "jump" && locomotion.current !== "fall";
    const rawStepDist = sanitizeFinite(physicalStepDistanceMeters, 0, 0, MAX_BLEND_STEP_DISTANCE);
    const realStepDist = rawStepDist > PHYSICAL_POSITION_NOISE_EPSILON ? rawStepDist : 0;
    const actualSpeed =
      grounded && realStepDist > 0 && dt > 1e-5
        ? Math.min(MAX_PHYSICAL_HORIZONTAL_SPEED, realStepDist / dt)
        : 0;

    const blendSample = this.fallbackBlendSpace.update(
      dt,
      actualSpeed,
      grounded ? realStepDist : 0,
      0,
      1,
      0,
      false,
      grounded
    );

    const effectiveCoreState: LocomotionStateId =
      grounded &&
      realStepDist === 0 &&
      (locomotion.current === "walk" ||
        locomotion.current === "run" ||
        locomotion.current === "sprint")
        ? "idle"
        : locomotion.current;

    const stateClip = this.clipByState.get(effectiveCoreState) ?? null;
    if (stateClip !== null) {
      if (this.activeDriver === "procedural") this.clearProceduralAccumulators();
      this.activeDriver = "authored";
      this.updateClipBlending(dt, effectiveCoreState, stateClip);
      return;
    }

    if (this.activeDriver === "authored") {
      this.stopAllAuthoredClips();
      this.clearProceduralAccumulators();
    }
    this.activeClipName = null;
    this.activeDriver = "procedural";

    this.animParams.state =
      effectiveCoreState === "landing" ? "landing_idle" : effectiveCoreState;
    this.animParams.previousState =
      locomotion.previous === "landing" ? "landing_idle" : locomotion.previous;
    this.animParams.stateTimeSec = sanitizeFinite(locomotion.stateTimeSec, 0, 0);
    this.animParams.stateProgress = sanitizeFinite(this.animParams.stateTimeSec / 0.25, 0, 0, 1);
    this.animParams.horizontalSpeed = actualSpeed;
    this.animParams.verticalSpeed = 0;
    this.animParams.normalizedSpeed = Math.min(1.5, actualSpeed / 7.15);
    this.animParams.localMoveX = 0;
    this.animParams.localMoveZ = 1;
    this.animParams.directionSector = blendSample.directionSector;
    this.animParams.crouchBlend = 0;
    this.animParams.strafeBlend = 0;
    this.animParams.angularVelocityRad = 0;
    this.animParams.turnDirection = 0;
    this.animParams.bankAngleRad = 0;
    this.animParams.cyclePhase = blendSample.cyclePhase;
    this.animParams.supportFoot = blendSample.supportFoot;
    this.animParams.leftFootStance = blendSample.leftFootStance;
    this.animParams.rightFootStance = blendSample.rightFootStance;
    this.animParams.jumpOrigin = "idle";
    this.animParams.dodgeDirection = "forward";
    this.animParams.impactIntensity = 0.5;
    this.animParams.grounded = grounded;

    this.poseLibrary.evaluate(dt, this.animParams, blendSample, this.poseBuffer);
    this.footPlacement.apply(
      dt,
      0,
      0,
      0,
      this.pelvisBindHeightMeters * this.morphHeightScale,
      this.animParams,
      this.poseBuffer
    );
    this.applyPoseBufferToSkeleton(dt, this.poseBuffer);
  }

  /**
   * Full biomechanical animation update combining 2D Blend Space,
   * multi-state Soulslike pose curves, free-move & strafe banking, smooth crouch overlay,
   * phase/slope-aware foot placement, and region-weighted shortest-arc blending.
   */
  public updateAdvanced(
    deltaSec: number,
    motion: CharacterMotionSnapshot,
    adv: AdvancedLocomotionSnapshot,
    blend: BlendSpaceSample,
    heightSampler?: WalkableHeightSampler
  ): void {
    if (this.disposed || this.mode === "inactive") return;
    const dt = sanitizeDeltaSec(deltaSec, 0.1);

    // Only delegate to an authored clip if the exact core locomotion state has a clip
    // and no specialized non-cyclic procedural transition (dodge/backstep/crouch/stop/pivot) is active
    const canUseCoreClip =
      !motion.crouching &&
      motion.evasionAction === "none" &&
      (adv.state === "idle" ||
        adv.state === "walk" ||
        adv.state === "run" ||
        adv.state === "sprint" ||
        adv.state === "jump" ||
        adv.state === "fall" ||
        adv.state === "landing_idle" ||
        adv.state === "landing_moving");

    const stateClip = canUseCoreClip ? (this.clipByState.get(adv.coreState) ?? null) : null;
    if (stateClip !== null) {
      if (this.activeDriver === "procedural") {
        this.clearProceduralAccumulators();
      }
      this.activeDriver = "authored";
      this.updateClipBlending(dt, adv.coreState, stateClip);
      return;
    }

    if (this.activeDriver === "authored") {
      this.stopAllAuthoredClips();
      this.clearProceduralAccumulators();
    }
    this.activeClipName = null;
    this.activeDriver = "procedural";

    const actualSpeed = sanitizeFinite(motion.actualHorizontalSpeed, 0, 0, MAX_PHYSICAL_HORIZONTAL_SPEED);
    const speedRatio = Math.min(1.0, actualSpeed / 7.15);

    // Athletic banking angle for both free-movement 90° turns AND strafe lateral acceleration
    let rawBank = 0;
    if (motion.grounded && !motion.physicallyBlocked) {
      if (!motion.strafeMode) {
        rawBank = Math.max(
          -0.36,
          Math.min(0.36, sanitizeFinite(motion.angularVelocityRad, 0, -20, 20) * speedRatio * 0.085)
        );
      } else {
        const latLean = -sanitizeFinite(blend.localX, 0, -1, 1) * speedRatio * 0.16;
        const turnLean = sanitizeFinite(motion.angularVelocityRad, 0, -20, 20) * speedRatio * 0.035;
        rawBank = Math.max(-0.24, Math.min(0.24, latLean + turnLean));
      }
    }
    const bankAlpha = 1 - Math.exp(-dt * 10.5);
    this.smoothedBankRad += (rawBank - this.smoothedBankRad) * bankAlpha;

    // Populate reusable zero-alloc animation parameters
    this.animParams.state = adv.state;
    this.animParams.previousState = adv.previousState;
    this.animParams.stateTimeSec = adv.stateTimeSec;
    this.animParams.stateProgress = adv.stateProgress;
    this.animParams.horizontalSpeed = actualSpeed;
    this.animParams.verticalSpeed = motion.verticalSpeed;
    this.animParams.normalizedSpeed = Math.min(1.5, actualSpeed / 7.15);
    this.animParams.localMoveX = blend.localX;
    this.animParams.localMoveZ = blend.localZ;
    this.animParams.directionSector = blend.directionSector;
    this.animParams.crouchBlend = motion.crouchBlend;
    this.animParams.strafeBlend = blend.strafeBlend;
    this.animParams.angularVelocityRad = motion.angularVelocityRad;
    this.animParams.turnDirection = adv.turnDirection;
    this.animParams.bankAngleRad = this.smoothedBankRad;
    this.animParams.cyclePhase = blend.cyclePhase;
    this.animParams.supportFoot =
      adv.state === "walk_stop" ||
      adv.state === "run_stop" ||
      adv.state === "sprint_stop" ||
      adv.state === "crouch_stop" ||
      adv.state === "walk_pivot" ||
      adv.state === "run_pivot" ||
      adv.state === "sprint_pivot"
        ? adv.stopSupportFoot
        : blend.supportFoot;
    this.animParams.leftFootStance = blend.leftFootStance;
    this.animParams.rightFootStance = blend.rightFootStance;
    this.animParams.jumpOrigin = adv.jumpOrigin;
    this.animParams.dodgeDirection = adv.dodgeDirection;
    this.animParams.impactIntensity = adv.impactIntensity;
    this.animParams.grounded = motion.grounded;

    // 1. Evaluate multi-layered procedural pose curves into reusable PoseBuffer
    this.poseLibrary.evaluate(dt, this.animParams, blend, this.poseBuffer);

    // 2. Apply phase- & slope-aware foot placement + proportion scaling on same PoseBuffer
    this.footPlacement.apply(
      dt,
      motion.worldX,
      motion.worldZ,
      motion.facingYaw,
      this.pelvisBindHeightMeters * this.morphHeightScale,
      this.animParams,
      this.poseBuffer,
      heightSampler
    );

    // 3. Single-writer write of smoothed pose offsets relative to bind pose
    this.applyPoseBufferToSkeleton(dt, this.poseBuffer);
  }

  public resetToBindPose(): void {
    this.stopAllAuthoredClips();
    this.clearProceduralAccumulators();
    this.poseLibrary.reset();
    this.footPlacement.reset();
    this.fallbackBlendSpace.reset();
    this.smoothedBankRad = 0;

    for (const joint of this.joints.values()) {
      if (joint.node.rotationQuaternion) {
        joint.node.rotationQuaternion.copyFrom(joint.bindRotation);
      }
      if (joint.name === "pelvis") {
        joint.node.position.set(
          joint.bindPositionX,
          joint.bindPositionY,
          joint.bindPositionZ
        );
      }
    }
  }

  private applyPoseBufferToSkeleton(dt: number, pose: ProceduralPoseBuffer): void {
    const isRolling =
      this.animParams.state === "dodge_roll" || this.animParams.state === "strafe_dodge";
    const baseRate = sanitizeFinite(pose.blendRate, 14.0, 2.0, 45.0);
    const pelvisPosAlpha = 1 - Math.exp(-dt * (baseRate * 1.12));

    this.currentPelvisX += (pose.pelvisOffsetX - this.currentPelvisX) * pelvisPosAlpha;
    this.currentPelvisY += (pose.pelvisOffsetY - this.currentPelvisY) * pelvisPosAlpha;
    this.currentPelvisZ += (pose.pelvisOffsetZ - this.currentPelvisZ) * pelvisPosAlpha;

    for (let i = 0; i < PROCEDURAL_BONE_NAMES.length; i++) {
      const bname: ProceduralBoneName = PROCEDURAL_BONE_NAMES[i];
      if (bname === "root") continue;
      const joint = this.joints.get(bname);
      if (!joint) continue;
      const target = pose.bones[bname];

      if (isRolling && bname === "pelvis") {
        // Direct tracking during 360° roll preserves continuous full rotation without wrap discontinuity
        joint.currentRx = target.rx;
        joint.currentRy = target.ry;
        joint.currentRz = target.rz;
      } else {
        // Region-specific follow-through rate + shortest-arc angular delta interpolation
        const regionScale = isRolling ? 1.2 : BONE_BLEND_RATE_SCALE[bname];
        const alpha = 1 - Math.exp(-dt * (baseRate * regionScale));

        joint.currentRx = this.wrapAngle(joint.currentRx);
        joint.currentRy = this.wrapAngle(joint.currentRy);
        joint.currentRz = this.wrapAngle(joint.currentRz);

        const dRx = this.wrapAngle(target.rx - joint.currentRx);
        const dRy = this.wrapAngle(target.ry - joint.currentRy);
        const dRz = this.wrapAngle(target.rz - joint.currentRz);

        joint.currentRx = this.wrapAngle(joint.currentRx + dRx * alpha);
        joint.currentRy = this.wrapAngle(joint.currentRy + dRy * alpha);
        joint.currentRz = this.wrapAngle(joint.currentRz + dRz * alpha);
      }

      if (joint.node.rotationQuaternion) {
        const layer = this.combatOverlay?.[bname];
        const mix = (base: number, axis: number) =>
          layer ? base + this.wrapAngle(layer[axis]! - base) * layer[3]! : base;
        Quaternion.RotationYawPitchRollToRef(
          mix(joint.currentRy, 1),
          mix(joint.currentRx, 0),
          mix(joint.currentRz, 2),
          this.tmpDelta
        );
        joint.bindRotation.multiplyToRef(this.tmpDelta, this.tmpFinal);
        joint.node.rotationQuaternion.copyFrom(this.tmpFinal);
      }

      if (bname === "pelvis") {
        joint.node.position.set(
          joint.bindPositionX + this.currentPelvisX,
          joint.bindPositionY + this.currentPelvisY +
            ((this.combatOverlay?.pelvisY?.[0] ?? 0) - this.currentPelvisY) * (this.combatOverlay?.pelvisY?.[3] ?? 0),
          joint.bindPositionZ + this.currentPelvisZ
        );
      }
    }
  }

  private wrapAngle(rad: number): number {
    if (!Number.isFinite(rad)) return 0;
    if (rad > Math.PI || rad < -Math.PI) {
      return Math.atan2(Math.sin(rad), Math.cos(rad));
    }
    return rad;
  }

  private clearProceduralAccumulators(): void {
    for (const joint of this.joints.values()) {
      joint.currentRx = 0;
      joint.currentRy = 0;
      joint.currentRz = 0;
    }
    this.currentPelvisX = 0;
    this.currentPelvisY = 0;
    this.currentPelvisZ = 0;
  }

  private stopAllAuthoredClips(): void {
    for (let i = 0; i < this.allBoundClips.length; i++) {
      const clip = this.allBoundClips[i];
      try {
        clip.setWeightForAllAnimatables(0);
        if (clip.isPlaying) {
          clip.stop();
        }
      } catch {
        // Ignore already-disposed groups
      }
    }
    this.activeClipName = null;
  }

  /** Camada de combate [rx, ry, rz, peso]; este controlador continua sendo o único a escrever nos ossos. */
  public combatOverlay: Readonly<Record<string, readonly number[]>> | null = null;

  private captureBindPose(skeleton: Skeleton): void {
    const requiredSet = new Set<string>(HUMANOID_REQUIRED_BONES);
    for (const bone of skeleton.bones) {
      if (!requiredSet.has(bone.name)) continue;
      const node = bone.getTransformNode();
      if (!node) continue;
      if (!node.rotationQuaternion) {
        node.rotationQuaternion = Quaternion.FromEulerVector(node.rotation);
      }
      const name = bone.name as HumanoidBoneName;
      if (name === "pelvis" && Number.isFinite(node.position.y) && node.position.y > 0.4) {
        this.pelvisBindHeightMeters = node.position.y;
      }
      this.joints.set(name, {
        name,
        node,
        bindRotation: node.rotationQuaternion.clone(),
        bindPositionX: node.position.x,
        bindPositionY: node.position.y,
        bindPositionZ: node.position.z,
        currentRx: 0,
        currentRy: 0,
        currentRz: 0,
      });
    }
  }

  private auditAndBindClips(animationGroups: readonly AnimationGroup[]): void {
    const jointNameByNode = new Map<TransformNode, HumanoidBoneName>();
    for (const joint of this.joints.values()) {
      jointNameByNode.set(joint.node, joint.name);
    }

    for (const group of animationGroups) {
      const duration = group.to - group.from;
      if (!Number.isFinite(duration) || duration <= 0) continue;

      const matchedBoneNames = new Set<HumanoidBoneName>();
      for (const targetedAnimation of group.targetedAnimations) {
        if (!targetedAnimation.target) continue;
        const boneName = jointNameByNode.get(targetedAnimation.target as TransformNode);
        if (boneName) matchedBoneNames.add(boneName);
      }
      if (matchedBoneNames.size === 0) continue;

      const lower = group.name.toLowerCase();
      const matchedState = ALL_LOCOMOTION_STATES.find((stateId) =>
        CLIP_NAME_PATTERNS[stateId].some((pattern) => lower.includes(pattern))
      );
      if (!matchedState || this.clipByState.has(matchedState)) continue;

      if (!hasCompleteLocomotionClipCoverage(matchedBoneNames)) {
        Logger.warn(
          "CharacterAnimationController",
          `Rejected partial locomotion clip "${group.name}" (${matchedBoneNames.size}/${REQUIRED_FULL_BODY_LOCOMOTION_BONES.length} required bones); procedural full-body locomotion remains authoritative.`,
          { matchedBones: [...matchedBoneNames] }
        );
        continue;
      }

      group.stop();
      group.setWeightForAllAnimatables(0);
      this.clipByState.set(matchedState, group);
      if (!this.allBoundClips.includes(group)) {
        this.allBoundClips.push(group);
      }
    }
  }

  private updateClipBlending(
    dt: number,
    state: LocomotionStateId,
    desired: AnimationGroup
  ): void {
    this.activeClipName = desired.name;
    const blendStep = Math.min(1, dt * 8.0);

    for (let i = 0; i < this.allBoundClips.length; i++) {
      const clip = this.allBoundClips[i];
      const isTarget = clip === desired;
      if (isTarget && !clip.isPlaying) {
        clip.start(state !== "jump" && state !== "landing", 1.0);
      }
      const nextWeight = isTarget
        ? Math.min(1, clip.weight + blendStep)
        : Math.max(0, clip.weight - blendStep);
      clip.setWeightForAllAnimatables(nextWeight);
      if (!isTarget && nextWeight <= 0.001 && clip.isPlaying) {
        clip.stop();
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resetToBindPose();
    this.allBoundClips.length = 0;
    this.clipByState.clear();
    this.joints.clear();
    this.activeClipName = null;
    this.activeDriver = "none";
    this.mode = "inactive";
  }
}
