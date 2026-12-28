import {
  MAX_PHYSICAL_HORIZONTAL_SPEED,
  MAX_PHYSICAL_VERTICAL_SPEED,
  sanitizeDeltaSec,
  sanitizeFinite,
  type AdvancedLocomotionStateId,
  CharacterMotionSnapshot,
  DodgeDirectionId,
  JumpOriginId,
  SupportFoot,
} from "./CharacterMovementConfig.js";

export type LocomotionStateId =
  | "idle"
  | "walk"
  | "run"
  | "sprint"
  | "jump"
  | "fall"
  | "landing";

export interface LocomotionStateSpec {
  readonly id: LocomotionStateId;
  readonly priority: number;
  readonly blendDurationSec: number;
  readonly referenceSpeedMps: number;
  readonly entrySummary: string;
  readonly exitSummary: string;
}

export interface LocomotionInputSnapshot {
  readonly grounded: boolean;
  readonly moving: boolean;
  readonly sprinting: boolean;
  readonly horizontalSpeed: number;
  readonly verticalSpeed: number;
}

export interface LocomotionStateSnapshot {
  readonly current: LocomotionStateId;
  readonly previous: LocomotionStateId;
  readonly stateTimeSec: number;
  readonly transitionAlpha: number;
  readonly normalizedSpeed: number;
  readonly airborneTimeSec: number;
  readonly priority: number;
}

export interface LocomotionConfig {
  /** Debounce window ignoring brief non-jump Rapier contact gaps (e.g. stairs/seams). */
  readonly airborneDebounceSec: number;
  /** Immediate fall entry when ungrounded vertical speed is unmistakably falling (well below -1.0 m/s stick velocity). */
  readonly unmistakableFallSpeedMps: number;
  /** Positive vertical speed threshold for immediate jump recognition. */
  readonly jumpAscentThresholdMps: number;
  /** Downward vertical speed threshold for JUMP -> FALL at jump apex. */
  readonly jumpApexToFallSpeedMps: number;
  /** Minimum confirmed airborne time required before touchdown triggers LANDING. */
  readonly landingMinAirborneSec: number;
  /** Minimum impact vertical speed that also triggers LANDING after confirmed airborne state. */
  readonly landingMinImpactSpeedMps: number;
}

export const DEFAULT_LOCOMOTION_CONFIG: Readonly<LocomotionConfig> = {
  airborneDebounceSec: 0.085,
  unmistakableFallSpeedMps: -3.2,
  jumpAscentThresholdMps: 0.45,
  jumpApexToFallSpeedMps: -0.45,
  landingMinAirborneSec: 0.12,
  landingMinImpactSpeedMps: -2.8,
};

export const LOCOMOTION_STATE_SPECS: Readonly<Record<LocomotionStateId, LocomotionStateSpec>> = {
  idle: {
    id: "idle",
    priority: 10,
    blendDurationSec: 0.18,
    referenceSpeedMps: 0.0,
    entrySummary: "Grounded and horizontalSpeed < 0.18 m/s",
    exitSummary: "Horizontal speed > 0.35 m/s or confirmed airborne",
  },
  walk: {
    id: "walk",
    priority: 20,
    blendDurationSec: 0.16,
    referenceSpeedMps: 1.95,
    entrySummary: "Grounded with 0.35 <= horizontalSpeed <= 2.6 m/s",
    exitSummary: "Stops (< 0.18 m/s), accelerates (> 2.6 m/s), sprints, or confirmed airborne",
  },
  run: {
    id: "run",
    priority: 30,
    blendDurationSec: 0.15,
    referenceSpeedMps: 4.75,
    entrySummary: "Grounded with horizontalSpeed > 2.6 m/s (non-sprint)",
    exitSummary: "Slows (< 2.1 m/s), sprints (> 5.2 m/s), or confirmed airborne",
  },
  sprint: {
    id: "sprint",
    priority: 40,
    blendDurationSec: 0.14,
    referenceSpeedMps: 7.15,
    entrySummary: "Grounded, sprint active, horizontalSpeed > 5.2 m/s",
    exitSummary: "Sprint released, slows (< 4.5 m/s), or confirmed airborne",
  },
  landing: {
    id: "landing",
    priority: 50,
    blendDurationSec: 0.1,
    referenceSpeedMps: 0.0,
    entrySummary: "Touchdown after confirmed airborne state (>= 0.12s airborne or impact <= -2.8 m/s)",
    exitSummary: "Recovery window elapses (0.14s moving / 0.22s stationary) or jumps again",
  },
  fall: {
    id: "fall",
    priority: 60,
    blendDurationSec: 0.14,
    referenceSpeedMps: 0.0,
    entrySummary: "Jump apex descent (vy <= -0.45 m/s) or ungrounded past debounce / vy <= -3.2 m/s",
    exitSummary: "Grounded touchdown -> landing / locomotion",
  },
  jump: {
    id: "jump",
    priority: 70,
    blendDurationSec: 0.08,
    referenceSpeedMps: 0.0,
    entrySummary: "Ungrounded ascending (verticalSpeed > 0.45 m/s)",
    exitSummary: "Apex reached (verticalSpeed <= -0.45 m/s -> fall) or grounded touchdown",
  },
};

