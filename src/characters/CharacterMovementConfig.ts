/**
 * Central movement, physical synchronization, angular turn/pivot classification,
 * and biomechanical locomotion configuration for Soul's Burden (Module 02D.6.1).
 * Single source of truth consumed by Rapier movement, locomotion state transitions,
 * 2D blend space, procedural pose curves, foot placement, and regression tests.
 */

export type SupportFoot = "left" | "right";

export type MotionDirectionSector =
  | "neutral"
  | "forward"
  | "forward_left"
  | "forward_right"
  | "strafe_left"
  | "strafe_right"
  | "backward"
  | "backward_left"
  | "backward_right";

export type TurnClassificationId =
  | "none"
  | "small_turn"
  | "medium_turn"
  | "turn_90"
  | "sharp_turn"
  | "pivot_180"
  | "turn_in_place";

export type EvasionActionId = "none" | "backstep" | "dodge_roll" | "strafe_dodge";

export type DodgeDirectionId = "forward" | "backward" | "left" | "right";

export type JumpOriginId = "idle" | "walk" | "run" | "sprint" | "strafe";

export type AdvancedLocomotionStateId =
  | "idle"
  | "walk"
  | "run"
  | "sprint"
  | "walk_stop"
  | "run_stop"
  | "sprint_stop"
  | "crouch_stop"
  | "walk_pivot"
  | "run_pivot"
  | "sprint_pivot"
  | "turn_in_place"
  | "crouch_idle"
  | "crouch_walk"
  | "crouch_run"
  | "crouch_sprint"
  | "jump"
  | "fall"
  | "high_fall"
  | "landing_idle"
  | "landing_moving"
  | "backstep"
  | "dodge_roll"
  | "strafe_dodge";

/**
 * Horizontal position jitter below this threshold (0.1mm per fixed step, ~0.006 m/s)
 * is treated as zero physical displacement so solver micro-noise never advances gait phase.
 */
export const PHYSICAL_POSITION_NOISE_EPSILON = 1e-4;
export const MAX_PHYSICAL_HORIZONTAL_SPEED = 25.0;
export const MAX_PHYSICAL_VERTICAL_SPEED = 60.0;
export const MAX_BLEND_STEP_DISTANCE = 5.0;

/** Clamps a timestep strictly to `[0, maxDeltaSec]`, converting `NaN`/`Infinity` to `0`. */
export function sanitizeDeltaSec(deltaSec: number, maxDeltaSec = 0.1): number {
  if (!Number.isFinite(deltaSec) || deltaSec <= 0) return 0;
  return deltaSec > maxDeltaSec ? maxDeltaSec : deltaSec;
}

