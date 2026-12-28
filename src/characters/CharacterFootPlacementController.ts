import {
  sanitizeDeltaSec,
  sanitizeFinite,
  type CharacterAnimationParameters,
} from "./CharacterMovementConfig.js";
import type { ProceduralPoseBuffer } from "./CharacterProceduralAnimationLibrary.js";

export type WalkableHeightSampler = (x: number, z: number) => number;

export interface FootPlacementDiagnostics {
  readonly slopePitchRad: number;
  readonly slopeRollRad: number;
  readonly leftAnklePitchAdjustRad: number;
  readonly rightAnklePitchAdjustRad: number;
  readonly pelvisHeightScale: number;
  readonly groundedContactQuality: number;
}

interface MutableFootDiagnostics {
  slopePitchRad: number;
  slopeRollRad: number;
  leftAnklePitchAdjustRad: number;
  rightAnklePitchAdjustRad: number;
  pelvisHeightScale: number;
  groundedContactQuality: number;
}

const MALE_REFERENCE_PELVIS_Y = 0.96;
const SAMPLE_SPAN_METERS = 0.34;
const MAX_SLOPE_RAD = 0.48; // ~27.5 deg visual ankle clamp

/**
 * Phase- and terrain-aware Foot Placement & Slope Compensation Controller:
 * - Samples real walkable elevation (`ArenaNavigation.sampleWalkableHeight` or
 *   scene floor sampler) around the character's current world position & yaw.
 * - Computes local ground slope `(slopePitch, slopeRoll)` and aligns stance
 *   ankles (`foot_l`, `foot_r`, `toe_l`, `toe_r`) smoothly during grounded
 *   support phases so feet sit flush on ramps, stairs, and uneven ground.
 * - Distributes uphill/downhill and cross-slope biomechanical compensation across
 *   knees, hips, pelvis, lumbar/thoracic spine, and neck/head horizon stabilization.
 * - Scales pelvic vertical offsets proportionally to actual skeleton pelvis
 *   height (including active height/leg morphs) so feet never sink or float.
 * - Runs as the final pass over `ProceduralPoseBuffer` so only ONE controller
 *   writes bone transforms per frame (zero dual-writer conflicts).
 */
export class CharacterFootPlacementController {
  private readonly diagnostics: MutableFootDiagnostics = {
    slopePitchRad: 0,
    slopeRollRad: 0,
    leftAnklePitchAdjustRad: 0,
    rightAnklePitchAdjustRad: 0,
    pelvisHeightScale: 1,
    groundedContactQuality: 1,
  };

  private smoothedPitch = 0;
  private smoothedRoll = 0;