interface MutableLocomotionSnapshot {
  current: LocomotionStateId;
  previous: LocomotionStateId;
  stateTimeSec: number;
  transitionAlpha: number;
  normalizedSpeed: number;
  airborneTimeSec: number;
  priority: number;
}

/**
 * Deterministic, debounce- and hysteresis-protected core 7-state locomotion
 * machine (Module 02D.5.1 contract preserved verbatim for Scenarios A–G and
 * glTF AnimationGroup state mapping).
 */
export class CharacterLocomotionStateMachine {
  private readonly config: LocomotionConfig;
  private readonly snapshot: MutableLocomotionSnapshot = {
    current: "idle",
    previous: "idle",
    stateTimeSec: 0,
    transitionAlpha: 1,
    normalizedSpeed: 0,
    airborneTimeSec: 0,
    priority: LOCOMOTION_STATE_SPECS.idle.priority,
  };

  private current: LocomotionStateId = "idle";
  private previous: LocomotionStateId = "idle";
  private stateTimeSec = 0;
  private transitionTimeSec = 1;
  private transitionDurationSec = 0.16;
  private ungroundedTimeSec = 0;
  private confirmedAirborne = false;
  private peakFallSpeed = 0;
  private normalizedSpeed = 0;

  constructor(configOverrides?: Partial<LocomotionConfig>) {
    this.config = {
      ...DEFAULT_LOCOMOTION_CONFIG,
      ...configOverrides,
    };
  }

  public getConfig(): Readonly<LocomotionConfig> {
    return this.config;
  }

  public update(deltaSec: number, input: LocomotionInputSnapshot): LocomotionStateSnapshot {
    const dt = sanitizeDeltaSec(deltaSec, 0.1);
    this.stateTimeSec = sanitizeFinite(this.stateTimeSec, 0, 0) + dt;
    this.transitionTimeSec = sanitizeFinite(this.transitionTimeSec, 1, 0) + dt;

    const speed = sanitizeFinite(input.horizontalSpeed, 0, 0, MAX_PHYSICAL_HORIZONTAL_SPEED);
    const vy = sanitizeFinite(input.verticalSpeed, 0, -MAX_PHYSICAL_VERTICAL_SPEED, MAX_PHYSICAL_VERTICAL_SPEED);
    this.normalizedSpeed = Math.min(1.5, speed / 7.2);

    let next: LocomotionStateId = this.current;

    if (!input.grounded) {
      this.ungroundedTimeSec += dt;
      if (vy < this.peakFallSpeed) {
        this.peakFallSpeed = vy;
      }

      if (vy > this.config.jumpAscentThresholdMps) {
        this.confirmedAirborne = true;
        next = "jump";
      } else if (this.current === "jump") {
        if (vy <= this.config.jumpApexToFallSpeedMps) {
          next = "fall";
        }
      } else if (this.current === "fall") {
        next = "fall";
      } else if (
        this.ungroundedTimeSec >= this.config.airborneDebounceSec ||
        vy <= this.config.unmistakableFallSpeedMps
      ) {
        this.confirmedAirborne = true;
        next = "fall";
      } else {
        next = this.resolveGroundedState(speed, input.sprinting, this.current);
      }
    } else {
      const significantAir =
        this.confirmedAirborne &&
        (this.ungroundedTimeSec >= this.config.landingMinAirborneSec ||
          this.peakFallSpeed <= this.config.landingMinImpactSpeedMps);

      if (significantAir) {
        next = "landing";
      } else if (this.current === "landing") {
        const recoveryWindow = speed > 0.45 ? 0.14 : 0.22;
        if (this.stateTimeSec >= recoveryWindow) {
          next = this.resolveGroundedState(speed, input.sprinting, "idle");
        }
      } else {
        next = this.resolveGroundedState(speed, input.sprinting, this.current);
      }

      this.ungroundedTimeSec = 0;
      this.confirmedAirborne = false;
      this.peakFallSpeed = 0;
    }

    if (next !== this.current) {
      this.previous = this.current;
      this.current = next;
      this.stateTimeSec = 0;
      this.transitionTimeSec = 0;
      this.transitionDurationSec = LOCOMOTION_STATE_SPECS[next].blendDurationSec;
    }

    return this.syncAndGetSnapshot();
  }