/** Sanitizes a numeric value to a finite range `[min, max]`, falling back on `NaN`/`Infinity`. */
export function sanitizeFinite(
  value: number,
  fallback = 0,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY
): number {
  if (!Number.isFinite(value)) return fallback;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export interface CharacterMovementConfig {
  // Standing speed tiers (m/s)
  readonly walkSpeed: number;
  readonly runSpeed: number;
  readonly sprintSpeed: number;

  // Crouched speed tiers (m/s)
  readonly crouchWalkSpeed: number;
  readonly crouchRunSpeed: number;
  readonly crouchSprintSpeed: number;

  // Directional speed multipliers when orientation-preserved strafe is active
  readonly strafeLateralMultiplier: number;
  readonly strafeBackwardMultiplier: number;

  // Acceleration, deceleration, braking & inertia (m/s^2)
  readonly groundAcceleration: number;
  readonly groundDeceleration: number;
  readonly brakingDeceleration: number;
  readonly directionChangeAcceleration: number;
  readonly airAcceleration: number;

  // Analog stick thresholds (0..1)
  readonly inputDeadzone: number;
  readonly analogWalkMaxTilt: number;

  // Angular kinematics (rad/s & rad/s^2)
  readonly rotationSpeedRad: number;
  readonly sprintRotationSpeedRad: number;
  readonly rotationAccelerationRad: number;
  readonly pivotMinSpeedMps: number;
  readonly pivotAngleThresholdRad: number;
  readonly pivotCooldownSec: number;
  readonly turnInPlaceThresholdRad: number;

  // Vertical & evasive impulses
  readonly gravity: number;
  readonly jumpImpulse: number;
  readonly dodgeImpulse: number;
  readonly dodgeDurationSec: number;
  readonly backstepImpulse: number;
  readonly backstepDurationSec: number;
  readonly evadeCooldownSec: number;

  // Stride lengths (meters per full 2-step gait cycle) for distance-synced legs
  readonly walkStrideLength: number;
  readonly runStrideLength: number;
  readonly sprintStrideLength: number;
  readonly strafeWalkStrideLength: number;
  readonly strafeRunStrideLength: number;
  readonly strafeSprintStrideLength: number;
  readonly crouchWalkStrideLength: number;
  readonly crouchRunStrideLength: number;
  /** Shorter effective stride in crouch sprint yields the faster leg cadence observed at 13:23. */
  readonly crouchSprintStrideLength: number;

  // Rapier kinematic capsule dimensions (meters)
  readonly standingCapsuleHalfHeight: number;
  readonly crouchCapsuleHalfHeight: number;
  readonly capsuleRadius: number;
  readonly controllerSkinOffset: number;
}

export const DEFAULT_CHARACTER_MOVEMENT_CONFIG: Readonly<CharacterMovementConfig> = {
  walkSpeed: 1.95,
  runSpeed: 4.75,
  sprintSpeed: 7.15,

  crouchWalkSpeed: 1.25,
  crouchRunSpeed: 2.65,
  crouchSprintSpeed: 3.65,

  strafeLateralMultiplier: 0.88,
  strafeBackwardMultiplier: 0.78,

  groundAcceleration: 13.5,
  groundDeceleration: 14.5,
  brakingDeceleration: 21.0,
  directionChangeAcceleration: 18.0,
  airAcceleration: 4.6,

  inputDeadzone: 0.08,
  analogWalkMaxTilt: 0.48,

  rotationSpeedRad: 11.5,
  sprintRotationSpeedRad: 8.8,
  rotationAccelerationRad: 48.0,
  pivotMinSpeedMps: 1.35,
  pivotAngleThresholdRad: 2.25, // ~129 deg reversal triggers pivot
  pivotCooldownSec: 0.36,
  turnInPlaceThresholdRad: 0.55, // ~31.5 deg

  gravity: 22.0,
  jumpImpulse: 7.2,
  dodgeImpulse: 8.2,
  dodgeDurationSec: 0.56,
  backstepImpulse: 6.4,
  backstepDurationSec: 0.42,
  evadeCooldownSec: 0.14,

  walkStrideLength: 1.48,
  runStrideLength: 2.38,
  sprintStrideLength: 2.95,
  strafeWalkStrideLength: 1.28,
  strafeRunStrideLength: 1.92,
  strafeSprintStrideLength: 2.45,
  crouchWalkStrideLength: 1.12,
  crouchRunStrideLength: 1.65,
  crouchSprintStrideLength: 1.42,

  standingCapsuleHalfHeight: 0.52,
  crouchCapsuleHalfHeight: 0.24,
  capsuleRadius: 0.34,
  controllerSkinOffset: 0.04,
};

/**
 * Resolves desired horizontal target speed from normalized analog input
 * magnitude `[0, 1]`, walk-toggle modifier, sprint input, and crouch state.
 * Preserves smooth analog gradation across Walk -> Run -> Sprint.
 */
export function resolveTargetMovementSpeed(
  inputMagnitude: number,
  walkModifier: boolean,
  sprintRequested: boolean,
  crouching: boolean,
  cfg: CharacterMovementConfig = DEFAULT_CHARACTER_MOVEMENT_CONFIG
): number {
  const mag = Math.max(0, Math.min(1, Number.isFinite(inputMagnitude) ? inputMagnitude : 0));
  if (mag <= cfg.inputDeadzone) return 0;

  const walkCap = crouching ? cfg.crouchWalkSpeed : cfg.walkSpeed;
  const runCap = crouching ? cfg.crouchRunSpeed : cfg.runSpeed;
  const sprintCap = crouching ? cfg.crouchSprintSpeed : cfg.sprintSpeed;

  if (walkModifier) {
    const tWalk = (mag - cfg.inputDeadzone) / Math.max(1e-4, 1 - cfg.inputDeadzone);
    return walkCap * (0.35 + 0.65 * tWalk);
  }

  if (mag <= cfg.analogWalkMaxTilt) {
    const t = (mag - cfg.inputDeadzone) / Math.max(1e-4, cfg.analogWalkMaxTilt - cfg.inputDeadzone);
    return walkCap * (0.28 + 0.72 * t);
  }

  const tRun = (mag - cfg.analogWalkMaxTilt) / Math.max(1e-4, 1 - cfg.analogWalkMaxTilt);
  if (sprintRequested && tRun >= 0.45) {
    const tSprint = (tRun - 0.45) / 0.55;
    return runCap + (sprintCap - runCap) * tSprint;
  }

  return walkCap + (runCap - walkCap) * tRun;
}

// ===========================================================================
// ROBUST ANGULAR TURN & 180° PIVOT CLASSIFICATION (Module 02D.6.1 — Fix 04)
// Uses dot + 2D cross product + acos with explicit tie-breaking at exact ±180°,
// never relying on fragile `Math.abs(deltaYaw) >= Math.PI` comparisons.
// ===========================================================================

export interface TurnClassificationResult {
  classification: TurnClassificationId;
  /** Exact unsigned turn angle in [0, PI] radians. */
  absAngleRad: number;
  /** Signed turn delta in [-PI, +PI] radians (+ right/CW, - left/CCW). */
  signedAngleRad: number;
  /** Consistent turn direction (+1 right/CW, -1 left/CCW, 0 none). */
  turnDirection: -1 | 0 | 1;
  /** Cosine of the angle between current and desired directions (dot product). */
  dotProduct: number;
  /** True when the turn meets speed & angular thresholds for a 180°/reversal pivot. */
  shouldPivot: boolean;
}

export function createTurnClassificationResult(): TurnClassificationResult {
  return {
    classification: "none",
    absAngleRad: 0,
    signedAngleRad: 0,
    turnDirection: 0,
    dotProduct: 1,
    shouldPivot: false,
  };
}

/**
 * Classifies angular direction change between a current heading vector `(curX, curZ)`
 * and a desired direction vector `(desX, desZ)` using dot product, 2D cross product,
 * and `Math.acos`. Safe for 0°, ±45°, ±90°, ±135°, 179°, 180°, 181° (normalized),
 * and -180° without boundary glitches or random sign flips.
 */
export function classifyTurnVectorsToRef(
  curX: number,
  curZ: number,
  desX: number,
  desZ: number,
  actualHorizontalSpeed: number,
  preferredTurnDir: -1 | 1,
  cfg: CharacterMovementConfig,
  out: TurnClassificationResult
): TurnClassificationResult {
  const curLen = Math.hypot(curX, curZ);
  const desLen = Math.hypot(desX, desZ);

  if (
    !Number.isFinite(curLen) ||
    !Number.isFinite(desLen) ||
    curLen < 1e-5 ||
    desLen < 1e-5
  ) {
    out.classification = "none";
    out.absAngleRad = 0;
    out.signedAngleRad = 0;
    out.turnDirection = 0;
    out.dotProduct = 1;
    out.shouldPivot = false;
    return out;
  }

  const cx = curX / curLen;
  const cz = curZ / curLen;
  const dx = desX / desLen;
  const dz = desZ / desLen;

  const dot = Math.max(-1, Math.min(1, cx * dx + cz * dz));
  // Left-handed Babylon Y-up (+Z forward, +X right):
  // Yaw increases clockwise (+X from +Z), so positive right turn has cz*dx - cx*dz > 0.
  const cross = cz * dx - cx * dz;
  const absAngle = Math.acos(dot);

  let turnDir: -1 | 0 | 1 = 0;
  if (absAngle < 1e-3) {
    turnDir = 0;
  } else if (Math.abs(cross) > 1e-4) {
    turnDir = cross > 0 ? 1 : -1;
  } else if (dot < -0.99) {
    // Deterministic tie-breaker near exact ±180° so pivot direction never flickers
    turnDir = preferredTurnDir >= 0 ? 1 : -1;
  } else {
    turnDir = 0;
  }

  const signedAngle = turnDir === 0 ? 0 : turnDir * absAngle;
  const speed = Number.isFinite(actualHorizontalSpeed) ? Math.max(0, actualHorizontalSpeed) : 0;

  let classification: TurnClassificationId = "none";
  if (absAngle < 0.2) {
    // < ~11.5 deg: ignore tiny noise / oscillations
    classification = "none";
  } else if (speed < 0.25) {
    classification = absAngle >= cfg.turnInPlaceThresholdRad ? "turn_in_place" : "small_turn";
  } else if (absAngle < 0.96) {
    // ~11.5..55 deg (covers 45 deg)
    classification = "small_turn";
  } else if (absAngle < 1.31) {
    // ~55..75 deg
    classification = "medium_turn";
  } else if (absAngle < 2.09) {
    // ~75..120 deg (covers ±90 deg)
    classification = "turn_90";
  } else if (absAngle < 2.62) {
    // ~120..150 deg (covers 135 deg)
    classification = "sharp_turn";
  } else {
    // >= ~150 deg up to 180 deg (covers 179°, 180°, 181° normalized, -180°)
    classification = "pivot_180";
  }

  const pivotDotThreshold = Math.cos(cfg.pivotAngleThresholdRad); // cos(2.25) ≈ -0.628
  const shouldPivot =
    speed >= cfg.pivotMinSpeedMps &&
    (classification === "pivot_180" || dot <= pivotDotThreshold + 1e-4);

  out.classification = classification;
  out.absAngleRad = absAngle;
  out.signedAngleRad = signedAngle;
  out.turnDirection = turnDir;
  out.dotProduct = dot;
  out.shouldPivot = shouldPivot;
  return out;
}

/**
 * Convenience yaw-based wrapper around `classifyTurnVectorsToRef`.
 * Handles arbitrary unnormalized yaw angles (e.g., 181°, -180°, 540°) cleanly.
 */
export function classifyYawTurnToRef(
  currentYawRad: number,
  targetYawRad: number,
  actualHorizontalSpeed: number,
  preferredTurnDir: -1 | 1,
  cfg: CharacterMovementConfig,
  out: TurnClassificationResult
): TurnClassificationResult {
  const safeCur = Number.isFinite(currentYawRad) ? currentYawRad : 0;
  const safeTgt = Number.isFinite(targetYawRad) ? targetYawRad : safeCur;
  return classifyTurnVectorsToRef(
    Math.sin(safeCur),
    Math.cos(safeCur),
    Math.sin(safeTgt),
    Math.cos(safeTgt),
    actualHorizontalSpeed,
    preferredTurnDir,
    cfg,
    out
  );
}

// ===========================================================================
// REAL PHYSICAL DISPLACEMENT TRACKER (Module 02D.6.1 — Fix 03)
// Strictly separates Movement Intent from Actual Physical Rapier Displacement.
// Zero per-frame allocations.
// ===========================================================================

export interface PhysicalMotionStepSnapshot {
  readonly stepDx: number;
  readonly stepDy: number;
  readonly stepDz: number;
  /** Real horizontal displacement covered in this fixed physics step (0 when blocked or noise). */
  readonly stepDistanceMeters: number;
  readonly actualVelX: number;
  readonly actualVelZ: number;
  readonly actualHorizontalSpeed: number;
  readonly actualVerticalSpeed: number;
  readonly blockedRatio: number;
  readonly physicallyBlocked: boolean;
}

interface MutablePhysicalStep {
  stepDx: number;
  stepDy: number;
  stepDz: number;
  stepDistanceMeters: number;
  actualVelX: number;
  actualVelZ: number;
  actualHorizontalSpeed: number;
  actualVerticalSpeed: number;
  blockedRatio: number;
  physicallyBlocked: boolean;
}

/**
 * Measures actual physical displacement across matched fixed-timestep intervals
 * (`prevPhysicsPos -> currPhysicsPos`) after Rapier completes its step.
 * Guarantees that blocked characters against walls produce `stepDistanceMeters = 0`
 * and `actualHorizontalSpeed = 0` regardless of held player input.
 */
export class CharacterPhysicalMotionTracker {
  private prevX = 0;
  private prevY = 0;
  private prevZ = 0;
  private initialized = false;

  private readonly latest: MutablePhysicalStep = {
    stepDx: 0,
    stepDy: 0,
    stepDz: 0,
    stepDistanceMeters: 0,
    actualVelX: 0,
    actualVelZ: 0,
    actualHorizontalSpeed: 0,
    actualVerticalSpeed: 0,
    blockedRatio: 0,
    physicallyBlocked: false,
  };

  public reset(x: number, y: number, z: number): void {
    this.prevX = Number.isFinite(x) ? x : 0;
    this.prevY = Number.isFinite(y) ? y : 0;
    this.prevZ = Number.isFinite(z) ? z : 0;
    this.initialized = true;
    this.latest.stepDx = 0;
    this.latest.stepDy = 0;
    this.latest.stepDz = 0;
    this.latest.stepDistanceMeters = 0;
    this.latest.actualVelX = 0;
    this.latest.actualVelZ = 0;
    this.latest.actualHorizontalSpeed = 0;
    this.latest.actualVerticalSpeed = 0;
    this.latest.blockedRatio = 0;
    this.latest.physicallyBlocked = false;
  }

  /**
   * Call immediately after Rapier's fixed step finishes (`physics.step(fixedDt)`).
   * `physicsDeltaSec` MUST be the exact fixed simulation timestep for this step.
   */
  public recordFixedStep(
    currX: number,
    currY: number,
    currZ: number,
    physicsDeltaSec: number,
    desiredHorizontalSpeed: number
  ): PhysicalMotionStepSnapshot {
    const safeX = Number.isFinite(currX) ? currX : this.prevX;
    const safeY = Number.isFinite(currY) ? currY : this.prevY;
    const safeZ = Number.isFinite(currZ) ? currZ : this.prevZ;

    if (!this.initialized) {
      this.reset(safeX, safeY, safeZ);
      return this.latest;
    }

    const safeDesired = sanitizeFinite(desiredHorizontalSpeed, 0, 0, MAX_PHYSICAL_HORIZONTAL_SPEED);
    const dt = sanitizeDeltaSec(physicsDeltaSec, 0.1);
    if (dt <= 1e-5) {
      this.latest.stepDx = 0;
      this.latest.stepDy = 0;
      this.latest.stepDz = 0;
      this.latest.stepDistanceMeters = 0;
      this.latest.actualVelX = 0;
      this.latest.actualVelZ = 0;
      this.latest.actualHorizontalSpeed = 0;
      this.latest.actualVerticalSpeed = 0;
      this.latest.blockedRatio = 0;
      this.latest.physicallyBlocked = false;
      return this.latest;
    }

    const rawDx = safeX - this.prevX;
    const rawDy = safeY - this.prevY;
    const rawDz = safeZ - this.prevZ;

    const rawHorizDist = Math.hypot(rawDx, rawDz);
    const hasRealHorizMove = rawHorizDist > PHYSICAL_POSITION_NOISE_EPSILON;
    const hasRealVertMove = Math.abs(rawDy) > PHYSICAL_POSITION_NOISE_EPSILON;

    // Anchor preservation: only advance the reference anchor when displacement
    // genuinely exceeds the sub-millimeter solver noise floor. This prevents
    // oscillating +/- jitter around a stationary point from doubling across frames
    // and avoids discarding slow cumulative drift.
    if (hasRealHorizMove) {
      this.prevX = safeX;
      this.prevZ = safeZ;
    }
    if (hasRealVertMove) {
      this.prevY = safeY;
    }

    const maxStepHoriz = MAX_PHYSICAL_HORIZONTAL_SPEED * dt;
    const cleanHorizDist = hasRealHorizMove ? Math.min(rawHorizDist, maxStepHoriz) : 0;
    const horizScale = hasRealHorizMove && rawHorizDist > 1e-8 ? cleanHorizDist / rawHorizDist : 0;
    const cleanDx = hasRealHorizMove ? rawDx * horizScale : 0;
    const cleanDz = hasRealHorizMove ? rawDz * horizScale : 0;

    const maxStepVert = MAX_PHYSICAL_VERTICAL_SPEED * dt;
    const cleanDy = hasRealVertMove
      ? Math.max(-maxStepVert, Math.min(maxStepVert, rawDy))
      : 0;

    const actualVelX = cleanDx / dt;
    const actualVelZ = cleanDz / dt;
    const actualHorizSpeed = cleanHorizDist / dt;
    const actualVertSpeed = cleanDy / dt;

    const blockedRatio =
      safeDesired > 0.25
        ? Math.max(0, Math.min(1, 1 - actualHorizSpeed / safeDesired))
        : 0;
    const physicallyBlocked = safeDesired > 0.35 && actualHorizSpeed < 0.12;

    this.latest.stepDx = cleanDx;
    this.latest.stepDy = cleanDy;
    this.latest.stepDz = cleanDz;
    this.latest.stepDistanceMeters = cleanHorizDist;
    this.latest.actualVelX = actualVelX;
    this.latest.actualVelZ = actualVelZ;
    this.latest.actualHorizontalSpeed = actualHorizSpeed;
    this.latest.actualVerticalSpeed = actualVertSpeed;
    this.latest.blockedRatio = blockedRatio;
    this.latest.physicallyBlocked = physicallyBlocked;
    return this.latest;
  }

  public getLatest(): PhysicalMotionStepSnapshot {
    return this.latest;
  }
}

/**
 * Authoritative snapshot passed from `PlayerCharacterController` into the
 * locomotion state machine, 2D blend space, procedural pose library, and foot
 * placement controller. Explicitly separates Movement Intent from Actual
 * Physical Movement. Reused in-place (zero per-frame allocations).
 */
export interface CharacterMotionSnapshot {
  // --- Actual Physical Movement (Authoritative from Rapier) ---
  readonly grounded: boolean;
  /** Actual horizontal physical speed derived from consecutive Rapier positions (m/s). */
  readonly horizontalSpeed: number;
  /** Explicit alias for actual physical horizontal speed (m/s). */
  readonly actualHorizontalSpeed: number;
  readonly verticalSpeed: number;
  /** Actual horizontal distance traversed during the elapsed fixed step(s) (meters). */
  readonly stepDistanceMeters: number;
  readonly physicallyBlocked: boolean;
  readonly blockedRatio: number;

  // --- Movement Intent (Player Input / Desired Target) ---
  /** True when the player intends to move (input active); false when neutral. */
  readonly moving: boolean;
  readonly walkMode: boolean;
  readonly sprinting: boolean;
  readonly crouching: boolean;
  readonly crouchBlend: number;
  readonly strafeMode: boolean;
  readonly desiredSpeed: number;
  readonly inputIntensity: number;

  // --- Direction, Orientation & Turn/Pivot Classification ---
  /** Local movement direction in character frame: +X = right, +Z = forward. */
  readonly localMoveX: number;
  readonly localMoveZ: number;
  readonly facingYaw: number;
  readonly angularVelocityRad: number;
  readonly desiredTurnDeltaRad: number;
  readonly turnClassification: TurnClassificationId;
  readonly pivotRequested: boolean;
  readonly braking: boolean;

  // --- Evasion & World Position ---
  readonly evasionAction: EvasionActionId;
  readonly evasionProgress: number;
  readonly dodgeDirection: DodgeDirectionId;
  readonly jumpTriggered: boolean;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  readonly capsuleHalfHeight: number;
}

export interface CharacterAnimationParameters {
  readonly state: AdvancedLocomotionStateId;
  readonly previousState: AdvancedLocomotionStateId;
  readonly stateTimeSec: number;
  readonly stateProgress: number;
  readonly horizontalSpeed: number;
  readonly verticalSpeed: number;
  readonly normalizedSpeed: number;
  readonly localMoveX: number;
  readonly localMoveZ: number;
  readonly directionSector: MotionDirectionSector;
  readonly crouchBlend: number;
  readonly strafeBlend: number;
  readonly angularVelocityRad: number;
  readonly turnDirection: number;
  readonly bankAngleRad: number;
  readonly cyclePhase: number;
  readonly supportFoot: SupportFoot;
  readonly leftFootStance: number;
  readonly rightFootStance: number;
  readonly jumpOrigin: JumpOriginId;
  readonly dodgeDirection: DodgeDirectionId;
  readonly impactIntensity: number;
  readonly grounded: boolean;
}
