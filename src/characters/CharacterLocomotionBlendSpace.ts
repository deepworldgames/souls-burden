import {
  DEFAULT_CHARACTER_MOVEMENT_CONFIG,
  MAX_BLEND_STEP_DISTANCE,
  MAX_PHYSICAL_HORIZONTAL_SPEED,
  PHYSICAL_POSITION_NOISE_EPSILON,
  sanitizeDeltaSec,
  sanitizeFinite,
  type CharacterMovementConfig,
  type MotionDirectionSector,
  type SupportFoot,
} from "./CharacterMovementConfig.js";

export interface BlendSpaceSample {
  /** Normalized weights summing to 1 across speed tiers. */
  readonly idleWeight: number;
  readonly walkWeight: number;
  readonly runWeight: number;
  readonly sprintWeight: number;

  /** Local directional coordinates smoothed for animation blending (+X right, +Z forward). */
  readonly localX: number;
  readonly localZ: number;
  readonly strafeBlend: number;
  readonly backwardBlend: number;
  readonly directionSector: MotionDirectionSector;

  /** Strictly physical-distance-synchronized gait cycle phase in [0, 1). */
  readonly cyclePhase: number;
  /** Which foot currently bears primary stance support. */
  readonly supportFoot: SupportFoot;
  /** Stance weight [0..1] for each foot (1 = planted support, 0 = mid-swing). */
  readonly leftFootStance: number;
  readonly rightFootStance: number;
  readonly effectiveStrideLength: number;
}

interface MutableBlendSpaceSample {
  idleWeight: number;
  walkWeight: number;
  runWeight: number;
  sprintWeight: number;
  localX: number;
  localZ: number;
  strafeBlend: number;
  backwardBlend: number;
  directionSector: MotionDirectionSector;
  cyclePhase: number;
  supportFoot: SupportFoot;
  leftFootStance: number;
  rightFootStance: number;
  effectiveStrideLength: number;
}