  public getSnapshot(): LocomotionStateSnapshot {
    return this.syncAndGetSnapshot();
  }

  public reset(): void {
    this.current = "idle";
    this.previous = "idle";
    this.stateTimeSec = 0;
    this.transitionTimeSec = 1;
    this.transitionDurationSec = LOCOMOTION_STATE_SPECS.idle.blendDurationSec;
    this.ungroundedTimeSec = 0;
    this.confirmedAirborne = false;
    this.peakFallSpeed = 0;
    this.normalizedSpeed = 0;
    this.syncAndGetSnapshot();
  }

  private syncAndGetSnapshot(): LocomotionStateSnapshot {
    const alpha =
      this.transitionDurationSec > 1e-4
        ? Math.min(1, this.transitionTimeSec / this.transitionDurationSec)
        : 1;
    this.snapshot.current = this.current;
    this.snapshot.previous = this.previous;
    this.snapshot.stateTimeSec = this.stateTimeSec;
    this.snapshot.transitionAlpha = alpha;
    this.snapshot.normalizedSpeed = this.normalizedSpeed;
    this.snapshot.airborneTimeSec = this.confirmedAirborne ? this.ungroundedTimeSec : 0;
    this.snapshot.priority = LOCOMOTION_STATE_SPECS[this.current].priority;
    return this.snapshot;
  }

  private resolveGroundedState(
    speed: number,
    sprinting: boolean,
    current: LocomotionStateId
  ): LocomotionStateId {
    if (sprinting && (speed > 5.2 || (current === "sprint" && speed > 4.5))) {
      return "sprint";
    }
    if (speed > 2.6 || (current === "run" && speed > 2.1) || (current === "sprint" && speed > 2.1)) {
      return "run";
    }
    if (speed > 0.35 || (current === "walk" && speed > 0.18)) {
      return "walk";
    }
    return "idle";
  }
}

// ===========================================================================
// MODULE 02D.6 — ADVANCED SOULSLIKE LOCOMOTION & TRANSITION STATE MACHINE
// ===========================================================================

export interface AdvancedLocomotionSnapshot {
  readonly coreState: LocomotionStateId;
  readonly state: AdvancedLocomotionStateId;
  readonly previousState: AdvancedLocomotionStateId;
  readonly stateTimeSec: number;
  readonly stateProgress: number;
  readonly jumpOrigin: JumpOriginId;
  readonly dodgeDirection: DodgeDirectionId;
  readonly stopSupportFoot: SupportFoot;
  readonly turnDirection: number;
  readonly impactIntensity: number;
  readonly airborneTimeSec: number;
}

interface MutableAdvancedSnapshot {
  coreState: LocomotionStateId;
  state: AdvancedLocomotionStateId;
  previousState: AdvancedLocomotionStateId;
  stateTimeSec: number;
  stateProgress: number;
  jumpOrigin: JumpOriginId;
  dodgeDirection: DodgeDirectionId;
  stopSupportFoot: SupportFoot;
  turnDirection: number;
  impactIntensity: number;
  airborneTimeSec: number;
}

const STOP_DURATION_SEC: Readonly<Record<"walk_stop" | "run_stop" | "sprint_stop" | "crouch_stop", number>> = {
  walk_stop: 0.24,
  run_stop: 0.32,
  sprint_stop: 0.44,
  crouch_stop: 0.26,
};

const PIVOT_DURATION_SEC: Readonly<Record<"walk_pivot" | "run_pivot" | "sprint_pivot", number>> = {
  walk_pivot: 0.24,
  run_pivot: 0.28,
  sprint_pivot: 0.34,
};