  public apply(
    deltaSec: number,
    worldX: number,
    worldZ: number,
    facingYaw: number,
    pelvisBindHeightMeters: number,
    params: CharacterAnimationParameters,
    pose: ProceduralPoseBuffer,
    heightSampler?: WalkableHeightSampler
  ): FootPlacementDiagnostics {
    const dt = sanitizeDeltaSec(deltaSec, 0.1);

    // 1. Proportion-aware pelvis offset scaling (adapts to skeleton pelvis height & morphs)
    const safePelvisH =
      Number.isFinite(pelvisBindHeightMeters) && pelvisBindHeightMeters > 0.4
        ? pelvisBindHeightMeters
        : MALE_REFERENCE_PELVIS_Y;
    const heightScale = Math.max(0.78, Math.min(1.18, safePelvisH / MALE_REFERENCE_PELVIS_Y));
    pose.pelvisOffsetY = sanitizeFinite(pose.pelvisOffsetY, 0, -1.2, 0.6) * heightScale;
    pose.pelvisOffsetX = sanitizeFinite(pose.pelvisOffsetX, 0, -0.5, 0.5) * heightScale;
    pose.pelvisOffsetZ = sanitizeFinite(pose.pelvisOffsetZ, 0, -0.5, 0.5);

    // Prevent excessive negative pelvis sink that would drive knees below Y=0
    const minPelvisDrop = -safePelvisH * 0.56;
    if (pose.pelvisOffsetY < minPelvisDrop) {
      pose.pelvisOffsetY = minPelvisDrop;
    }

    // 2. Sample local terrain slope in character frame when grounded
    let targetPitch = 0;
    let targetRoll = 0;

    if (
      params.grounded &&
      heightSampler &&
      Number.isFinite(worldX) &&
      Number.isFinite(worldZ) &&
      Number.isFinite(facingYaw) &&
      params.state !== "dodge_roll" &&
      params.state !== "strafe_dodge"
    ) {
      const sinY = Math.sin(facingYaw);
      const cosY = Math.cos(facingYaw);

      // Character forward = (+sinY, +cosY), right = (+cosY, -sinY)
      const hFront = heightSampler(worldX + sinY * SAMPLE_SPAN_METERS, worldZ + cosY * SAMPLE_SPAN_METERS);
      const hBack = heightSampler(worldX - sinY * SAMPLE_SPAN_METERS, worldZ - cosY * SAMPLE_SPAN_METERS);
      const hRight = heightSampler(worldX + cosY * SAMPLE_SPAN_METERS, worldZ - sinY * SAMPLE_SPAN_METERS);
      const hLeft = heightSampler(worldX - cosY * SAMPLE_SPAN_METERS, worldZ + sinY * SAMPLE_SPAN_METERS);

      if (
        Number.isFinite(hFront) &&
        Number.isFinite(hBack) &&
        Number.isFinite(hRight) &&
        Number.isFinite(hLeft)
      ) {
        const rawPitch = Math.atan2(hFront - hBack, SAMPLE_SPAN_METERS * 2);
        const rawRoll = Math.atan2(hLeft - hRight, SAMPLE_SPAN_METERS * 2);
        targetPitch = Math.max(-MAX_SLOPE_RAD, Math.min(MAX_SLOPE_RAD, rawPitch));
        targetRoll = Math.max(-MAX_SLOPE_RAD, Math.min(MAX_SLOPE_RAD, rawRoll));
      }
    }

    const alpha = 1 - Math.exp(-dt * 14.0);
    this.smoothedPitch = sanitizeFinite(this.smoothedPitch, 0, -MAX_SLOPE_RAD, MAX_SLOPE_RAD);
    this.smoothedRoll = sanitizeFinite(this.smoothedRoll, 0, -MAX_SLOPE_RAD, MAX_SLOPE_RAD);
    this.smoothedPitch += (targetPitch - this.smoothedPitch) * alpha;
    this.smoothedRoll += (targetRoll - this.smoothedRoll) * alpha;

    // 3. Apply stance-weighted ankle & toe alignment to local terrain plane
    const leftStance = params.grounded ? sanitizeFinite(params.leftFootStance, 1, 0, 1) : 0;
    const rightStance = params.grounded ? sanitizeFinite(params.rightFootStance, 1, 0, 1) : 0;

    const leftPitchAdj = -this.smoothedPitch * leftStance;
    const rightPitchAdj = -this.smoothedPitch * rightStance;
    const leftRollAdj = this.smoothedRoll * leftStance * 0.78;
    const rightRollAdj = this.smoothedRoll * rightStance * 0.78;

    const b = pose.bones;
    b.foot_l.rx += leftPitchAdj;
    b.foot_l.rz += leftRollAdj;
    b.toe_l.rx += this.smoothedPitch * 0.22 * leftStance;

    b.foot_r.rx += rightPitchAdj;
    b.foot_r.rz += rightRollAdj;
    b.toe_r.rx += this.smoothedPitch * 0.22 * rightStance;

    // 4. Full-body uphill/downhill & cross-slope biomechanical compensation
    const slopeAbs = Math.abs(this.smoothedPitch) + Math.abs(this.smoothedRoll) * 0.5;
    if (params.grounded && slopeAbs > 0.025) {
      const uphill = Math.max(0, this.smoothedPitch);
      const downhill = Math.max(0, -this.smoothedPitch);

      // Lower pelvis proportionally on steeper terrain so trailing/stance feet stay planted
      const slopeSink = Math.min(0.085, slopeAbs * 0.145) * heightScale;
      pose.pelvisOffsetY -= slopeSink;

      // Distribute knee & hip flexion differently for uphill drive vs downhill braking
      b.thigh_l.rx -= uphill * 0.26 * leftStance - downhill * 0.12 * leftStance;
      b.thigh_r.rx -= uphill * 0.26 * rightStance - downhill * 0.12 * rightStance;
      b.calf_l.rx += (slopeAbs * 0.24 + downhill * 0.18) * leftStance;
      b.calf_r.rx += (slopeAbs * 0.24 + downhill * 0.18) * rightStance;

      // Progressive pelvis & lumbar/thoracic pitch compensation (lean into uphill, check downhill)
      b.pelvis.rx += this.smoothedPitch * 0.16;
      b.spine_01.rx += this.smoothedPitch * 0.20;
      b.spine_02.rx += this.smoothedPitch * 0.12;
      b.neck.rx -= this.smoothedPitch * 0.18;
      b.head.rx -= this.smoothedPitch * 0.22;

      // Cross-slope pelvic tilt & upper-body vertical counterbalance
      if (Math.abs(this.smoothedRoll) > 0.02) {
        b.pelvis.rz += this.smoothedRoll * 0.22;
        b.spine_01.rz -= this.smoothedRoll * 0.14;
        b.spine_02.rz -= this.smoothedRoll * 0.10;
        b.head.rz -= this.smoothedRoll * 0.08;
      }
    }

    this.diagnostics.slopePitchRad = this.smoothedPitch;
    this.diagnostics.slopeRollRad = this.smoothedRoll;
    this.diagnostics.leftAnklePitchAdjustRad = leftPitchAdj;
    this.diagnostics.rightAnklePitchAdjustRad = rightPitchAdj;
    this.diagnostics.pelvisHeightScale = heightScale;
    this.diagnostics.groundedContactQuality = params.grounded
      ? Math.max(leftStance, rightStance)
      : 0;
    return this.diagnostics;
  }

  public getDiagnostics(): FootPlacementDiagnostics {
    return this.diagnostics;
  }

  public reset(): void {
    this.smoothedPitch = 0;
    this.smoothedRoll = 0;
    this.diagnostics.slopePitchRad = 0;
    this.diagnostics.slopeRollRad = 0;
    this.diagnostics.leftAnklePitchAdjustRad = 0;
    this.diagnostics.rightAnklePitchAdjustRad = 0;
    this.diagnostics.pelvisHeightScale = 1;
    this.diagnostics.groundedContactQuality = 1;
  }
}