function smoothstep01(t: number): number {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

/**
 * 2D Directional Locomotion Blend Space:
 * - Maps local movement vector `(localMoveX, localMoveZ)` and REAL physical
 *   horizontal speed into smooth S-curve speed-tier weights (`idle`, `walk`, `run`, `sprint`).
 * - Advances gait `cyclePhase` STRICTLY from real physical displacement
 *   (`stepDistanceMeters / effectiveStrideLength`). NEVER substitutes `speed * dt`
 *   when physical displacement is zero (eliminates running-in-place against walls).
 * - Uses smooth Hermite foot-stance envelopes for organic weight transfer.
 * - Zero per-frame heap allocations.
 */
export class CharacterLocomotionBlendSpace {
  private readonly cfg: CharacterMovementConfig;
  private readonly sample: MutableBlendSpaceSample = {
    idleWeight: 1,
    walkWeight: 0,
    runWeight: 0,
    sprintWeight: 0,
    localX: 0,
    localZ: 1,
    strafeBlend: 0,
    backwardBlend: 0,
    directionSector: "neutral",
    cyclePhase: 0,
    supportFoot: "left",
    leftFootStance: 1,
    rightFootStance: 1,
    effectiveStrideLength: DEFAULT_CHARACTER_MOVEMENT_CONFIG.walkStrideLength,
  };

  private smoothedX = 0;
  private smoothedZ = 1;
  private smoothedStrafe = 0;
  private smoothedSpeed = 0;
  private cyclePhase = 0;

  constructor(config: CharacterMovementConfig = DEFAULT_CHARACTER_MOVEMENT_CONFIG) {
    this.cfg = config;
  }

  public update(
    deltaSec: number,
    actualHorizontalSpeed: number,
    stepDistanceMeters: number,
    localMoveX: number,
    localMoveZ: number,
    crouchBlend: number,
    strafeMode: boolean,
    grounded: boolean
  ): BlendSpaceSample {
    const dt = sanitizeDeltaSec(deltaSec, 0.1);
    const speed = sanitizeFinite(actualHorizontalSpeed, 0, 0, MAX_PHYSICAL_HORIZONTAL_SPEED);
    const rawDist = sanitizeFinite(stepDistanceMeters, 0, 0, MAX_BLEND_STEP_DISTANCE);
    const realDist = rawDist > PHYSICAL_POSITION_NOISE_EPSILON ? rawDist : 0;
    const cBlend = sanitizeFinite(crouchBlend, 0, 0, 1);

    // Smooth directional response with crisp deceleration when physically stopped/blocked
    const dirRate = 1 - Math.exp(-dt * 11.5);
    const speedRate =
      speed < 0.08
        ? 1 - Math.exp(-dt * 18.0)
        : speed < this.smoothedSpeed
          ? 1 - Math.exp(-dt * 13.5)
          : 1 - Math.exp(-dt * 11.0);

    this.smoothedSpeed += (speed - this.smoothedSpeed) * speedRate;
    if (speed < 0.05 && this.smoothedSpeed < 0.04) {
      this.smoothedSpeed = 0;
    }

    const safeLX = Number.isFinite(localMoveX) ? localMoveX : 0;
    const safeLZ = Number.isFinite(localMoveZ) ? localMoveZ : 1;
    const dirMag = Math.hypot(safeLX, safeLZ);
    const targetX = dirMag > 0.05 ? safeLX / dirMag : 0;
    const targetZ = dirMag > 0.05 ? safeLZ / dirMag : 1;

    this.smoothedX += (targetX - this.smoothedX) * dirRate;
    this.smoothedZ += (targetZ - this.smoothedZ) * dirRate;

    const rawStrafe = strafeMode ? 1 : Math.min(1, Math.abs(this.smoothedX) * 0.85);
    this.smoothedStrafe += (rawStrafe - this.smoothedStrafe) * dirRate;

    const walkRef = this.lerp(this.cfg.walkSpeed, this.cfg.crouchWalkSpeed, cBlend);
    const runRef = this.lerp(this.cfg.runSpeed, this.cfg.crouchRunSpeed, cBlend);
    const sprintRef = this.lerp(this.cfg.sprintSpeed, this.cfg.crouchSprintSpeed, cBlend);

    let idleW = 0;
    let walkW = 0;
    let runW = 0;
    let sprintW = 0;

    // Smooth S-curve easing across speed-tier boundaries prevents abrupt acceleration kinks
    if (this.smoothedSpeed <= 0.12) {
      idleW = 1;
    } else if (this.smoothedSpeed <= walkRef) {
      const t = smoothstep01((this.smoothedSpeed - 0.12) / Math.max(0.05, walkRef - 0.12));
      idleW = 1 - t;
      walkW = t;
    } else if (this.smoothedSpeed <= runRef) {
      const t = smoothstep01((this.smoothedSpeed - walkRef) / Math.max(0.05, runRef - walkRef));
      walkW = 1 - t;
      runW = t;
    } else {
      const t = smoothstep01(
        Math.min(1, (this.smoothedSpeed - runRef) / Math.max(0.05, sprintRef - runRef))
      );
      runW = 1 - t;
      sprintW = t;
    }

    const standStride =
      idleW * this.cfg.walkStrideLength +
      walkW * this.lerp(this.cfg.walkStrideLength, this.cfg.strafeWalkStrideLength, this.smoothedStrafe) +
      runW * this.lerp(this.cfg.runStrideLength, this.cfg.strafeRunStrideLength, this.smoothedStrafe) +
      sprintW * this.lerp(this.cfg.sprintStrideLength, this.cfg.strafeSprintStrideLength, this.smoothedStrafe);

    const crouchStride =
      idleW * this.cfg.crouchWalkStrideLength +
      walkW * this.cfg.crouchWalkStrideLength +
      runW * this.cfg.crouchRunStrideLength +
      sprintW * this.cfg.crouchSprintStrideLength;

    const effectiveStride = Math.max(0.75, this.lerp(standStride, crouchStride, cBlend));

    // STRICT real physical distance phase advancement (ZERO artificial `speed * dt` fallback!)
    this.cyclePhase = sanitizeFinite(this.cyclePhase, 0, 0, 1);
    if (grounded) {
      if (realDist > 0) {
        const phaseStep = realDist / effectiveStride;
        this.cyclePhase = (((this.cyclePhase + phaseStep) % 1.0) + 1.0) % 1.0;
      }
    } else if (dt > 0) {
      // Gentle airborne phase drift when genuinely off the ground
      this.cyclePhase = (((this.cyclePhase + dt * 0.45) % 1.0) + 1.0) % 1.0;
    }

    let leftStance = 1;
    let rightStance = 1;
    if (grounded && this.smoothedSpeed > 0.15 && (realDist > 0 || speed > 0.15)) {
      leftStance = this.computeFootStanceEnvelope(this.cyclePhase);
      rightStance = this.computeFootStanceEnvelope((this.cyclePhase + 0.5) % 1.0);
    } else if (!grounded) {
      leftStance = 0;
      rightStance = 0;
    }

    const supportFoot: SupportFoot = leftStance >= rightStance ? "left" : "right";
    const backwardBlend = Math.max(0, Math.min(1, -this.smoothedZ));

    this.sample.idleWeight = idleW;
    this.sample.walkWeight = walkW;
    this.sample.runWeight = runW;
    this.sample.sprintWeight = sprintW;
    this.sample.localX = this.smoothedX;
    this.sample.localZ = this.smoothedZ;
    this.sample.strafeBlend = this.smoothedStrafe;
    this.sample.backwardBlend = backwardBlend;
    this.sample.directionSector = this.classifySector(
      this.smoothedSpeed,
      this.smoothedX,
      this.smoothedZ
    );
    this.sample.cyclePhase = this.cyclePhase;
    this.sample.supportFoot = supportFoot;
    this.sample.leftFootStance = leftStance;
    this.sample.rightFootStance = rightStance;
    this.sample.effectiveStrideLength = effectiveStride;
    return this.sample;
  }

  public getSample(): BlendSpaceSample {
    return this.sample;
  }

  public reset(): void {
    this.smoothedX = 0;
    this.smoothedZ = 1;
    this.smoothedStrafe = 0;
    this.smoothedSpeed = 0;
    this.cyclePhase = 0;
    this.sample.idleWeight = 1;
    this.sample.walkWeight = 0;
    this.sample.runWeight = 0;
    this.sample.sprintWeight = 0;
    this.sample.localX = 0;
    this.sample.localZ = 1;
    this.sample.strafeBlend = 0;
    this.sample.backwardBlend = 0;
    this.sample.directionSector = "neutral";
    this.sample.cyclePhase = 0;
    this.sample.supportFoot = "left";
    this.sample.leftFootStance = 1;
    this.sample.rightFootStance = 1;
  }

  private computeFootStanceEnvelope(p: number): number {
    if (p < 0.09) return smoothstep01(p / 0.09);
    if (p < 0.43) return 1.0;
    if (p < 0.56) return 1.0 - smoothstep01((p - 0.43) / 0.13);
    return 0.0;
  }

  private classifySector(speed: number, lx: number, lz: number): MotionDirectionSector {
    if (speed <= 0.12) return "neutral";
    const angleDeg = (Math.atan2(lx, lz) * 180) / Math.PI;
    if (angleDeg >= -22.5 && angleDeg < 22.5) return "forward";
    if (angleDeg >= 22.5 && angleDeg < 67.5) return "forward_right";
    if (angleDeg >= 67.5 && angleDeg < 112.5) return "strafe_right";
    if (angleDeg >= 112.5 && angleDeg < 157.5) return "backward_right";
    if (angleDeg <= -22.5 && angleDeg > -67.5) return "forward_left";
    if (angleDeg <= -67.5 && angleDeg > -112.5) return "strafe_left";
    if (angleDeg <= -112.5 && angleDeg > -157.5) return "backward_left";
    return "backward";
  }

  private lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
  }
}