/**
 * Full Soulslike locomotion & transition state machine (Module 02D.6):
 * Wraps the debounce-protected core machine and adds non-cyclic transitions
 * (Walk/Run/Sprint/Crouch Stops with support-foot awareness, 180° Pivots,
 * Turn-in-Place, Crouch locomotion tiers, Jump origins, High Fall, Idle vs
 * Moving Landing, Backstep, Dodge Roll, and Strafe Dodge).
 * Zero per-frame heap allocations.
 */
export class AdvancedLocomotionStateMachine {
  private readonly core: CharacterLocomotionStateMachine;
  private readonly snap: MutableAdvancedSnapshot = {
    coreState: "idle",
    state: "idle",
    previousState: "idle",
    stateTimeSec: 0,
    stateProgress: 0,
    jumpOrigin: "idle",
    dodgeDirection: "forward",
    stopSupportFoot: "left",
    turnDirection: 0,
    impactIntensity: 0,
    airborneTimeSec: 0,
  };

  private state: AdvancedLocomotionStateId = "idle";
  private previousState: AdvancedLocomotionStateId = "idle";
  private stateTimeSec = 0;
  private activeActionDuration = 0.25;
  private jumpOrigin: JumpOriginId = "idle";
  private dodgeDirection: DodgeDirectionId = "forward";
  private stopSupportFoot: SupportFoot = "left";
  private turnDirection = 0;
  private peakImpactSpeed = 0;
  private impactIntensity = 0;
  private lastGroundedLocomotion: AdvancedLocomotionStateId = "idle";

  constructor(configOverrides?: Partial<LocomotionConfig>) {
    this.core = new CharacterLocomotionStateMachine(configOverrides);
  }

  public update(
    deltaSec: number,
    motion: CharacterMotionSnapshot,
    currentSupportFoot: SupportFoot
  ): AdvancedLocomotionSnapshot {
    const dt = sanitizeDeltaSec(deltaSec, 0.1);
    this.stateTimeSec = sanitizeFinite(this.stateTimeSec, 0, 0) + dt;

    const actualSpeed = Number.isFinite(motion.actualHorizontalSpeed)
      ? sanitizeFinite(motion.actualHorizontalSpeed, 0, 0, MAX_PHYSICAL_HORIZONTAL_SPEED)
      : sanitizeFinite(motion.horizontalSpeed, 0, 0, MAX_PHYSICAL_HORIZONTAL_SPEED);
    const safeVy = sanitizeFinite(
      motion.verticalSpeed,
      0,
      -MAX_PHYSICAL_VERTICAL_SPEED,
      MAX_PHYSICAL_VERTICAL_SPEED
    );
    const coreSnap = this.core.update(dt, {
      grounded: motion.grounded,
      moving: motion.moving && !motion.physicallyBlocked,
      sprinting: motion.sprinting && !motion.physicallyBlocked,
      horizontalSpeed: actualSpeed,
      verticalSpeed: safeVy,
    });

    if (!motion.grounded && safeVy < this.peakImpactSpeed) {
      this.peakImpactSpeed = safeVy;
    }

    let next: AdvancedLocomotionStateId = this.state;

    // 1. Evasive actions (Backstep / Dodge Roll / Strafe Dodge) driven by Rapier controller
    if (motion.evasionAction !== "none") {
      this.dodgeDirection = motion.dodgeDirection;
      if (motion.evasionAction === "backstep") {
        next = "backstep";
      } else if (motion.evasionAction === "strafe_dodge") {
        next = "strafe_dodge";
      } else {
        next = "dodge_roll";
      }
      this.activeActionDuration = 1.0;
    } else if (coreSnap.current === "jump") {
      // 2. Airborne ascent (capture jump origin on entry)
      if (this.state !== "jump") {
        this.jumpOrigin = this.resolveJumpOrigin(motion, this.lastGroundedLocomotion);
      }
      next = "jump";
      this.activeActionDuration = 0.45;
    } else if (coreSnap.current === "fall") {
      // 3. Airborne descent & prolonged high fall (reference 30:11)
      const isHighFall = coreSnap.airborneTimeSec >= 0.72 || safeVy <= -11.5;
      next = isHighFall ? "high_fall" : "fall";
      this.activeActionDuration = 0.6;
    } else if (coreSnap.current === "landing") {
      // 4. Touchdown landing: distinguish stationary heavy landing vs moving momentum-preserving landing
      if (this.state !== "landing_idle" && this.state !== "landing_moving") {
        this.impactIntensity = Math.max(
          0.25,
          Math.min(1.0, (Math.abs(this.peakImpactSpeed) - 2.0) / 11.0)
        );
        this.peakImpactSpeed = 0;
        const movingLanding = motion.moving && actualSpeed > 0.65;
        next = movingLanding ? "landing_moving" : "landing_idle";
        this.activeActionDuration = movingLanding ? 0.16 : 0.24 + this.impactIntensity * 0.12;
      } else {
        next = this.state;
      }
    } else {
      // 5. Grounded locomotion, stops, pivots, turn-in-place & crouch states
      this.peakImpactSpeed = 0;
      next = this.resolveGroundedAdvancedState(motion, currentSupportFoot);
    }

    if (next !== this.state) {
      this.previousState = this.state;
      this.state = next;
      this.stateTimeSec = 0;
      if (
        next === "idle" ||
        next === "walk" ||
        next === "run" ||
        next === "sprint" ||
        next === "crouch_idle" ||
        next === "crouch_walk" ||
        next === "crouch_run" ||
        next === "crouch_sprint"
      ) {
        this.lastGroundedLocomotion = next;
      }
    }

    const progress =
      motion.evasionAction !== "none"
        ? sanitizeFinite(motion.evasionProgress, 0, 0, 1)
        : this.activeActionDuration > 1e-4
          ? sanitizeFinite(this.stateTimeSec / this.activeActionDuration, 0, 0, 1)
          : 0;

    this.snap.coreState = coreSnap.current;
    this.snap.state = this.state;
    this.snap.previousState = this.previousState;
    this.snap.stateTimeSec = this.stateTimeSec;
    this.snap.stateProgress = progress;
    this.snap.jumpOrigin = this.jumpOrigin;
    this.snap.dodgeDirection = this.dodgeDirection;
    this.snap.stopSupportFoot = this.stopSupportFoot;
    this.snap.turnDirection = this.turnDirection;
    this.snap.impactIntensity = this.impactIntensity;
    this.snap.airborneTimeSec = coreSnap.airborneTimeSec;
    return this.snap;
  }

