import type { BlendSpaceSample } from "./CharacterLocomotionBlendSpace.js";
import {
  MAX_PHYSICAL_HORIZONTAL_SPEED,
  sanitizeDeltaSec,
  sanitizeFinite,
  type CharacterAnimationParameters,
} from "./CharacterMovementConfig.js";

/** Exact 23 bone names matching `sb_humanoid_shared_v1` in both GLBs. */
export const PROCEDURAL_BONE_NAMES = [
  "root", "pelvis", "spine_01", "spine_02", "spine_03", "neck", "head",
  "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l",
  "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r",
  "thigh_l", "calf_l", "foot_l", "toe_l",
  "thigh_r", "calf_r", "foot_r", "toe_r",
] as const;

export type ProceduralBoneName = (typeof PROCEDURAL_BONE_NAMES)[number];

export interface BoneEulerPose {
  rx: number;
  ry: number;
  rz: number;
}

/**
 * Reusable zero-allocation pose buffer written by
 * `CharacterProceduralAnimationLibrary`, refined by
 * `CharacterFootPlacementController`, and applied once per frame by
 * `CharacterAnimationController`.
 */
export interface ProceduralPoseBuffer {
  readonly bones: Record<ProceduralBoneName, BoneEulerPose>;
  pelvisOffsetX: number;
  pelvisOffsetY: number;
  pelvisOffsetZ: number;
  /** Recommended blend responsiveness (rad/s exponential rate) for current state. */
  blendRate: number;
}

export function createProceduralPoseBuffer(): ProceduralPoseBuffer {
  const bones = {} as Record<ProceduralBoneName, BoneEulerPose>;
  for (let i = 0; i < PROCEDURAL_BONE_NAMES.length; i++) {
    bones[PROCEDURAL_BONE_NAMES[i]] = { rx: 0, ry: 0, rz: 0 };
  }
  return {
    bones,
    pelvisOffsetX: 0,
    pelvisOffsetY: 0,
    pelvisOffsetZ: 0,
    blendRate: 14.0,
  };
}

export function clearPoseBuffer(pose: ProceduralPoseBuffer): void {
  for (let i = 0; i < PROCEDURAL_BONE_NAMES.length; i++) {
    const b = pose.bones[PROCEDURAL_BONE_NAMES[i]];
    b.rx = 0;
    b.ry = 0;
    b.rz = 0;
  }
  pose.pelvisOffsetX = 0;
  pose.pelvisOffsetY = 0;
  pose.pelvisOffsetZ = 0;
  pose.blendRate = 14.0;
}

// ===========================================================================
// 8-KEYFRAME CYCLIC BIOMECHANICAL GAIT CURVES (Phase 0.00 -> 1.00, 8 stations)
// Stations: 0=Contact, 1=Down/Load, 2=MidStance, 3=PushOff, 4=OppContact,
//           5=OppDown, 6=MidSwing, 7=Reach
// Evaluated via cyclic Catmull-Rom spline for natural acceleration/deceleration.
// ===========================================================================

// Walk cycle curves (weighted stride with crisp heel-strike, mid-stance rise & toe push-off)
const WALK_THIGH_X:  readonly number[] = [-0.36, -0.23, 0.03, 0.30, 0.36, 0.14, -0.28, -0.42];
const WALK_CALF_X:   readonly number[] = [ 0.09,  0.26, 0.10, 0.18, 0.36, 0.66,  0.56,  0.14];
const WALK_FOOT_X:   readonly number[] = [-0.16,  0.04, 0.02, 0.24, 0.18, 0.06, -0.06, -0.18];
const WALK_TOE_X:    readonly number[] = [ 0.05,  0.00, 0.00,-0.26,-0.18,-0.04,  0.00,  0.06];
const WALK_ARM_X:    readonly number[] = [ 0.36,  0.28, 0.02,-0.28,-0.40,-0.30,  0.00,  0.28];
const WALK_ELBOW_X:  readonly number[] = [ 0.16,  0.20, 0.28, 0.44, 0.56, 0.46,  0.26,  0.18];
const WALK_PELVIS_Y: readonly number[] = [-0.024,-0.036,0.012,0.003,-0.024,-0.036,0.012,0.003];

const ARM_SPREAD_RAD = 0.12;
const ELBOW_FLEX_SCALE = 0.82;

// Run cycle curves (athletic Soulslike jog/run with clear drive & knee lift)
const RUN_THIGH_X:   readonly number[] = [-0.64, -0.37, 0.05, 0.46, 0.58, 0.21, -0.54, -0.76];
const RUN_CALF_X:    readonly number[] = [ 0.20,  0.54, 0.22, 0.30, 0.72, 1.22,  0.98,  0.28];
const RUN_FOOT_X:    readonly number[] = [-0.20,  0.08, 0.04, 0.36, 0.24, 0.10, -0.08, -0.22];
const RUN_TOE_X:     readonly number[] = [ 0.03,  0.00, 0.00,-0.34,-0.24,-0.06,  0.00,  0.05];
const RUN_ARM_X:     readonly number[] = [ 0.68,  0.50,-0.04,-0.60,-0.78,-0.54,  0.06,  0.56];
const RUN_ELBOW_X:   readonly number[] = [ 0.88,  0.98, 1.16, 1.38, 1.50, 1.34,  1.06,  0.90];
const RUN_PELVIS_Y:  readonly number[] = [-0.048,-0.072,0.020,0.032,-0.048,-0.072,0.020,0.032];

// Sprint cycle curves (aggressive forward drive, deep knee cycle & compact athletic arm pump)
const SPRINT_THIGH_X:  readonly number[] = [-0.84, -0.46, 0.09, 0.64, 0.74, 0.25, -0.76, -1.00];
const SPRINT_CALF_X:   readonly number[] = [ 0.24,  0.66, 0.26, 0.36, 0.92, 1.56,  1.26,  0.34];
const SPRINT_FOOT_X:   readonly number[] = [-0.18,  0.10, 0.06, 0.44, 0.28, 0.12, -0.10, -0.24];
const SPRINT_TOE_X:    readonly number[] = [ 0.03,  0.00, 0.00,-0.40,-0.28,-0.06,  0.00,  0.05];
const SPRINT_ARM_X:    readonly number[] = [ 0.92,  0.66,-0.08,-0.86,-1.04,-0.72,  0.08,  0.78];
const SPRINT_ELBOW_X:  readonly number[] = [ 1.08,  1.18, 1.38, 1.60, 1.68, 1.52,  1.24,  1.10];
const SPRINT_PELVIS_Y: readonly number[] = [-0.058,-0.090,0.028,0.046,-0.058,-0.090,0.028,0.046];

// Strafe lateral leg abduction/flexion curves
// Positive side = moving Right (+X local); mirrored cleanly for moving Left (-X local)
const STRAFE_LEAD_Z:   readonly number[] = [ 0.29,  0.19, 0.02,-0.12,-0.14,-0.02,  0.23,  0.35];
const STRAFE_TRAIL_Z:  readonly number[] = [-0.17, -0.06, 0.10, 0.23, 0.27, 0.14, -0.08, -0.19];
const STRAFE_KNEE_X:   readonly number[] = [ 0.28,  0.50, 0.28, 0.22, 0.36, 0.74,  0.64,  0.25];