  public getSnapshot(): AdvancedLocomotionSnapshot {
    return this.snap;
  }

  public reset(): void {
    this.core.reset();
    this.state = "idle";
    this.previousState = "idle";
    this.stateTimeSec = 0;
    this.activeActionDuration = 0.25;
    this.jumpOrigin = "idle";
    this.dodgeDirection = "forward";
    this.stopSupportFoot = "left";
    this.turnDirection = 0;
    this.peakImpactSpeed = 0;
    this.impactIntensity = 0;
    this.lastGroundedLocomotion = "idle";
    this.snap.coreState = "idle";
    this.snap.state = "idle";
    this.snap.previousState = "idle";
    this.snap.stateTimeSec = 0;
    this.snap.stateProgress = 0;
    this.snap.airborneTimeSec = 0;
  }

  private resolveJumpOrigin(
    motion: CharacterMotionSnapshot,
    prior: AdvancedLocomotionStateId
  ): JumpOriginId {
    const hSpd = sanitizeFinite(motion.actualHorizontalSpeed, sanitizeFinite(motion.horizontalSpeed, 0, 0, MAX_PHYSICAL_HORIZONTAL_SPEED), 0, MAX_PHYSICAL_HORIZONTAL_SPEED);
    if (motion.strafeMode && hSpd > 0.4) return "strafe";
    if (prior === "sprint" || hSpd > 5.2) return "sprint";
    if (prior === "run" || hSpd > 2.5) return "run";
    if (prior === "walk" || hSpd > 0.35) return "walk";
    return "idle";
  }