function sampleCyclicCatmullRom(keys: readonly number[], phase01: number): number {
  const n = keys.length;
  const safePhase = Number.isFinite(phase01) ? phase01 : 0;
  const wrapped = ((safePhase % 1) + 1) % 1;
  const scaled = wrapped * n;
  const i1 = Math.floor(scaled) % n;
  const t = scaled - Math.floor(scaled);
  const i0 = (i1 - 1 + n) % n;
  const i2 = (i1 + 1) % n;
  const i3 = (i1 + 2) % n;

  const p0 = keys[i0];
  const p1 = keys[i1];
  const p2 = keys[i2];
  const p3 = keys[i3];

  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleTierCurve(
  walkKeys: readonly number[],
  runKeys: readonly number[],
  sprintKeys: readonly number[],
  wWalk: number,
  wRun: number,
  wSprint: number,
  phaseFwd: number,
  phaseBack: number,
  backMix: number
): number {
  const fwdVal =
    wWalk * sampleCyclicCatmullRom(walkKeys, phaseFwd) +
    wRun * sampleCyclicCatmullRom(runKeys, phaseFwd) +
    wSprint * sampleCyclicCatmullRom(sprintKeys, phaseFwd);
  if (backMix <= 0.001) return fwdVal;
  const backVal =
    wWalk * sampleCyclicCatmullRom(walkKeys, phaseBack) +
    wRun * sampleCyclicCatmullRom(runKeys, phaseBack) +
    wSprint * sampleCyclicCatmullRom(sprintKeys, phaseBack);
  return fwdVal + (backVal - fwdVal) * backMix;
}

function smoothstep01(t: number): number {
  if (!Number.isFinite(t)) return 0;
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function bellCurve(t: number): number {
  if (!Number.isFinite(t)) return 0;
  const c = Math.max(0, Math.min(1, t));
  return Math.sin(c * Math.PI);
}

/**
 * Multi-layered biomechanical procedural pose library:
 * Evaluates coordinated full-body poses across all 22 deforming bones of `sb_humanoid_shared_v1`
 * with progressive lumbar/thoracic spine coupling, pelvic obliquity & step absorption,
 * active clavicle/shoulder/3D-arm arcs, coordinated neck+head stabilization, and smooth
 * forward/strafe/backward phase blending.
 * Zero per-frame heap allocations.
 */
export class CharacterProceduralAnimationLibrary {
  private idleBreathTime = 0;

  public evaluate(
    deltaSec: number,
    params: CharacterAnimationParameters,
    blend: BlendSpaceSample,
    out: ProceduralPoseBuffer
  ): void {
    const dt = sanitizeDeltaSec(deltaSec, 0.1);
    this.idleBreathTime = (sanitizeFinite(this.idleBreathTime, 0) + dt * 1.45) % (Math.PI * 2);

    clearPoseBuffer(out);

    switch (params.state) {
      case "idle":
      case "crouch_idle":
        this.evaluateIdlePose(params, out);
        break;

      case "turn_in_place":
        this.evaluateTurnInPlace(params, out);
        break;

      case "walk":
      case "run":
      case "sprint":
      case "crouch_walk":
      case "crouch_run":
      case "crouch_sprint":
        this.evaluateLocomotionBlendSpacePose(blend, out);
        break;

      case "walk_stop":
      case "run_stop":
      case "sprint_stop":
      case "crouch_stop":
        this.evaluateStopPose(params, out);
        break;

      case "walk_pivot":
      case "run_pivot":
      case "sprint_pivot":
        this.evaluatePivotPose(params, out);
        break;

      case "jump":
        this.evaluateJumpPose(params, out);
        break;

      case "fall":
      case "high_fall":
        this.evaluateFallPose(params, out);
        break;

      case "landing_idle":
      case "landing_moving":
        this.evaluateLandingPose(params, blend, out);
        break;

      case "backstep":
        this.evaluateBackstepPose(params, out);
        break;

      case "dodge_roll":
      case "strafe_dodge":
        this.evaluateDodgeRollPose(params, out);
        break;
    }

    // Apply smooth continuous crouch posture layer across grounded states
    const safeCrouchBlend = sanitizeFinite(params.crouchBlend, 0, 0, 1);
    if (
      safeCrouchBlend > 0.001 &&
      params.state !== "dodge_roll" &&
      params.state !== "strafe_dodge" &&
      params.state !== "jump" &&
      params.state !== "fall" &&
      params.state !== "high_fall"
    ) {
      this.applyCrouchPostureOverlay(params, out);
    }

    // Apply athletic speed-proportional turn/strafe banking on grounded states
    const safeBankRad = sanitizeFinite(params.bankAngleRad, 0, -0.36, 0.36);
    if (
      params.grounded &&
      Math.abs(safeBankRad) > 0.002 &&
      params.state !== "dodge_roll" &&
      params.state !== "strafe_dodge"
    ) {
      this.applyTurnBanking(safeBankRad, out);
    }

    this.applyArmCorrections(out);
  }

  /**
   * Rig corrections applied to every pose:
   * - opens the upper arms away from the torso;
   * - flips the elbow: on this rig a positive X rotation bends the forearm backward.
   */
  private applyArmCorrections(out: ProceduralPoseBuffer): void {
    const b = out.bones;
    b.upperarm_l.rz += ARM_SPREAD_RAD;
    b.upperarm_r.rz -= ARM_SPREAD_RAD;
    b.lowerarm_l.rx *= -ELBOW_FLEX_SCALE;
    b.lowerarm_r.rx *= -ELBOW_FLEX_SCALE;
  }

  public reset(): void {
    this.idleBreathTime = 0;
  }

  // -------------------------------------------------------------------------
  // 1. IDLE (Athletic combat-ready open stance, living breath wave & weight shift)
  // -------------------------------------------------------------------------
  private evaluateIdlePose(params: CharacterAnimationParameters, out: ProceduralPoseBuffer): void {
    const breath = Math.sin(this.idleBreathTime);
    const breathDelayed = Math.sin(this.idleBreathTime - 0.55);
    const weightShift = Math.sin(this.idleBreathTime * 0.5);
    const b = out.bones;

    out.blendRate = 10.5;
    out.pelvisOffsetY = -0.016 + breath * 0.0045;
    out.pelvisOffsetX = weightShift * 0.010;

    // Subtle grounded pelvic poise + lateral weight transfer
    b.pelvis.rx = 0.032;
    b.pelvis.ry = -0.055 + weightShift * 0.022;
    b.pelvis.rz = weightShift * 0.018;

    // Progressive breathing expansion and counter-balance through lumbar -> thoracic spine
    b.spine_01.rx = 0.022 + breath * 0.010;
    b.spine_01.ry = 0.012 - weightShift * 0.008;
    b.spine_01.rz = -weightShift * 0.010;

    b.spine_02.rx = 0.024 + breath * 0.016;
    b.spine_02.ry = 0.020 - weightShift * 0.010;
    b.spine_02.rz = -weightShift * 0.008;

    b.spine_03.rx = 0.012 + breathDelayed * 0.018;
    b.spine_03.ry = 0.032 - weightShift * 0.008;
    b.spine_03.rz = -weightShift * 0.004;

    // Coordinated neck & head stabilization
    b.neck.rx = -0.022 - breathDelayed * 0.010;
    b.neck.ry = -0.012 + weightShift * 0.008;
    b.head.rx = -0.024 - breathDelayed * 0.012;
    b.head.ry = -0.014 + weightShift * 0.010;
    b.head.rz = -weightShift * 0.006;

    // Slight open athletic foot stagger (left slightly forward, knees soft & reactive to weight)
    const kneeLoad = weightShift * 0.025;
    b.thigh_l.rx = -0.085 - kneeLoad * 0.4;
    b.thigh_l.rz = 0.055;
    b.calf_l.rx = 0.145 + kneeLoad;
    b.foot_l.rx = -0.06 - kneeLoad * 0.5;

    b.thigh_r.rx = 0.052 + kneeLoad * 0.4;
    b.thigh_r.rz = -0.055;
    b.calf_r.rx = 0.085 - kneeLoad;
    b.foot_r.rx = -0.04 + kneeLoad * 0.5;

    // Clavicles & relaxed combat-ready arms with gentle respiratory rise
    b.clavicle_l.rz = -0.055 + breathDelayed * 0.012;
    b.clavicle_l.ry = 0.025;
    b.upperarm_l.rx = 0.06 + breathDelayed * 0.012;
    b.upperarm_l.ry = -0.05;
    b.upperarm_l.rz = -0.45 + breathDelayed * 0.016;
    b.lowerarm_l.rx = 0.26 + breathDelayed * 0.018;
    b.hand_l.rx = 0.06;

    b.clavicle_r.rz = 0.055 - breathDelayed * 0.012;
    b.clavicle_r.ry = -0.025;
    b.upperarm_r.rx = 0.045 + breathDelayed * 0.012;
    b.upperarm_r.ry = 0.05;
    b.upperarm_r.rz = 0.45 - breathDelayed * 0.016;
    b.lowerarm_r.rx = 0.24 + breathDelayed * 0.018;
    b.hand_r.rx = 0.06;

    // Preserve subtle speed-idle anticipation (physically bounded)
    const safeSpd = sanitizeFinite(params.horizontalSpeed, 0, 0, MAX_PHYSICAL_HORIZONTAL_SPEED);
    if (safeSpd > 0.05) {
      b.spine_02.rx += Math.min(0.16, safeSpd * 0.018);
    }
  }

  // -------------------------------------------------------------------------
  // 2. TURN IN PLACE / IDLE TURNAROUND (Head & shoulders lead hips)
  // -------------------------------------------------------------------------
  private evaluateTurnInPlace(params: CharacterAnimationParameters, out: ProceduralPoseBuffer): void {
    this.evaluateIdlePose(params, out);
    const b = out.bones;
    const dir = sanitizeFinite(params.turnDirection, 1) >= 0 ? 1 : -1;
    const stepWave = Math.sin(sanitizeFinite(params.stateTimeSec, 0, 0, 1000) * 9.5);
    const liftL = Math.max(0, stepWave);
    const liftR = Math.max(0, -stepWave);

    out.blendRate = 14.5;
    out.pelvisOffsetY -= 0.034;

    // Progressive head -> neck -> upper/mid/lower spine lead ahead of hips
    b.head.ry += dir * 0.22;
    b.neck.ry += dir * 0.14;
    b.spine_03.ry += dir * 0.18;
    b.spine_02.ry += dir * 0.13;
    b.spine_01.ry += dir * 0.07;
    b.pelvis.ry -= dir * 0.08;
    b.pelvis.rz += dir * 0.03;
    b.spine_02.rz -= dir * 0.025;

    // Short stepping feet in place with weight transfer
    b.thigh_l.rx -= liftL * 0.34;
    b.calf_l.rx += liftL * 0.56 + 0.10;
    b.foot_l.rx -= liftL * 0.18;

    b.thigh_r.rx -= liftR * 0.34;
    b.calf_r.rx += liftR * 0.56 + 0.10;
    b.foot_r.rx -= liftR * 0.18;

    // Clavicles & arms counterbalance rotation
    b.clavicle_l.ry += dir * 0.06;
    b.clavicle_r.ry += dir * 0.06;
    b.upperarm_l.rz += 0.08;
    b.upperarm_r.rz -= 0.08;
    b.lowerarm_l.rx += 0.18;
    b.lowerarm_r.rx += 0.18;
  }

  // -------------------------------------------------------------------------
  // 3. 2D LOCOMOTION BLEND SPACE (Walk / Run / Sprint + True Strafe + Smooth Backward)
  // -------------------------------------------------------------------------
  private evaluateLocomotionBlendSpacePose(
    blend: BlendSpaceSample,
    out: ProceduralPoseBuffer
  ): void {
    const b = out.bones;
    const pL = sanitizeFinite(blend.cyclePhase, 0, 0, 1);
    const pR = (pL + 0.5) % 1.0;

    // Continuous backward phase blend (eliminates abrupt phase snap at backW = 0.55)
    const backW = sanitizeFinite(blend.backwardBlend, 0, 0, 1);
    const backPhaseMix = smoothstep01((backW - 0.15) / 0.70);
    const bPL = (1.0 - pL) % 1.0;
    const bPR = (1.0 - pR) % 1.0;

    const wWalk = sanitizeFinite(blend.walkWeight, 0, 0, 1);
    const wRun = sanitizeFinite(blend.runWeight, 0, 0, 1);
    const wSprint = sanitizeFinite(blend.sprintWeight, 0, 0, 1);
    const wMove = Math.min(1, wWalk + wRun + wSprint);

    // Sample biomechanical keyframe curves across speed tiers with smooth fwd/back blending
    const lThigh = sampleTierCurve(WALK_THIGH_X, RUN_THIGH_X, SPRINT_THIGH_X, wWalk, wRun, wSprint, pL, bPL, backPhaseMix);
    const rThigh = sampleTierCurve(WALK_THIGH_X, RUN_THIGH_X, SPRINT_THIGH_X, wWalk, wRun, wSprint, pR, bPR, backPhaseMix);
    const lCalf = sampleTierCurve(WALK_CALF_X, RUN_CALF_X, SPRINT_CALF_X, wWalk, wRun, wSprint, pL, bPL, backPhaseMix);
    const rCalf = sampleTierCurve(WALK_CALF_X, RUN_CALF_X, SPRINT_CALF_X, wWalk, wRun, wSprint, pR, bPR, backPhaseMix);
    const lFoot = sampleTierCurve(WALK_FOOT_X, RUN_FOOT_X, SPRINT_FOOT_X, wWalk, wRun, wSprint, pL, bPL, backPhaseMix);
    const rFoot = sampleTierCurve(WALK_FOOT_X, RUN_FOOT_X, SPRINT_FOOT_X, wWalk, wRun, wSprint, pR, bPR, backPhaseMix);
    const lToe = sampleTierCurve(WALK_TOE_X, RUN_TOE_X, SPRINT_TOE_X, wWalk, wRun, wSprint, pL, bPL, backPhaseMix);
    const rToe = sampleTierCurve(WALK_TOE_X, RUN_TOE_X, SPRINT_TOE_X, wWalk, wRun, wSprint, pR, bPR, backPhaseMix);
    const lArm = sampleTierCurve(WALK_ARM_X, RUN_ARM_X, SPRINT_ARM_X, wWalk, wRun, wSprint, pL, bPL, backPhaseMix);
    const rArm = sampleTierCurve(WALK_ARM_X, RUN_ARM_X, SPRINT_ARM_X, wWalk, wRun, wSprint, pR, bPR, backPhaseMix);
    const lElbow = sampleTierCurve(WALK_ELBOW_X, RUN_ELBOW_X, SPRINT_ELBOW_X, wWalk, wRun, wSprint, pL, bPL, backPhaseMix);
    const rElbow = sampleTierCurve(WALK_ELBOW_X, RUN_ELBOW_X, SPRINT_ELBOW_X, wWalk, wRun, wSprint, pR, bPR, backPhaseMix);
    const pelvisY = sampleTierCurve(WALK_PELVIS_Y, RUN_PELVIS_Y, SPRINT_PELVIS_Y, wWalk, wRun, wSprint, pL, bPL, backPhaseMix);

    // Distinct forward torso inclination per speed tier (reduced during backward movement)
    const forwardLeanBase = wWalk * 0.085 + wRun * 0.25 + wSprint * 0.44;
    const forwardLean = forwardLeanBase * (1 - backW * 0.72) + backW * 0.06;

    // Harmonic cycle waves aligned to heel-strike at pL=0 (left leg forward -> pelvis leads left, chest counter-rotates right)
    const dirSign = 1 - 2 * backPhaseMix; // +1 forward -> -1 backward smoothly
    const phaseRad = pL * Math.PI * 2;
    const twistWave = -Math.cos(phaseRad) * dirSign;
    const twistLagWave = -Math.cos(phaseRad - 0.30) * dirSign;
    const hipDropWave = Math.sin(phaseRad);
    const stepImpactWave = Math.cos(phaseRad * 2); // twice per full cycle (peak absorption at each stance load)

    const pelvisTwistAmp = wWalk * 0.105 + wRun * 0.165 + wSprint * 0.23;
    const lateralSway = hipDropWave * (wWalk * 0.022 + wRun * 0.028 + wSprint * 0.032);
    const stepPitchPulse = stepImpactWave * (wWalk * 0.018 + wRun * 0.032 + wSprint * 0.045);

    // True lateral Strafe biomechanics
    const safeLocalX = sanitizeFinite(blend.localX, 0, -1, 1);
    const safeStrafeB = sanitizeFinite(blend.strafeBlend, 0, 0, 1);
    const latAmt = Math.abs(safeLocalX) * safeStrafeB;
    const latSign = safeLocalX >= 0 ? 1 : -1; // +1 = moving right, -1 = moving left
    const strafeScale = 1 - latAmt * 0.48;

    const latLeadZ = sampleCyclicCatmullRom(STRAFE_LEAD_Z, pL) * latAmt * (0.75 + wRun * 0.35 + wSprint * 0.45);
    const latTrailZ = sampleCyclicCatmullRom(STRAFE_TRAIL_Z, pR) * latAmt * (0.75 + wRun * 0.35 + wSprint * 0.45);
    const latKneeL = sampleCyclicCatmullRom(STRAFE_KNEE_X, pL) * latAmt * 0.45;
    const latKneeR = sampleCyclicCatmullRom(STRAFE_KNEE_X, pR) * latAmt * 0.45;

    // Hip/pelvis yaw into travel direction during Strafe Run & Strafe Sprint,
    // compensated progressively by lumbar/thoracic spine & neck/head toward forward reference
    const strafeHipYaw =
      latSign * latAmt * (wWalk * 0.22 + wRun * 0.46 + wSprint * 0.82);

    // Pelvic obliquity (hip drop on swing leg) attenuated cleanly during pure lateral strafe
    const hipDropAmp = (wWalk * 0.044 + wRun * 0.060 + wSprint * 0.072) * (1 - latAmt * 0.65);
    const hipDropRoll = hipDropWave * hipDropAmp;
    const strafePelvisRoll = -latSign * latAmt * (0.045 + wRun * 0.055 + wSprint * 0.075);

    out.blendRate = 14.0 + wSprint * 3.5;
    out.pelvisOffsetY = pelvisY - latAmt * (0.026 + wRun * 0.025 + wSprint * 0.032);
    out.pelvisOffsetX = lateralSway + latSign * Math.sin(phaseRad) * latAmt * 0.032;
    out.pelvisOffsetZ = -stepImpactWave * (wRun * 0.010 + wSprint * 0.016);

    // Pelvis: coordinated pitch (lean + impact), yaw (stride twist + strafe), roll (hip drop + strafe)
    b.pelvis.rx = forwardLean * 0.34 + stepPitchPulse * 0.55;
    b.pelvis.ry = twistWave * pelvisTwistAmp + strafeHipYaw;
    b.pelvis.rz = hipDropRoll + strafePelvisRoll;

    // Spine 01 -> 02 -> 03: progressive forward lean, step cushion, S-curve frontal counter-tilt & axial counter-rotation
    b.spine_01.rx = forwardLean * 0.27 + stepPitchPulse * 0.45;
    b.spine_02.rx = forwardLean * 0.24 + stepPitchPulse * 0.35;
    b.spine_03.rx = forwardLean * 0.16 + stepPitchPulse * 0.25;

    const spineCounterYaw = -twistLagWave * pelvisTwistAmp * 1.38 - strafeHipYaw * 0.88;
    b.spine_01.ry = spineCounterYaw * 0.22;
    b.spine_02.ry = spineCounterYaw * 0.38;
    b.spine_03.ry = spineCounterYaw * 0.40;

    // Frontal S-curve counter-tilt keeps shoulders balanced over shifting hips
    b.spine_01.rz = -hipDropRoll * 0.46 - strafePelvisRoll * 0.22;
    b.spine_02.rz = -hipDropRoll * 0.36 - strafePelvisRoll * 0.18;
    b.spine_03.rz = -hipDropRoll * 0.22 - strafePelvisRoll * 0.12;

    // Coordinated Neck & Head stabilization (horizon level + gaze forward)
    const headCounterPitch = -forwardLean * 0.86 - stepPitchPulse * 0.70;
    b.neck.rx = headCounterPitch * 0.44;
    b.head.rx = headCounterPitch * 0.56;
    b.neck.ry = twistLagWave * pelvisTwistAmp * 0.22 - strafeHipYaw * 0.05;
    b.head.ry = twistLagWave * pelvisTwistAmp * 0.28 - strafeHipYaw * 0.07;
    b.neck.rz = -strafePelvisRoll * 0.22;
    b.head.rz = -strafePelvisRoll * 0.28;

    // Legs (combining sagittal gait curves + genuine lateral sidestep abduction)
    const backAmp = 1 - backW * 0.22;
    b.thigh_l.rx = lThigh * strafeScale * backAmp - latAmt * 0.16;
    b.calf_l.rx = Math.max(0.06, lCalf * (1 - latAmt * 0.25) + latKneeL);
    b.foot_l.rx = lFoot * (1 - latAmt * 0.35);
    b.toe_l.rx = lToe * (1 - latAmt * 0.4);

    b.thigh_r.rx = rThigh * strafeScale * backAmp - latAmt * 0.16;
    b.calf_r.rx = Math.max(0.06, rCalf * (1 - latAmt * 0.25) + latKneeR);
    b.foot_r.rx = rFoot * (1 - latAmt * 0.35);
    b.toe_r.rx = rToe * (1 - latAmt * 0.4);

    if (latSign > 0) {
      b.thigh_r.rz = -latLeadZ;
      b.thigh_l.rz = latTrailZ;
    } else {
      b.thigh_l.rz = latLeadZ;
      b.thigh_r.rz = -latTrailZ;
    }
    b.foot_l.rz = -b.thigh_l.rz * 0.45;
    b.foot_r.rz = -b.thigh_r.rz * 0.45;

    // Shoulders, Clavicles & 3D Arms (coupled to chest twist, forward lean & stride cadence)
    const armRestZ = 0.44 - wRun * 0.06 - wSprint * 0.10 - latAmt * 0.08;
    const armSwingScale = 1 - latAmt * 0.35;
    const backArmScale = 1 - backW * 0.35;
    const lArmDrive = lArm * armSwingScale * backArmScale;
    const rArmDrive = rArm * armSwingScale * backArmScale;

    // Cancel torso lean so arm swing stays centered relative to gravity, then shift slightly back for bent elbows
    const torsoPitch = forwardLean * 1.01 + stepPitchPulse * 0.8;
    const swingBack = wWalk * 0.14 + (wRun + wSprint) * 0.30;
    const shoulderBounce = stepImpactWave * (wRun * 0.022 + wSprint * 0.032);

    // Active clavicles protract/retract (ry) and elevate/cushion (rz) in true GLB rig coordinates:
    // armDrive < 0 = arm swinging forward (+Z); clavicle_l.ry < 0 & clavicle_r.ry > 0 protract shoulders forward.
    const lWristLag = sampleTierCurve(WALK_ARM_X, RUN_ARM_X, SPRINT_ARM_X, wWalk, wRun, wSprint, (pL + 0.90) % 1, (bPL + 0.10) % 1, backPhaseMix) * armSwingScale * backArmScale;
    const rWristLag = sampleTierCurve(WALK_ARM_X, RUN_ARM_X, SPRINT_ARM_X, wWalk, wRun, wSprint, (pR + 0.90) % 1, (bPR + 0.10) % 1, backPhaseMix) * armSwingScale * backArmScale;

    b.clavicle_l.ry = lArmDrive * (0.19 + wRun * 0.05 + wSprint * 0.09);
    b.clavicle_l.rz = -0.045 + wSprint * 0.03 - lArmDrive * 0.075 - shoulderBounce;
    b.upperarm_l.rx = lArmDrive - torsoPitch + swingBack;
    b.upperarm_l.ry = lArmDrive * (0.20 + wRun * 0.09 + wSprint * 0.12);
    b.upperarm_l.rz = -armRestZ - Math.max(0, -lArmDrive) * 0.07 + Math.max(0, lArmDrive) * 0.04;
    b.lowerarm_l.rx = Math.max(0.16, lElbow * (0.78 + wMove * 0.22));
    b.hand_l.rx = 0.06 + wSprint * 0.06 + lWristLag * 0.16;
    b.hand_l.ry = lArmDrive * 0.045;
    b.hand_l.rz = -lArmDrive * 0.032;

    b.clavicle_r.ry = -rArmDrive * (0.19 + wRun * 0.05 + wSprint * 0.09);
    b.clavicle_r.rz = 0.045 - wSprint * 0.03 + rArmDrive * 0.075 + shoulderBounce;
    b.upperarm_r.rx = rArmDrive - torsoPitch + swingBack;
    b.upperarm_r.ry = -rArmDrive * (0.20 + wRun * 0.09 + wSprint * 0.12);
    b.upperarm_r.rz = armRestZ + Math.max(0, -rArmDrive) * 0.07 - Math.max(0, rArmDrive) * 0.04;
    b.lowerarm_r.rx = Math.max(0.16, rElbow * (0.78 + wMove * 0.22));
    b.hand_r.rx = 0.06 + wSprint * 0.06 + rWristLag * 0.16;
    b.hand_r.ry = -rArmDrive * 0.045;
    b.hand_r.rz = rArmDrive * 0.032;

    // Respiração secundária durante a locomoção: o abdômen inicia a expansão,
    // a caixa torácica acompanha com pequeno atraso e as clavículas cedem.
    // A amplitude diminui em corrida rápida para não competir com o ciclo respiratório.
    const breathRate = 1 + wRun * 0.35 + wSprint * 0.65;
    const breathIn = Math.sin(this.idleBreathTime * breathRate);
    const breathOut = Math.sin(this.idleBreathTime * breathRate - 0.48);
    const breathScale = Math.max(0.42, 1 - wRun * 0.28 - wSprint * 0.42);
    b.spine_01.rx += breathIn * 0.0025 * breathScale;
    b.spine_02.rx += breathIn * 0.0050 * breathScale;
    b.spine_03.rx += breathOut * 0.0080 * breathScale;
    b.clavicle_l.rz -= breathOut * 0.0035 * breathScale;
    b.clavicle_r.rz += breathOut * 0.0035 * breathScale;
  }

  // -------------------------------------------------------------------------
  // 4. STOP ANIMATIONS (Progressive braking, full spine counter-rotation & weight settle)
  // -------------------------------------------------------------------------
  private evaluateStopPose(params: CharacterAnimationParameters, out: ProceduralPoseBuffer): void {
    this.evaluateIdlePose(params, out);
    const b = out.bones;
    const t = smoothstep01(params.stateProgress);
    const brakeEnvelope = Math.sin(Math.min(1, t * 1.15) * Math.PI) * (1 - t * 0.35);

    const intensity =
      params.state === "sprint_stop"
        ? 1.0
        : params.state === "run_stop"
          ? 0.68
          : params.state === "crouch_stop"
            ? 0.55
            : 0.36;

    const leftLead = params.supportFoot === "left";
    const sgn = leftLead ? 1 : -1;

    out.blendRate = 16.5;
    out.pelvisOffsetY -= (0.045 + 0.135 * intensity) * brakeEnvelope;
    out.pelvisOffsetZ -= 0.045 * intensity * brakeEnvelope;
    out.pelvisOffsetX += sgn * 0.022 * intensity * brakeEnvelope;

    // Continuous braking check across pelvis -> lumbar -> thoracic -> neck -> head
    b.pelvis.rx = -0.10 * intensity * brakeEnvelope;
    b.pelvis.ry = sgn * 0.20 * intensity * brakeEnvelope;
    b.pelvis.rz = -sgn * 0.06 * intensity * brakeEnvelope;

    b.spine_01.rx = -0.07 * intensity * brakeEnvelope;
    b.spine_01.ry = -sgn * 0.05 * intensity * brakeEnvelope;
    b.spine_01.rz = sgn * 0.035 * intensity * brakeEnvelope;

    b.spine_02.rx = -0.05 * intensity * brakeEnvelope;
    b.spine_02.ry = -sgn * 0.08 * intensity * brakeEnvelope;
    b.spine_02.rz = sgn * 0.025 * intensity * brakeEnvelope;

    b.spine_03.rx = -0.02 * intensity * brakeEnvelope;
    b.spine_03.ry = -sgn * 0.09 * intensity * brakeEnvelope;

    b.neck.rx = 0.05 * intensity * brakeEnvelope;
    b.neck.ry = sgn * 0.04 * intensity * brakeEnvelope;
    b.head.rx = 0.07 * intensity * brakeEnvelope;
    b.head.ry = sgn * 0.05 * intensity * brakeEnvelope;

    // Lead foot braces firmly ahead; trailing leg steps in cleanly toward resting stance
    const leadThigh = -0.58 * intensity * brakeEnvelope;
    const leadCalf = (0.42 + 0.52 * intensity) * brakeEnvelope;
    const trailThigh = 0.34 * intensity * brakeEnvelope * (1 - t);
    const trailCalf = 0.45 * intensity * brakeEnvelope;

    if (leftLead) {
      b.thigh_l.rx = leadThigh;
      b.calf_l.rx = leadCalf + 0.12;
      b.foot_l.rx = -0.22 * intensity * brakeEnvelope;
      b.thigh_r.rx = trailThigh;
      b.calf_r.rx = trailCalf + 0.10;
      b.foot_r.rx = 0.14 * intensity * brakeEnvelope;
    } else {
      b.thigh_r.rx = leadThigh;
      b.calf_r.rx = leadCalf + 0.12;
      b.foot_r.rx = -0.22 * intensity * brakeEnvelope;
      b.thigh_l.rx = trailThigh;
      b.calf_l.rx = trailCalf + 0.10;
      b.foot_l.rx = 0.14 * intensity * brakeEnvelope;
    }

    // Shoulders & arms flare naturally for braking counterbalance then relax
    b.clavicle_l.ry = sgn * 0.08 * intensity * brakeEnvelope;
    b.clavicle_r.ry = sgn * 0.08 * intensity * brakeEnvelope;
    b.clavicle_l.rz = -0.05 + 0.06 * intensity * brakeEnvelope;
    b.clavicle_r.rz = 0.05 - 0.06 * intensity * brakeEnvelope;

    b.upperarm_l.rz = -0.44 + 0.26 * intensity * brakeEnvelope;
    b.upperarm_r.rz = 0.44 - 0.26 * intensity * brakeEnvelope;
    b.upperarm_l.rx = -sgn * 0.30 * intensity * brakeEnvelope;
    b.upperarm_r.rx = sgn * 0.30 * intensity * brakeEnvelope;
    b.lowerarm_l.rx = 0.34 + 0.34 * intensity * brakeEnvelope;
    b.lowerarm_r.rx = 0.34 + 0.34 * intensity * brakeEnvelope;
  }

  // -------------------------------------------------------------------------
  // 5. 180° PIVOT ANIMATIONS (Cutback compression, shoulder whip & reversal drive)
  // -------------------------------------------------------------------------
  private evaluatePivotPose(params: CharacterAnimationParameters, out: ProceduralPoseBuffer): void {
    const b = out.bones;
    const t = smoothstep01(params.stateProgress);
    const peak = bellCurve(t);
    const dir = params.turnDirection >= 0 ? 1 : -1;
    const intensity =
      params.state === "sprint_pivot" ? 1.0 : params.state === "run_pivot" ? 0.72 : 0.42;

    out.blendRate = 18.0;
    out.pelvisOffsetY = -(0.065 + 0.145 * intensity) * peak;
    out.pelvisOffsetX = -dir * 0.045 * intensity * peak;

    // Deep lean into cutback + progressive abdominal/thoracic whip into new heading
    b.pelvis.rx = (0.14 + 0.18 * intensity) * peak;
    b.pelvis.ry = -dir * 0.32 * intensity * (1 - t);
    b.pelvis.rz = dir * 0.22 * intensity * peak;

    b.spine_01.rx = 0.10 * intensity * peak;
    b.spine_01.ry = dir * 0.18 * intensity * peak;
    b.spine_01.rz = dir * 0.08 * intensity * peak;

    b.spine_02.rx = 0.14 * intensity * peak;
    b.spine_02.ry = dir * 0.26 * intensity * peak;
    b.spine_02.rz = dir * 0.06 * intensity * peak;

    b.spine_03.rx = 0.08 * intensity * peak;
    b.spine_03.ry = dir * 0.30 * intensity * peak;

    b.neck.ry = dir * 0.18 * peak;
    b.neck.rz = -dir * 0.08 * peak;
    b.head.ry = dir * 0.26 * peak;
    b.head.rz = -dir * 0.12 * peak;
    b.head.rx = -0.10 * intensity * peak;

    // Outside pivot foot plants heavily; inside leg drives out into reversal
    const leftPivot = params.supportFoot === "left";
    if (leftPivot) {
      b.thigh_l.rx = -0.54 * intensity * peak;
      b.thigh_l.rz = 0.16 * peak;
      b.calf_l.rx = 0.80 * intensity * peak + 0.16;
      b.foot_l.rx = -0.26 * peak;

      b.thigh_r.rx = 0.30 * intensity * (1 - t) - 0.38 * t;
      b.calf_r.rx = 0.64 * peak + 0.14;
      b.toe_r.rx = -0.24 * (1 - t) * peak;
    } else {
      b.thigh_r.rx = -0.54 * intensity * peak;
      b.thigh_r.rz = -0.16 * peak;
      b.calf_r.rx = 0.80 * intensity * peak + 0.16;
      b.foot_r.rx = -0.26 * peak;

      b.thigh_l.rx = 0.30 * intensity * (1 - t) - 0.38 * t;
      b.calf_l.rx = 0.64 * peak + 0.14;
      b.toe_l.rx = -0.24 * (1 - t) * peak;
    }

    // Shoulders & wide rotational counterbalance arms
    b.clavicle_l.ry = -dir * 0.12 * intensity * peak;
    b.clavicle_r.ry = -dir * 0.12 * intensity * peak;
    b.clavicle_l.rz = 0.06 * intensity * peak;
    b.clavicle_r.rz = -0.06 * intensity * peak;

    b.upperarm_l.rz = -0.34 + 0.28 * intensity * peak;
    b.upperarm_r.rz = 0.34 - 0.28 * intensity * peak;
    b.upperarm_l.rx = dir * 0.44 * intensity * peak;
    b.upperarm_r.rx = -dir * 0.44 * intensity * peak;
    b.lowerarm_l.rx = 0.62 + 0.44 * intensity * peak;
    b.lowerarm_r.rx = 0.62 + 0.44 * intensity * peak;
  }

  // -------------------------------------------------------------------------
  // 6. JUMP (Takeoff launch -> athletic airborne extension/tuck -> apex poise)
  // -------------------------------------------------------------------------
  private evaluateJumpPose(params: CharacterAnimationParameters, out: ProceduralPoseBuffer): void {
    const b = out.bones;
    const t = sanitizeFinite(params.stateProgress, 0, 0, 1);
    const isMoving = params.jumpOrigin !== "idle";
    const isSprint = params.jumpOrigin === "sprint";
    const isStrafe = params.jumpOrigin === "strafe";
    const latLean = isStrafe ? sanitizeFinite(params.localMoveX, 0, -1, 1) * 0.22 : 0;

    out.blendRate = 20.0;

    const launch = smoothstep01(t / 0.18);
    const tuck = smoothstep01((t - 0.08) / 0.35);

    out.pelvisOffsetY = -0.065 * (1 - launch) + 0.045 * tuck;

    // Coordinated torso drive & slight airborne counter-twist matching lead knee
    b.pelvis.rx = 0.10 + (isSprint ? 0.15 : 0.05) * tuck;
    b.pelvis.ry = 0.08 * tuck;
    b.pelvis.rz = -latLean * tuck;

    b.spine_01.rx = 0.08 + (isSprint ? 0.10 : 0.04) * tuck;
    b.spine_01.ry = -0.03 * tuck;
    b.spine_01.rz = latLean * 0.35 * tuck;

    b.spine_02.rx = -0.03 + (isSprint ? 0.08 : 0.01) * tuck;
    b.spine_02.ry = -0.05 * tuck;
    b.spine_03.rx = -0.02 * (1 - launch) + 0.04 * tuck;
    b.spine_03.ry = -0.04 * tuck;

    b.neck.rx = -0.04 * tuck;
    b.head.rx = -0.06 * tuck;
    b.head.rz = latLean * 0.35 * tuck;

    // Asymmetric athletic leap: lead knee high, trailing leg swept back
    b.thigh_l.rx = -0.18 - (0.68 + (isSprint ? 0.20 : 0)) * tuck;
    b.thigh_l.rz = 0.08 + Math.max(0, -latLean);
    b.calf_l.rx = 0.24 + (0.86 - (isSprint ? 0.18 : 0)) * tuck;
    b.foot_l.rx = 0.26 * tuck;

    b.thigh_r.rx = (isMoving ? 0.30 + (isSprint ? 0.26 : 0) : -0.24) * tuck;
    b.thigh_r.rz = -0.08 - Math.max(0, latLean);
    b.calf_r.rx = 0.18 + (0.58 + (isSprint ? 0.28 : 0)) * tuck;
    b.foot_r.rx = 0.30 * tuck;

    // Clavicles lift & arms thrust outward/balanced for airborne stability
    b.clavicle_l.rz = 0.10 * tuck;
    b.clavicle_l.ry = -0.06 * tuck;
    b.upperarm_l.rx = -0.34 * tuck + (isSprint ? 0.38 : 0) * tuck;
    b.upperarm_l.rz = -0.20 + 0.44 * tuck;
    b.lowerarm_l.rx = 0.54 + 0.28 * tuck;

    b.clavicle_r.rz = -0.10 * tuck;
    b.clavicle_r.ry = 0.06 * tuck;
    b.upperarm_r.rx = -0.34 * tuck - (isSprint ? 0.38 : 0) * tuck;
    b.upperarm_r.rz = 0.20 - 0.44 * tuck;
    b.lowerarm_r.rx = 0.54 + 0.28 * tuck;
  }

  // -------------------------------------------------------------------------
  // 7. FALL & HIGH FALL (Airborne balance wave & ground anticipation)
  // -------------------------------------------------------------------------
  private evaluateFallPose(params: CharacterAnimationParameters, out: ProceduralPoseBuffer): void {
    const b = out.bones;
    const isHigh = params.state === "high_fall";
    const airWave = Math.sin(sanitizeFinite(params.stateTimeSec, 0, 0, 1000) * (isHigh ? 7.5 : 3.5));

    out.blendRate = 12.5;
    out.pelvisOffsetY = 0.02;

    b.pelvis.rx = isHigh ? 0.22 : 0.12;
    b.pelvis.ry = isHigh ? airWave * 0.08 : 0;
    b.spine_01.rx = isHigh ? 0.12 : 0.06;
    b.spine_02.rx = isHigh ? -0.05 : 0.02;
    b.spine_02.ry = isHigh ? -airWave * 0.08 : 0;
    b.spine_03.rx = isHigh ? -0.04 : 0.01;
    b.neck.rx = 0.06;
    b.head.rx = 0.08;

    // Legs prepare for ground reach (with subtle cycling in prolonged high fall)
    b.thigh_l.rx = -0.34 + (isHigh ? airWave * 0.22 : 0);
    b.thigh_l.rz = 0.10;
    b.calf_l.rx = 0.52 + (isHigh ? Math.max(0, airWave) * 0.36 : 0);
    b.foot_l.rx = 0.20;

    b.thigh_r.rx = -0.20 - (isHigh ? airWave * 0.22 : 0);
    b.thigh_r.rz = -0.10;
    b.calf_r.rx = 0.36 + (isHigh ? Math.max(0, -airWave) * 0.36 : 0);
    b.foot_r.rx = 0.18;

    // Arms spread wide (and higher during prolonged high fall)
    const armSpread = isHigh ? 0.72 + airWave * 0.12 : 0.32;
    b.clavicle_l.rz = isHigh ? 0.18 : 0.07;
    b.upperarm_l.rx = -0.22 + (isHigh ? -0.25 : 0);
    b.upperarm_l.rz = armSpread;
    b.lowerarm_l.rx = isHigh ? 0.74 : 0.46;

    b.clavicle_r.rz = isHigh ? -0.18 : -0.07;
    b.upperarm_r.rx = -0.22 + (isHigh ? -0.25 : 0);
    b.upperarm_r.rz = -armSpread;
    b.lowerarm_r.rx = isHigh ? 0.74 : 0.46;
  }

  // -------------------------------------------------------------------------
  // 8. LANDING IDLE (Heavy weight) vs LANDING MOVING (Momentum-preserving)
  // -------------------------------------------------------------------------
  private evaluateLandingPose(
    params: CharacterAnimationParameters,
    blend: BlendSpaceSample,
    out: ProceduralPoseBuffer
  ): void {
    const isMoving = params.state === "landing_moving";
    if (isMoving) {
      this.evaluateLocomotionBlendSpacePose(blend, out);
    } else {
      this.evaluateIdlePose(params, out);
    }

    const b = out.bones;
    const t = smoothstep01(params.stateProgress);
    const safeImpact = sanitizeFinite(params.impactIntensity, 0.5, 0, 1);
    const absorb = (1 - t) * (0.45 + 0.55 * safeImpact) * (isMoving ? 0.58 : 1.0);

    out.blendRate = 22.0;
    out.pelvisOffsetY -= (isMoving ? 0.14 : 0.26) * absorb;

    // Full-body impact compression distributed through pelvis -> spine -> shoulders -> neck/head
    b.pelvis.rx += 0.24 * absorb;
    b.spine_01.rx += 0.20 * absorb;
    b.spine_02.rx += 0.16 * absorb;
    b.spine_03.rx += 0.10 * absorb;
    b.neck.rx -= 0.09 * absorb;
    b.head.rx -= 0.12 * absorb;

    b.thigh_l.rx -= 0.78 * absorb;
    b.calf_l.rx += 1.24 * absorb;
    b.foot_l.rx -= 0.38 * absorb;

    b.thigh_r.rx -= 0.68 * absorb;
    b.calf_r.rx += 1.14 * absorb;
    b.foot_r.rx -= 0.34 * absorb;

    // Shoulders dip slightly & arms brace outward to absorb heavy landing impact
    b.clavicle_l.rz -= 0.08 * absorb;
    b.clavicle_r.rz += 0.08 * absorb;
    b.upperarm_l.rx += 0.28 * absorb;
    b.upperarm_l.rz += 0.24 * absorb;
    b.lowerarm_l.rx += 0.48 * absorb;

    b.upperarm_r.rx += 0.28 * absorb;
    b.upperarm_r.rz -= 0.24 * absorb;
    b.lowerarm_r.rx += 0.48 * absorb;
  }

  // -------------------------------------------------------------------------
  // 9. BACKSTEP (Crisp low backward dash, full-body bracing & recovery)
  // -------------------------------------------------------------------------
  private evaluateBackstepPose(params: CharacterAnimationParameters, out: ProceduralPoseBuffer): void {
    const b = out.bones;
    const t = smoothstep01(params.stateProgress);
    const dashCurve = bellCurve(t);
    const settle = smoothstep01((t - 0.55) / 0.45);

    out.blendRate = 22.0;
    out.pelvisOffsetY = -0.14 * dashCurve - 0.08 * (1 - settle) * t;

    b.pelvis.rx = 0.22 * dashCurve;
    b.spine_01.rx = 0.18 * dashCurve;
    b.spine_02.rx = 0.14 * dashCurve;
    b.spine_03.rx = 0.08 * dashCurve;
    b.neck.rx = -0.08 * dashCurve;
    b.head.rx = -0.12 * dashCurve;

    // Wide braced combat crouch landing after swift backward glide
    b.thigh_l.rx = -0.58 * dashCurve;
    b.thigh_l.rz = 0.12 * dashCurve;
    b.calf_l.rx = 0.96 * dashCurve + 0.14;
    b.foot_l.rx = -0.28 * dashCurve;

    b.thigh_r.rx = -0.34 * dashCurve;
    b.thigh_r.rz = -0.12 * dashCurve;
    b.calf_r.rx = 0.72 * dashCurve + 0.12;
    b.foot_r.rx = -0.18 * dashCurve;

    b.clavicle_l.ry = 0.08 * dashCurve;
    b.clavicle_r.ry = -0.08 * dashCurve;
    b.upperarm_l.rx = 0.26 * dashCurve;
    b.upperarm_l.rz = -0.26;
    b.lowerarm_l.rx = 0.68 * dashCurve + 0.22;

    b.upperarm_r.rx = 0.22 * dashCurve;
    b.upperarm_r.rz = 0.26;
    b.lowerarm_r.rx = 0.64 * dashCurve + 0.22;
  }

  // -------------------------------------------------------------------------
  // 10. DODGE ROLL & STRAFE DODGE (Forward, Left, Right, Backroll)
  // -------------------------------------------------------------------------
  private evaluateDodgeRollPose(params: CharacterAnimationParameters, out: ProceduralPoseBuffer): void {
    const b = out.bones;
    const t = sanitizeFinite(params.stateProgress, 0, 0, 1);
    const tuck = bellCurve(t);
    const rollAngle = smoothstep01(Math.max(0, Math.min(1, (t - 0.08) / 0.76))) * Math.PI * 2;
    const recovery = t > 0.78 ? 1 - (t - 0.78) / 0.22 : 1;

    out.blendRate = 28.0;
    out.pelvisOffsetY = -0.38 * tuck - 0.14 * (1 - t) * recovery;

    let shoulderBias = 0;
    if (params.dodgeDirection === "backward") {
      b.pelvis.rx = -rollAngle;
    } else if (params.dodgeDirection === "left") {
      b.pelvis.rz = -rollAngle;
      b.pelvis.rx = 0.35 * tuck;
      b.pelvis.ry = -0.28 * tuck;
      shoulderBias = -1;
    } else if (params.dodgeDirection === "right") {
      b.pelvis.rz = rollAngle;
      b.pelvis.rx = 0.35 * tuck;
      b.pelvis.ry = 0.28 * tuck;
      shoulderBias = 1;
    } else {
      b.pelvis.rx = rollAngle;
      b.pelvis.ry = 0.22 * tuck;
      b.pelvis.rz = -0.18 * tuck;
      shoulderBias = 0.6;
    }

    // Tight acrobatic curl through the roll with shoulder-roll twist, uncurling into crouch recovery
    b.spine_01.rx = 0.32 * tuck;
    b.spine_02.rx = 0.36 * tuck;
    b.spine_03.rx = 0.32 * tuck;
    b.spine_02.ry = shoulderBias * 0.16 * tuck;
    b.spine_03.ry = shoulderBias * 0.18 * tuck;
    b.neck.rx = 0.28 * tuck;
    b.head.rx = 0.26 * tuck;

    b.thigh_l.rx = -1.25 * tuck - 0.24 * recovery;
    b.calf_l.rx = 1.75 * tuck + 0.32 * recovery;
    b.foot_l.rx = 0.25 * tuck;

    b.thigh_r.rx = -1.15 * tuck - 0.20 * recovery;
    b.calf_r.rx = 1.65 * tuck + 0.28 * recovery;
    b.foot_r.rx = 0.25 * tuck;

    b.clavicle_l.ry = 0.14 * tuck;
    b.clavicle_r.ry = -0.14 * tuck;
    b.upperarm_l.rx = -0.78 * tuck;
    b.upperarm_l.rz = -0.26;
    b.lowerarm_l.rx = 1.48 * tuck + 0.24;

    b.upperarm_r.rx = -0.68 * tuck;
    b.upperarm_r.rz = 0.26;
    b.lowerarm_r.rx = 1.42 * tuck + 0.24;
  }

  // -------------------------------------------------------------------------
  // 11. SMOOTH CONTINUOUS CROUCH LAYER
  // -------------------------------------------------------------------------
  private applyCrouchPostureOverlay(
    params: CharacterAnimationParameters,
    out: ProceduralPoseBuffer
  ): void {
    const b = out.bones;
    const c = smoothstep01(params.crouchBlend);
    const moving = sanitizeFinite(params.horizontalSpeed, 0, 0, MAX_PHYSICAL_HORIZONTAL_SPEED) > 0.25 ? 1 : 0;

    out.pelvisOffsetY -= (moving ? 0.29 : 0.36) * c;

    // Hunched forward stealth silhouette with coordinated neck+head counter-pitch
    b.pelvis.rx += (moving ? 0.24 : 0.28) * c;
    b.spine_01.rx += 0.22 * c;
    b.spine_02.rx += 0.20 * c;
    b.spine_03.rx += 0.14 * c;
    b.neck.rx -= 0.22 * c;
    b.head.rx -= 0.28 * c;

    if (!moving) {
      b.thigh_l.rx = b.thigh_l.rx * (1 - c) + -1.18 * c;
      b.calf_l.rx = b.calf_l.rx * (1 - c) + 1.48 * c;
      b.foot_l.rx = b.foot_l.rx * (1 - c) + -0.32 * c;

      b.thigh_r.rx = b.thigh_r.rx * (1 - c) + -0.52 * c;
      b.calf_r.rx = b.calf_r.rx * (1 - c) + 1.62 * c;
      b.foot_r.rx = b.foot_r.rx * (1 - c) + 0.36 * c;
      b.toe_r.rx = -0.36 * c;
    } else {
      b.thigh_l.rx = b.thigh_l.rx * 0.85 - 0.68 * c;
      b.calf_l.rx = Math.min(1.85, b.calf_l.rx * 0.8 + 0.92 * c);
      b.foot_l.rx -= 0.20 * c;

      b.thigh_r.rx = b.thigh_r.rx * 0.85 - 0.68 * c;
      b.calf_r.rx = Math.min(1.85, b.calf_r.rx * 0.8 + 0.92 * c);
      b.foot_r.rx -= 0.20 * c;
    }

    b.clavicle_l.ry += 0.08 * c;
    b.clavicle_r.ry -= 0.08 * c;
    b.upperarm_l.rx += 0.22 * c;
    b.upperarm_l.rz = b.upperarm_l.rz * (1 - c * 0.4) - 0.12 * c;
    b.lowerarm_l.rx = Math.max(b.lowerarm_l.rx, 0.68 * c);

    b.upperarm_r.rx += 0.18 * c;
    b.upperarm_r.rz = b.upperarm_r.rz * (1 - c * 0.4) + 0.12 * c;
    b.lowerarm_r.rx = Math.max(b.lowerarm_r.rx, 0.64 * c);
  }

  // -------------------------------------------------------------------------
  // 12. SPEED-PROPORTIONAL TURN & STRAFE BANKING
  // -------------------------------------------------------------------------
  private applyTurnBanking(bankAngleRad: number, out: ProceduralPoseBuffer): void {
    const clamped = sanitizeFinite(bankAngleRad, 0, -0.36, 0.36);
    const b = out.bones;
    b.pelvis.rz += clamped * 0.48;
    b.spine_01.rz += clamped * 0.22;
    b.spine_02.rz += clamped * 0.18;
    b.spine_03.rz += clamped * 0.10;
    // Coordinated neck & head keep the horizon level and anticipate the turn
    b.neck.rz -= clamped * 0.20;
    b.head.rz -= clamped * 0.26;
    b.neck.ry += clamped * 0.24;
    b.head.ry += clamped * 0.36;
  }
}