  private resolveGroundedAdvancedState(
    motion: CharacterMotionSnapshot,
    currentSupportFoot: SupportFoot
  ): AdvancedLocomotionStateId {
    const speed = Number.isFinite(motion.actualHorizontalSpeed)
      ? sanitizeFinite(motion.actualHorizontalSpeed, 0, 0, MAX_PHYSICAL_HORIZONTAL_SPEED)
      : sanitizeFinite(motion.horizontalSpeed, 0, 0, MAX_PHYSICAL_HORIZONTAL_SPEED);

    // Physically blocked against wall/obstacle: settle cleanly to idle posture
    if (motion.physicallyBlocked && speed < 0.14) {
      return motion.crouching ? "crouch_idle" : "idle";
    }

    // A. Pivot trigger on sharp 180° direction reversal while moving
    if (motion.pivotRequested && !motion.crouching && !motion.strafeMode) {
      this.stopSupportFoot = currentSupportFoot;
      this.turnDirection = sanitizeFinite(motion.desiredTurnDeltaRad, 0) >= 0 ? 1 : -1;
      if (speed > 5.0 || this.lastGroundedLocomotion === "sprint") {
        this.activeActionDuration = PIVOT_DURATION_SEC.sprint_pivot;
        return "sprint_pivot";
      }
      if (speed > 2.4 || this.lastGroundedLocomotion === "run") {
        this.activeActionDuration = PIVOT_DURATION_SEC.run_pivot;
        return "run_pivot";
      }
      this.activeActionDuration = PIVOT_DURATION_SEC.walk_pivot;
      return "walk_pivot";
    }

    // Hold active pivot until its short duration completes
    if (
      this.state === "walk_pivot" ||
      this.state === "run_pivot" ||
      this.state === "sprint_pivot"
    ) {
      if (this.stateTimeSec < this.activeActionDuration && motion.moving) {
        return this.state;
      }
    }

    // B. Non-cyclic Stop transitions (preserving active support foot: left vs right!)
    if (!motion.moving) {
      if (
        this.state === "walk_stop" ||
        this.state === "run_stop" ||
        this.state === "sprint_stop" ||
        this.state === "crouch_stop"
      ) {
        if (this.stateTimeSec < this.activeActionDuration) {
          return this.state;
        }
        return motion.crouching ? "crouch_idle" : "idle";
      }

      if (motion.braking || speed > 0.55) {
        this.stopSupportFoot = currentSupportFoot;
        if (motion.crouching) {
          this.activeActionDuration = STOP_DURATION_SEC.crouch_stop;
          return "crouch_stop";
        }
        if (speed > 4.9 || this.lastGroundedLocomotion === "sprint") {
          this.activeActionDuration = STOP_DURATION_SEC.sprint_stop;
          return "sprint_stop";
        }
        if (speed > 2.3 || this.lastGroundedLocomotion === "run") {
          this.activeActionDuration = STOP_DURATION_SEC.run_stop;
          return "run_stop";
        }
        if (speed > 0.55 || this.lastGroundedLocomotion === "walk") {
          this.activeActionDuration = STOP_DURATION_SEC.walk_stop;
          return "walk_stop";
        }
      }

      // C. Turn in place / Idle turnaround when rotating significantly with zero translation
      const safeAngVel = sanitizeFinite(motion.angularVelocityRad, 0, -30, 30);
      if (!motion.crouching && Math.abs(safeAngVel) > 1.35) {
        this.turnDirection = safeAngVel >= 0 ? 1 : -1;
        this.activeActionDuration = 0.35;
        return "turn_in_place";
      }

      return motion.crouching ? "crouch_idle" : "idle";
    }

    // D. Active Crouched Locomotion (3 distinct tiers: crouch_walk, crouch_run, crouch_sprint)
    if (motion.crouching) {
      if (motion.sprinting && (speed > 2.85 || (this.state === "crouch_sprint" && speed > 2.55))) {
        return "crouch_sprint";
      }
      if (speed > 1.55 || (this.state === "crouch_run" && speed > 1.3)) {
        return "crouch_run";
      }
      if (speed > 0.22 || (this.state === "crouch_walk" && speed > 0.12)) {
        return "crouch_walk";
      }
      return "crouch_idle";
    }

    // E. Active Standing Locomotion (3 distinct tiers with hysteresis: walk, run, sprint)
    if (motion.sprinting && (speed > 5.2 || (this.state === "sprint" && speed > 4.5))) {
      return "sprint";
    }
    if (speed > 2.45 || (this.state === "run" && speed > 2.05) || (this.state === "sprint" && speed > 2.05)) {
      return "run";
    }
    if (speed > 0.28 || (this.state === "walk" && speed > 0.16)) {
      return "walk";
    }
    return "idle";
  }
}
