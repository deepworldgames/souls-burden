import { CharacterFootPlacementController } from "../src/characters/CharacterFootPlacementController.js";
import { CharacterLocomotionBlendSpace } from "../src/characters/CharacterLocomotionBlendSpace.js";
import {
  AdvancedLocomotionStateMachine,
  CharacterLocomotionStateMachine,
  type LocomotionInputSnapshot,
  type LocomotionStateId,
} from "../src/characters/CharacterLocomotionState.js";
import {
  CharacterPhysicalMotionTracker,
  DEFAULT_CHARACTER_MOVEMENT_CONFIG,
  classifyYawTurnToRef,
  createTurnClassificationResult,
  resolveTargetMovementSpeed,
  type AdvancedLocomotionStateId,
  type CharacterAnimationParameters,
  type CharacterMotionSnapshot,
  type DodgeDirectionId,
  type TurnClassificationId,
} from "../src/characters/CharacterMovementConfig.js";
import {
  CharacterProceduralAnimationLibrary,
  PROCEDURAL_BONE_NAMES,
  createProceduralPoseBuffer,
} from "../src/characters/CharacterProceduralAnimationLibrary.js";
import { DEFAULT_KEYBOARD_BINDINGS, type InputAction } from "../src/input/InputBindings.js";

export interface ScenarioResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly trace: readonly string[];
  readonly failureReason: string | null;
}

const FIXED_DT = 1 / 60;

function runSteps(
  machine: CharacterLocomotionStateMachine,
  steps: ReadonlyArray<{ readonly count: number; readonly input: LocomotionInputSnapshot }>
): LocomotionStateId[] {
  const trace: LocomotionStateId[] = [];
  for (const block of steps) {
    for (let i = 0; i < block.count; i++) {
      const snap = machine.update(FIXED_DT, block.input);
      trace.push(snap.current);
    }
  }
  return trace;
}

function summarizeTrace(trace: readonly string[]): string[] {
  const compact: string[] = [];
  for (const state of trace) {
    if (compact.length === 0 || compact[compact.length - 1] !== state) {
      compact.push(state);
    }
  }
  return compact;
}

function makeMotion(overrides: Partial<CharacterMotionSnapshot> = {}): CharacterMotionSnapshot {
  const hSpeed = overrides.actualHorizontalSpeed ?? overrides.horizontalSpeed ?? 0;
  return {
    grounded: true,
    horizontalSpeed: hSpeed,
    actualHorizontalSpeed: hSpeed,
    verticalSpeed: -1.0,
    stepDistanceMeters: hSpeed * FIXED_DT,
    physicallyBlocked: false,
    blockedRatio: 0,
    moving: false,
    walkMode: false,
    sprinting: false,
    crouching: false,
    crouchBlend: 0,
    strafeMode: false,
    desiredSpeed: hSpeed,
    inputIntensity: hSpeed > 0 ? 1 : 0,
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
    ...overrides,
  };
}

export function runLocomotionRegressionSuite(): ScenarioResult[] {
  const results: ScenarioResult[] = [];

  // Scenario A: Grounded run -> 1 false-grounded frame (vy=-1.0) -> grounded run.
  {
    const m = new CharacterLocomotionStateMachine();
    const trace = runSteps(m, [
      { count: 5, input: { grounded: true, moving: true, sprinting: false, horizontalSpeed: 4.8, verticalSpeed: -1.0 } },
      { count: 1, input: { grounded: false, moving: true, sprinting: false, horizontalSpeed: 4.8, verticalSpeed: -1.0 } },
      { count: 5, input: { grounded: true, moving: true, sprinting: false, horizontalSpeed: 4.8, verticalSpeed: -1.0 } },
    ]);
    const passed = trace.every((s) => s === "run");
    results.push({
      id: "A",
      name: "Single false-grounded frame during RUN (vy=-1.0) causes no FALL/LANDING flicker",
      passed,
      trace: summarizeTrace(trace),
      failureReason: passed ? null : `Expected all 'run', got trace: ${summarizeTrace(trace).join(" -> ")}`,
    });
  }

  // Scenario B: Grounded walk -> brief 3-frame contact interruption (< debounce) -> grounded walk.
  {
    const m = new CharacterLocomotionStateMachine();
    const trace = runSteps(m, [
      { count: 4, input: { grounded: true, moving: true, sprinting: false, horizontalSpeed: 1.8, verticalSpeed: -1.0 } },
      { count: 3, input: { grounded: false, moving: true, sprinting: false, horizontalSpeed: 1.8, verticalSpeed: -1.0 } },
      { count: 4, input: { grounded: true, moving: true, sprinting: false, horizontalSpeed: 1.8, verticalSpeed: -1.0 } },
    ]);
    const passed = trace.every((s) => s === "walk");
    results.push({
      id: "B",
      name: "Brief 3-frame contact interruption during WALK (< debounce) causes no false FALL",
      passed,
      trace: summarizeTrace(trace),
      failureReason: passed ? null : `Expected all 'walk', got trace: ${summarizeTrace(trace).join(" -> ")}`,
    });
  }

  // Scenario C: Genuine jump with positive vertical speed (+7.0 m/s).
  {
    const m = new CharacterLocomotionStateMachine();
    m.update(FIXED_DT, { grounded: true, moving: false, sprinting: false, horizontalSpeed: 0, verticalSpeed: -1.0 });
    const jumpSnap = m.update(FIXED_DT, {
      grounded: false,
      moving: false,
      sprinting: false,
      horizontalSpeed: 0,
      verticalSpeed: 7.0,
    });
    const jumpCurrent = jumpSnap.current;
    const jumpPrevious = jumpSnap.previous;
    const passed = jumpCurrent === "jump" && jumpPrevious === "idle";
    results.push({
      id: "C",
      name: "Genuine jump (vy=+7.0 m/s) triggers immediate JUMP on frame 1",
      passed,
      trace: [jumpPrevious, jumpCurrent],
      failureReason: passed ? null : `Expected immediate 'jump', got '${jumpCurrent}'`,
    });
  }

  // Scenario D: Jump ascent -> apex -> descent.
  {
    const m = new CharacterLocomotionStateMachine();
    const trace = runSteps(m, [
      { count: 2, input: { grounded: true, moving: false, sprinting: false, horizontalSpeed: 0, verticalSpeed: -1.0 } },
      { count: 4, input: { grounded: false, moving: false, sprinting: false, horizontalSpeed: 0, verticalSpeed: 5.0 } },
      { count: 2, input: { grounded: false, moving: false, sprinting: false, horizontalSpeed: 0, verticalSpeed: 0.2 } },
      { count: 4, input: { grounded: false, moving: false, sprinting: false, horizontalSpeed: 0, verticalSpeed: -1.2 } },
    ]);
    const compact = summarizeTrace(trace);
    const passed = compact.join("->") === "idle->jump->fall";
    results.push({
      id: "D",
      name: "Jump apex transitions cleanly JUMP -> FALL",
      passed,
      trace: compact,
      failureReason: passed ? null : `Expected idle->jump->fall, got ${compact.join("->")}`,
    });
  }

  // Scenario E: Confirmed airborne descent -> touchdown -> recovery.
  {
    const m = new CharacterLocomotionStateMachine();
    const trace = runSteps(m, [
      { count: 3, input: { grounded: true, moving: true, sprinting: false, horizontalSpeed: 4.2, verticalSpeed: -1.0 } },
      { count: 10, input: { grounded: false, moving: true, sprinting: false, horizontalSpeed: 4.0, verticalSpeed: -4.2 } },
      { count: 3, input: { grounded: true, moving: false, sprinting: false, horizontalSpeed: 0.0, verticalSpeed: -1.0 } },
      { count: 16, input: { grounded: true, moving: false, sprinting: false, horizontalSpeed: 0.0, verticalSpeed: -1.0 } },
    ]);
    const compact = summarizeTrace(trace);
    const passed = compact.join("->") === "run->fall->landing->idle";
    results.push({
      id: "E",
      name: "Confirmed airborne descent followed by touchdown transitions FALL -> LANDING -> IDLE",
      passed,
      trace: compact,
      failureReason: passed ? null : `Expected run->fall->landing->idle, got ${compact.join("->")}`,
    });
  }

  // Scenario F: Short 2-frame false-grounded event followed by grounded contact.
  {
    const m = new CharacterLocomotionStateMachine();
    const trace = runSteps(m, [
      { count: 3, input: { grounded: true, moving: false, sprinting: false, horizontalSpeed: 0, verticalSpeed: -1.0 } },
      { count: 2, input: { grounded: false, moving: false, sprinting: false, horizontalSpeed: 0, verticalSpeed: -1.0 } },
      { count: 5, input: { grounded: true, moving: false, sprinting: false, horizontalSpeed: 0, verticalSpeed: -1.0 } },
    ]);
    const compact = summarizeTrace(trace);
    const passed = trace.every((s) => s === "idle");
    results.push({
      id: "F",
      name: "Short 2-frame false-grounded interruption causes no false LANDING",
      passed,
      trace: compact,
      failureReason: passed ? null : `Expected only 'idle', got ${compact.join("->")}`,
    });
  }

  // Scenario G: Grounded speed thresholds & hysteresis bands + zero-alloc snapshot reuse.
  {
    const m = new CharacterLocomotionStateMachine();
    const refA = m.update(FIXED_DT, { grounded: true, moving: false, sprinting: false, horizontalSpeed: 0.0, verticalSpeed: -1.0 });
    const s0 = refA.current;
    const refB = m.update(FIXED_DT, { grounded: true, moving: true, sprinting: false, horizontalSpeed: 1.2, verticalSpeed: -1.0 });
    const s1 = refB.current;
    const s2 = m.update(FIXED_DT, { grounded: true, moving: true, sprinting: false, horizontalSpeed: 0.25, verticalSpeed: -1.0 }).current;
    const s3 = m.update(FIXED_DT, { grounded: true, moving: true, sprinting: false, horizontalSpeed: 3.5, verticalSpeed: -1.0 }).current;
    const s4 = m.update(FIXED_DT, { grounded: true, moving: true, sprinting: false, horizontalSpeed: 2.35, verticalSpeed: -1.0 }).current;
    const s5 = m.update(FIXED_DT, { grounded: true, moving: true, sprinting: true, horizontalSpeed: 6.2, verticalSpeed: -1.0 }).current;
    const s6 = m.update(FIXED_DT, { grounded: true, moving: true, sprinting: true, horizontalSpeed: 4.85, verticalSpeed: -1.0 }).current;
    const s7 = m.update(FIXED_DT, { grounded: true, moving: true, sprinting: false, horizontalSpeed: 4.85, verticalSpeed: -1.0 }).current;
    const s8 = m.update(FIXED_DT, { grounded: true, moving: false, sprinting: false, horizontalSpeed: 0.05, verticalSpeed: -1.0 }).current;

    const seq: LocomotionStateId[] = [s0, s1, s2, s3, s4, s5, s6, s7, s8];
    const expected = "idle,walk,walk,run,run,sprint,sprint,run,idle";
    const zeroAllocRef = refA === refB;
    const passed = seq.join(",") === expected && zeroAllocRef;
    results.push({
      id: "G",
      name: "Idle/Walk/Run/Sprint thresholds, hysteresis bands, and zero-alloc snapshot reuse",
      passed,
      trace: seq,
      failureReason: passed
        ? null
        : `Expected [${expected}] with reused snapshot ref (reused=${zeroAllocRef}), got [${seq.join(",")}]`,
    });
  }

  // Scenario H: Distinct Walk / Run / Sprint speed tiers, analog stick gradation & Crouch speeds.
  {
    const sIdle = resolveTargetMovementSpeed(0.04, false, false, false);
    const sAnalogLow = resolveTargetMovementSpeed(0.32, false, false, false);
    const sKbWalk = resolveTargetMovementSpeed(1.0, true, false, false);
    const sRun = resolveTargetMovementSpeed(1.0, false, false, false);
    const sSprint = resolveTargetMovementSpeed(1.0, false, true, false);
    const sCrouchWalk = resolveTargetMovementSpeed(1.0, true, false, true);
    const sCrouchRun = resolveTargetMovementSpeed(1.0, false, false, true);
    const sCrouchSprint = resolveTargetMovementSpeed(1.0, false, true, true);

    const passed =
      sIdle === 0 &&
      sAnalogLow > 0.5 &&
      sAnalogLow < sKbWalk &&
      Math.abs(sKbWalk - DEFAULT_CHARACTER_MOVEMENT_CONFIG.walkSpeed) < 1e-4 &&
      Math.abs(sRun - DEFAULT_CHARACTER_MOVEMENT_CONFIG.runSpeed) < 1e-4 &&
      Math.abs(sSprint - DEFAULT_CHARACTER_MOVEMENT_CONFIG.sprintSpeed) < 1e-4 &&
      sKbWalk < sRun &&
      sRun < sSprint &&
      sCrouchWalk < sCrouchRun &&
      sCrouchRun < sCrouchSprint &&
      sCrouchSprint < sRun;

    results.push({
      id: "H",
      name: "Distinct Walk/Run/Sprint tiers, analog gradation, keyboard walkToggle & Crouch tiers",
      passed,
      trace: [
        `analogLow=${sAnalogLow.toFixed(2)}`,
        `walk=${sKbWalk.toFixed(2)}`,
        `run=${sRun.toFixed(2)}`,
        `sprint=${sSprint.toFixed(2)}`,
        `crouch=${sCrouchWalk.toFixed(2)}/${sCrouchRun.toFixed(2)}/${sCrouchSprint.toFixed(2)}`,
      ],
      failureReason: passed ? null : "Speed tier ordering or analog gradation invariant violated",
    });
  }

  // Scenario I: 2D Blend Space 8-direction sectors + distance-synchronized phase & stance alternation.
  {
    const bs = new CharacterLocomotionBlendSpace();
    const dirs: ReadonlyArray<{ x: number; z: number; expected: string }> = [
      { x: 0, z: 1, expected: "forward" },
      { x: 0.7, z: 0.7, expected: "forward_right" },
      { x: 1, z: 0, expected: "strafe_right" },
      { x: 0.7, z: -0.7, expected: "backward_right" },
      { x: 0, z: -1, expected: "backward" },
      { x: -0.7, z: -0.7, expected: "backward_left" },
      { x: -1, z: 0, expected: "strafe_left" },
      { x: -0.7, z: 0.7, expected: "forward_left" },
    ];
    const observed: string[] = [];
    let allDirsOk = true;
    for (const d of dirs) {
      let lastSector = "neutral";
      for (let i = 0; i < 30; i++) {
        const s = bs.update(FIXED_DT, 3.2, 3.2 * FIXED_DT, d.x, d.z, 0, true, true);
        lastSector = s.directionSector;
      }
      observed.push(lastSector);
      if (lastSector !== d.expected) allDirsOk = false;
    }

    bs.reset();
    const sStart = bs.update(FIXED_DT, 1.95, 0.1, 0, 1, 0, false, true);
    const footA = sStart.supportFoot;
    const halfStride = sStart.effectiveStrideLength * 0.5;
    const sMid = bs.update(FIXED_DT, 1.95, halfStride, 0, 1, 0, false, true);
    const footB = sMid.supportFoot;
    const midPhase = sMid.cyclePhase;
    const phaseSynced = footA !== footB && midPhase > 0.45 && midPhase < 0.75;

    const passed = allDirsOk && phaseSynced;
    results.push({
      id: "I",
      name: "2D Blend Space recognizes all 8 local sectors & synchronizes gait phase to distance",
      passed,
      trace: [...observed, `feet=${footA}->${footB}`],
      failureReason: passed
        ? null
        : `allDirsOk=${allDirsOk}, phaseSynced=${phaseSynced}, observed=${observed.join(",")}`,
    });
  }

  // Scenario J: Walk/Run/Sprint Stops preserve Left vs Right support foot & settle cleanly.
  {
    const adv = new AdvancedLocomotionStateMachine();
    for (let i = 0; i < 4; i++) {
      adv.update(FIXED_DT, makeMotion({ moving: true, horizontalSpeed: 4.5 }), "left");
    }
    const stopLeftSnap = adv.update(
      FIXED_DT,
      makeMotion({ moving: false, braking: true, horizontalSpeed: 3.4 }),
      "left"
    );
    const leftStopState = stopLeftSnap.state;
    const leftStopFoot = stopLeftSnap.stopSupportFoot;

    for (let i = 0; i < 25; i++) {
      adv.update(FIXED_DT, makeMotion({ moving: false, horizontalSpeed: 0 }), "left");
    }
    const settledState = adv.getSnapshot().state;

    for (let i = 0; i < 4; i++) {
      adv.update(FIXED_DT, makeMotion({ moving: true, sprinting: true, horizontalSpeed: 6.8 }), "right");
    }
    const stopRightSnap = adv.update(
      FIXED_DT,
      makeMotion({ moving: false, braking: true, horizontalSpeed: 5.5 }),
      "right"
    );
    const rightStopState = stopRightSnap.state;
    const rightStopFoot = stopRightSnap.stopSupportFoot;

    const leftStopOk = leftStopState === "run_stop" && leftStopFoot === "left";
    const settledIdle = settledState === "idle";
    const rightStopOk = rightStopState === "sprint_stop" && rightStopFoot === "right";

    const passed = leftStopOk && settledIdle && rightStopOk;
    results.push({
      id: "J",
      name: "Run/Sprint Stops capture Left vs Right support foot and recover to Idle",
      passed,
      trace: [
        `runStop=${leftStopState}(${leftStopFoot})`,
        `settled=${settledState}`,
        `sprintStop=${rightStopState}(${rightStopFoot})`,
      ],
      failureReason: passed ? null : `leftStopOk=${leftStopOk}, settledIdle=${settledIdle}, rightStopOk=${rightStopOk}`,
    });
  }

  // Scenario K: 180° Pivots (Walk/Run/Sprint) & Turn-in-Place (immediate primitive capture!).
  {
    const adv = new AdvancedLocomotionStateMachine();
    for (let i = 0; i < 4; i++) {
      adv.update(FIXED_DT, makeMotion({ moving: true, sprinting: true, horizontalSpeed: 6.6 }), "left");
    }
    const pivotSnap = adv.update(
      FIXED_DT,
      makeMotion({
        moving: true,
        sprinting: true,
        horizontalSpeed: 6.1,
        pivotRequested: true,
        desiredTurnDeltaRad: Math.PI,
      }),
      "left"
    );
    const pivotState = pivotSnap.state;
    const pivotDir = pivotSnap.turnDirection;

    adv.reset();
    const tipSnap = adv.update(
      FIXED_DT,
      makeMotion({ moving: false, horizontalSpeed: 0, angularVelocityRad: -3.2 }),
      "right"
    );
    const tipState = tipSnap.state;
    const tipDir = tipSnap.turnDirection;

    const pivotOk = pivotState === "sprint_pivot" && pivotDir === 1;
    const tipOk = tipState === "turn_in_place" && tipDir === -1;
    const passed = pivotOk && tipOk;
    results.push({
      id: "K",
      name: "180° Sprint Pivot and Turn-in-Place transitions trigger with correct turn direction",
      passed,
      trace: [`pivot=${pivotState}(dir=${pivotDir})`, `turnInPlace=${tipState}(dir=${tipDir})`],
      failureReason: passed ? null : `pivotOk=${pivotOk}, tipOk=${tipOk}`,
    });
  }

  // Scenario L (FIXED in 02D.6.1): Airborne jump origins, High Fall, and Moving Landing.
  {
    const adv = new AdvancedLocomotionStateMachine();
    for (let i = 0; i < 3; i++) {
      adv.update(
        FIXED_DT,
        makeMotion({ moving: true, strafeMode: true, horizontalSpeed: 3.4, localMoveX: 1, localMoveZ: 0 }),
        "left"
      );
    }
    const strafeJumpSnap = adv.update(
      FIXED_DT,
      makeMotion({ grounded: false, moving: true, strafeMode: true, horizontalSpeed: 3.4, verticalSpeed: 7.0 }),
      "left"
    );
    const capturedJumpState = strafeJumpSnap.state;
    const capturedJumpCore = strafeJumpSnap.coreState;
    const capturedJumpOrigin = strafeJumpSnap.jumpOrigin;

    let capturedFallState: AdvancedLocomotionStateId = "jump";
    let capturedFallAirborne = 0;
    for (let i = 0; i < 12; i++) {
      const fSnap = adv.update(
        FIXED_DT,
        makeMotion({ grounded: false, moving: true, horizontalSpeed: 3.0, verticalSpeed: -13.0 }),
        "left"
      );
      capturedFallState = fSnap.state;
      capturedFallAirborne = fSnap.airborneTimeSec;
    }

    const landMovingSnap = adv.update(
      FIXED_DT,
      makeMotion({ grounded: true, moving: true, horizontalSpeed: 3.0, verticalSpeed: -1.0 }),
      "left"
    );
    const capturedLandState = landMovingSnap.state;
    const capturedLandCore = landMovingSnap.coreState;
    const capturedLandImpact = landMovingSnap.impactIntensity;

    const passed =
      capturedJumpState === "jump" &&
      capturedJumpCore === "jump" &&
      capturedJumpOrigin === "strafe" &&
      capturedFallState === "high_fall" &&
      capturedFallAirborne > 0.15 &&
      capturedLandState === "landing_moving" &&
      capturedLandCore === "landing" &&
      capturedLandImpact > 0.7;

    results.push({
      id: "L",
      name: "Strafe Jump origin, High Fall escalation, and Moving Landing preservation",
      passed,
      trace: [
        `${capturedJumpState}(${capturedJumpOrigin})`,
        `${capturedFallState}(air=${capturedFallAirborne.toFixed(2)}s)`,
        `${capturedLandState}(imp=${capturedLandImpact.toFixed(2)})`,
      ],
      failureReason: passed
        ? null
        : `jump=${capturedJumpState}(${capturedJumpOrigin}), fall=${capturedFallState}, land=${capturedLandState}(imp=${capturedLandImpact.toFixed(2)})`,
    });
  }

  // Scenario M: Backstep, Dodge Roll, Strafe Dodge, and Crouch Idle/Walk/Run/Sprint states.
  {
    const adv = new AdvancedLocomotionStateMachine();
    const bsState = adv.update(
      FIXED_DT,
      makeMotion({ evasionAction: "backstep", evasionProgress: 0.4, dodgeDirection: "backward" }),
      "left"
    ).state;
    const drState = adv.update(
      FIXED_DT,
      makeMotion({ evasionAction: "dodge_roll", evasionProgress: 0.5, dodgeDirection: "forward" }),
      "left"
    ).state;
    const sdState = adv.update(
      FIXED_DT,
      makeMotion({ evasionAction: "strafe_dodge", evasionProgress: 0.5, dodgeDirection: "left", strafeMode: true }),
      "left"
    ).state;
    const ciState = adv.update(FIXED_DT, makeMotion({ crouching: true, crouchBlend: 1, moving: false, horizontalSpeed: 0 }), "left").state;
    const cwState = adv.update(FIXED_DT, makeMotion({ crouching: true, crouchBlend: 1, moving: true, horizontalSpeed: 1.1 }), "left").state;
    const crState = adv.update(FIXED_DT, makeMotion({ crouching: true, crouchBlend: 1, moving: true, horizontalSpeed: 2.3 }), "left").state;
    const csState = adv.update(FIXED_DT, makeMotion({ crouching: true, crouchBlend: 1, moving: true, sprinting: true, horizontalSpeed: 3.4 }), "left").state;

    const seq = [bsState, drState, sdState, ciState, cwState, crState, csState];
    const expected = "backstep,dodge_roll,strafe_dodge,crouch_idle,crouch_walk,crouch_run,crouch_sprint";
    const passed = seq.join(",") === expected;
    results.push({
      id: "M",
      name: "Backstep, Dodge Roll, Strafe Dodge, and Crouch Idle/Walk/Run/Sprint states",
      passed,
      trace: seq,
      failureReason: passed ? null : `Expected [${expected}], got [${seq.join(",")}]`,
    });
  }

  // Scenario N: Full Procedural Pose Library integrity & biomechanical differentiation across all 24 states.
  {
    const lib = new CharacterProceduralAnimationLibrary();
    const bs = new CharacterLocomotionBlendSpace();
    const pose = createProceduralPoseBuffer();
    const allStates: readonly AdvancedLocomotionStateId[] = [
      "idle", "walk", "run", "sprint",
      "walk_stop", "run_stop", "sprint_stop", "crouch_stop",
      "walk_pivot", "run_pivot", "sprint_pivot", "turn_in_place",
      "crouch_idle", "crouch_walk", "crouch_run", "crouch_sprint",
      "jump", "fall", "high_fall", "landing_idle", "landing_moving",
      "backstep", "dodge_roll", "strafe_dodge",
    ];

    let allFinite = true;
    for (const st of allStates) {
      const isCrouch = st.startsWith("crouch");
      const speed = st.includes("sprint") ? 6.8 : st.includes("run") ? 4.4 : st.includes("walk") ? 1.8 : 0;
      const sample = bs.update(FIXED_DT, speed, speed * FIXED_DT, 0, 1, isCrouch ? 1 : 0, false, st !== "jump" && st !== "fall" && st !== "high_fall");
      const params: CharacterAnimationParameters = {
        state: st,
        previousState: "idle",
        stateTimeSec: 0.15,
        stateProgress: 0.45,
        horizontalSpeed: speed,
        verticalSpeed: st === "jump" ? 5 : st === "high_fall" ? -12 : -1,
        normalizedSpeed: speed / 7.15,
        localMoveX: st === "strafe_dodge" ? -1 : 0,
        localMoveZ: st === "strafe_dodge" ? 0 : 1,
        directionSector: "forward",
        crouchBlend: isCrouch ? 1 : 0,
        strafeBlend: st === "strafe_dodge" ? 1 : 0,
        angularVelocityRad: st === "turn_in_place" ? 2.5 : 0,
        turnDirection: 1,
        bankAngleRad: st === "sprint" ? 0.18 : 0,
        cyclePhase: 0.25,
        supportFoot: "left",
        leftFootStance: 1,
        rightFootStance: 0,
        jumpOrigin: "sprint",
        dodgeDirection: (st === "strafe_dodge" ? "left" : st === "backstep" ? "backward" : "forward") as DodgeDirectionId,
        impactIntensity: 0.85,
        grounded: st !== "jump" && st !== "fall" && st !== "high_fall",
      };
      lib.evaluate(FIXED_DT, params, sample, pose);

      if (
        !Number.isFinite(pose.pelvisOffsetX) ||
        !Number.isFinite(pose.pelvisOffsetY) ||
        !Number.isFinite(pose.pelvisOffsetZ)
      ) {
        allFinite = false;
      }
      for (const bname of PROCEDURAL_BONE_NAMES) {
        const b = pose.bones[bname];
        if (!Number.isFinite(b.rx) || !Number.isFinite(b.ry) || !Number.isFinite(b.rz)) {
          allFinite = false;
        }
      }
    }

    const strafeBs = new CharacterLocomotionBlendSpace();
    let strafeSample = strafeBs.getSample();
    for (let i = 0; i < 40; i++) {
      strafeSample = strafeBs.update(FIXED_DT, 4.2, 4.2 * FIXED_DT, 1, 0, 0, true, true);
    }
    const strafePose = createProceduralPoseBuffer();
    lib.evaluate(
      FIXED_DT,
      {
        state: "run", previousState: "idle", stateTimeSec: 0.5, stateProgress: 0.5,
        horizontalSpeed: 4.2, verticalSpeed: -1, normalizedSpeed: 0.6,
        localMoveX: 1, localMoveZ: 0, directionSector: "strafe_right",
        crouchBlend: 0, strafeBlend: 1, angularVelocityRad: 0, turnDirection: 0, bankAngleRad: 0,
        cyclePhase: strafeSample.cyclePhase, supportFoot: strafeSample.supportFoot,
        leftFootStance: strafeSample.leftFootStance, rightFootStance: strafeSample.rightFootStance,
        jumpOrigin: "idle", dodgeDirection: "forward", impactIntensity: 0, grounded: true,
      },
      strafeSample,
      strafePose
    );
    const hasCounterRotation =
      Math.sign(strafePose.bones.pelvis.ry) !== 0 &&
      Math.sign(strafePose.bones.spine_03.ry) === -Math.sign(strafePose.bones.pelvis.ry);
    const hasLateralLegAbduction =
      Math.abs(strafePose.bones.thigh_r.rz) > 0.05 || Math.abs(strafePose.bones.thigh_l.rz) > 0.05;

    const walkLeanPose = createProceduralPoseBuffer();
    const sprintLeanPose = createProceduralPoseBuffer();
    const wSample = bs.update(FIXED_DT, 1.9, 1.9 * FIXED_DT, 0, 1, 0, false, true);
    lib.evaluate(FIXED_DT, {
      state: "walk", previousState: "idle", stateTimeSec: 0.4, stateProgress: 0.4,
      horizontalSpeed: 1.9, verticalSpeed: -1, normalizedSpeed: 0.27,
      localMoveX: 0, localMoveZ: 1, directionSector: "forward",
      crouchBlend: 0, strafeBlend: 0, angularVelocityRad: 0, turnDirection: 0, bankAngleRad: 0,
      cyclePhase: 0.25, supportFoot: "left", leftFootStance: 1, rightFootStance: 0,
      jumpOrigin: "idle", dodgeDirection: "forward", impactIntensity: 0, grounded: true,
    }, { ...wSample, idleWeight: 0, walkWeight: 1, runWeight: 0, sprintWeight: 0, strafeBlend: 0, backwardBlend: 0, localX: 0, localZ: 1 }, walkLeanPose);
    lib.evaluate(FIXED_DT, {
      state: "sprint", previousState: "run", stateTimeSec: 0.4, stateProgress: 0.4,
      horizontalSpeed: 7.1, verticalSpeed: -1, normalizedSpeed: 1.0,
      localMoveX: 0, localMoveZ: 1, directionSector: "forward",
      crouchBlend: 0, strafeBlend: 0, angularVelocityRad: 0, turnDirection: 0, bankAngleRad: 0,
      cyclePhase: 0.25, supportFoot: "left", leftFootStance: 1, rightFootStance: 0,
      jumpOrigin: "idle", dodgeDirection: "forward", impactIntensity: 0, grounded: true,
    }, { ...wSample, idleWeight: 0, walkWeight: 0, runWeight: 0, sprintWeight: 1, strafeBlend: 0, backwardBlend: 0, localX: 0, localZ: 1 }, sprintLeanPose);
    const leanDiffOk = sprintLeanPose.bones.pelvis.rx + sprintLeanPose.bones.spine_02.rx >
      walkLeanPose.bones.pelvis.rx + walkLeanPose.bones.spine_02.rx + 0.15;

    const passed = allFinite && hasCounterRotation && hasLateralLegAbduction && leanDiffOk;
    results.push({
      id: "N",
      name: "Procedural Pose Library finite across all 24 states with true Strafe & Speed differentiation",
      passed,
      trace: [
        `finite24=${allFinite}`,
        `strafeCounterYaw=${hasCounterRotation}`,
        `strafeAbduction=${hasLateralLegAbduction}`,
        `walkVsSprintLean=${leanDiffOk}`,
      ],
      failureReason: passed ? null : "Pose integrity or biomechanical differentiation check failed",
    });
  }

  // Scenario O: Foot Placement slope ankle alignment & Male (0.96m) vs Female (0.90m) proportion scaling.
  {
    const fp = new CharacterFootPlacementController();
    const rampSampler = (_x: number, z: number) => z * 0.25;
    const malePose = createProceduralPoseBuffer();
    malePose.pelvisOffsetY = -0.36;
    const femalePose = createProceduralPoseBuffer();
    femalePose.pelvisOffsetY = -0.36;

    const baseParams: CharacterAnimationParameters = {
      state: "walk", previousState: "idle", stateTimeSec: 0.2, stateProgress: 0.2,
      horizontalSpeed: 1.9, verticalSpeed: -1, normalizedSpeed: 0.27,
      localMoveX: 0, localMoveZ: 1, directionSector: "forward",
      crouchBlend: 0, strafeBlend: 0, angularVelocityRad: 0, turnDirection: 0, bankAngleRad: 0,
      cyclePhase: 0.2, supportFoot: "left", leftFootStance: 1, rightFootStance: 0,
      jumpOrigin: "idle", dodgeDirection: "forward", impactIntensity: 0, grounded: true,
    };

    let slopePitch = 0;
    let lAnkle = 0;
    let rAnkle = 0;
    for (let i = 0; i < 20; i++) {
      malePose.pelvisOffsetY = -0.36;
      malePose.bones.foot_l.rx = 0;
      malePose.bones.foot_r.rx = 0;
      const diag = fp.apply(FIXED_DT, 0, 0, 0, 0.96, baseParams, malePose, rampSampler);
      slopePitch = diag.slopePitchRad;
      lAnkle = diag.leftAnklePitchAdjustRad;
      rAnkle = diag.rightAnklePitchAdjustRad;
    }

    const fpFemale = new CharacterFootPlacementController();
    const diagF = fpFemale.apply(FIXED_DT, 0, 0, 0, 0.90, baseParams, femalePose, rampSampler);
    const fScale = diagF.pelvisHeightScale;

    const slopeDetected = slopePitch > 0.18 && lAnkle < -0.15 && rAnkle === 0;
    const femaleScaled = fScale < 0.96 && Math.abs(femalePose.pelvisOffsetY) < Math.abs(malePose.pelvisOffsetY);
    const passed = slopeDetected && femaleScaled;
    results.push({
      id: "O",
      name: "Foot Placement aligns stance ankle to terrain slope & scales pelvis drop for Male/Female",
      passed,
      trace: [
        `slopeDeg=${((slopePitch * 180) / Math.PI).toFixed(1)}`,
        `lAnkle=${lAnkle.toFixed(2)}`,
        `rAnkle=${rAnkle.toFixed(2)}`,
        `fScale=${fScale.toFixed(3)}`,
      ],
      failureReason: passed ? null : `slopeDetected=${slopeDetected}, femaleScaled=${femaleScaled}`,
    });
  }

  // Scenario P: Physical displacement sync — free run, partial block, full wall-block (zero creep), and resume.
  {
    const tracker = new CharacterPhysicalMotionTracker();
    const bs = new CharacterLocomotionBlendSpace();
    const adv = new AdvancedLocomotionStateMachine();
    tracker.reset(0, 0, 0);

    let posZ = 0;
    let freePhase = 0;
    let freeState: AdvancedLocomotionStateId = "idle";
    for (let i = 0; i < 15; i++) {
      posZ += 4.8 * FIXED_DT;
      const phys = tracker.recordFixedStep(0, 0, posZ, FIXED_DT, 4.8);
      const b = bs.update(FIXED_DT, phys.actualHorizontalSpeed, phys.stepDistanceMeters, 0, 1, 0, false, true);
      const a = adv.update(
        FIXED_DT,
        makeMotion({
          moving: true,
          desiredSpeed: 4.8,
          horizontalSpeed: phys.actualHorizontalSpeed,
          actualHorizontalSpeed: phys.actualHorizontalSpeed,
          stepDistanceMeters: phys.stepDistanceMeters,
          physicallyBlocked: phys.physicallyBlocked,
          blockedRatio: phys.blockedRatio,
        }),
        b.supportFoot
      );
      freePhase = b.cyclePhase;
      freeState = a.state;
    }

    posZ += 1.8 * FIXED_DT;
    const partialPhys = tracker.recordFixedStep(0, 0, posZ, FIXED_DT, 4.8);
    const partialBlockedRatio = partialPhys.blockedRatio;
    const partialActualSpeed = partialPhys.actualHorizontalSpeed;
    const partialOk = !partialPhys.physicallyBlocked && partialBlockedRatio > 0.5 && Math.abs(partialActualSpeed - 1.8) < 0.05;

    const phaseBeforeWall = bs.getSample().cyclePhase;
    let wallBlockedDetected = false;
    let wallState: AdvancedLocomotionStateId = "run";
    let phaseAfterWall = phaseBeforeWall;
    for (let i = 0; i < 20; i++) {
      const phys = tracker.recordFixedStep(0, 0, posZ, FIXED_DT, 4.8);
      const b = bs.update(FIXED_DT, phys.actualHorizontalSpeed, phys.stepDistanceMeters, 0, 1, 0, false, true);
      const a = adv.update(
        FIXED_DT,
        makeMotion({
          moving: true,
          desiredSpeed: 4.8,
          horizontalSpeed: phys.actualHorizontalSpeed,
          actualHorizontalSpeed: phys.actualHorizontalSpeed,
          stepDistanceMeters: phys.stepDistanceMeters,
          physicallyBlocked: phys.physicallyBlocked,
          blockedRatio: phys.blockedRatio,
        }),
        b.supportFoot
      );
      wallBlockedDetected = phys.physicallyBlocked && phys.stepDistanceMeters === 0;
      phaseAfterWall = b.cyclePhase;
      wallState = a.state;
    }
    const zeroCreepAgainstWall = Math.abs(phaseAfterWall - phaseBeforeWall) < 1e-6;
    const wallStateCoherent = wallState === "idle";

    let resumedPhase = phaseAfterWall;
    let resumedState: AdvancedLocomotionStateId = "idle";
    for (let i = 0; i < 10; i++) {
      posZ += 4.8 * FIXED_DT;
      const phys = tracker.recordFixedStep(0, 0, posZ, FIXED_DT, 4.8);
      const b = bs.update(FIXED_DT, phys.actualHorizontalSpeed, phys.stepDistanceMeters, 0, 1, 0, false, true);
      const a = adv.update(
        FIXED_DT,
        makeMotion({
          moving: true,
          desiredSpeed: 4.8,
          horizontalSpeed: phys.actualHorizontalSpeed,
          actualHorizontalSpeed: phys.actualHorizontalSpeed,
          stepDistanceMeters: phys.stepDistanceMeters,
          physicallyBlocked: phys.physicallyBlocked,
          blockedRatio: phys.blockedRatio,
        }),
        b.supportFoot
      );
      resumedPhase = b.cyclePhase;
      resumedState = a.state;
    }
    const resumedOk = resumedState === "run" && resumedPhase !== phaseAfterWall;

    const passed =
      freeState === "run" &&
      freePhase > 0.1 &&
      partialOk &&
      wallBlockedDetected &&
      zeroCreepAgainstWall &&
      wallStateCoherent &&
      resumedOk;

    results.push({
      id: "P",
      name: "Physical displacement sync: free run, partial block, full wall-block (zero phase creep -> idle), and resume",
      passed,
      trace: [
        `free=${freeState}(p=${freePhase.toFixed(2)})`,
        `partialRatio=${partialBlockedRatio.toFixed(2)}`,
        `wall=${wallState}(dPhase=${Math.abs(phaseAfterWall - phaseBeforeWall).toFixed(6)})`,
        `resumed=${resumedState}(p=${resumedPhase.toFixed(2)})`,
      ],
      failureReason: passed
        ? null
        : `free=${freeState}, partialOk=${partialOk}, wallBlocked=${wallBlockedDetected}, zeroCreep=${zeroCreepAgainstWall}, wallState=${wallState}, resumed=${resumedOk}`,
    });
  }

  // Scenario Q: Numerical micro-noise (< 1e-4m), low speed, sloped ground, direction change, and jump+landing sync.
  {
    const tracker = new CharacterPhysicalMotionTracker();
    const bs = new CharacterLocomotionBlendSpace();
    tracker.reset(1.0, 0.0, 1.0);

    const phaseStart = bs.getSample().cyclePhase;
    let maxNoiseDist = 0;
    for (let i = 0; i < 10; i++) {
      const jitter = (i % 2 === 0 ? 1 : -1) * 4e-5;
      const phys = tracker.recordFixedStep(1.0 + jitter, 0, 1.0 - jitter, FIXED_DT, 0);
      if (phys.stepDistanceMeters > maxNoiseDist) maxNoiseDist = phys.stepDistanceMeters;
      bs.update(FIXED_DT, phys.actualHorizontalSpeed, phys.stepDistanceMeters, 0, 1, 0, false, true);
    }
    const noiseIgnored = maxNoiseDist === 0 && bs.getSample().cyclePhase === phaseStart;

    let x = 1.0;
    let y = 0.0;
    let z = 1.0;
    let lowSpeedOk = true;
    for (let i = 0; i < 6; i++) {
      z += 0.45 * FIXED_DT;
      y += 0.12 * FIXED_DT;
      const phys = tracker.recordFixedStep(x, y, z, FIXED_DT, 0.45);
      if (Math.abs(phys.actualHorizontalSpeed - 0.45) > 0.03 || phys.actualVerticalSpeed <= 0.05) {
        lowSpeedOk = false;
      }
      bs.update(FIXED_DT, phys.actualHorizontalSpeed, phys.stepDistanceMeters, 0, 1, 0, false, true);
    }
    const lowPhaseMoved = bs.getSample().cyclePhase > phaseStart;

    x += 2.0 * FIXED_DT;
    y += 5.0 * FIXED_DT;
    const jumpPhys = tracker.recordFixedStep(x, y, z, FIXED_DT, 2.0);
    const dirJumpOk =
      jumpPhys.actualVelX > 1.8 &&
      Math.abs(jumpPhys.actualVelZ) < 0.05 &&
      jumpPhys.actualVerticalSpeed > 4.5;

    const passed = noiseIgnored && lowSpeedOk && lowPhaseMoved && dirJumpOk;
    results.push({
      id: "Q",
      name: "Physical tracker filters micro-noise (<1e-4m), tracks low speed, slope rise, direction change & jump",
      passed,
      trace: [
        `noiseDist=${maxNoiseDist}`,
        `lowSpeedOk=${lowSpeedOk}`,
        `lowPhase=${bs.getSample().cyclePhase.toFixed(3)}`,
        `jumpVx=${jumpPhys.actualVelX.toFixed(2)},Vy=${jumpPhys.actualVerticalSpeed.toFixed(2)}`,
      ],
      failureReason: passed ? null : `noiseIgnored=${noiseIgnored}, lowSpeedOk=${lowSpeedOk}, lowPhaseMoved=${lowPhaseMoved}, dirJumpOk=${dirJumpOk}`,
    });
  }

  // Scenario R: Deterministic angular turn & 180° Pivot classification across all required angles.
  {
    const out = createTurnClassificationResult();
    const deg = (d: number) => (d * Math.PI) / 180;
    const cases: ReadonlyArray<{
      readonly deg: number;
      readonly expectedClass: TurnClassificationId;
      readonly expectedPivot: boolean;
      readonly expectedDir: -1 | 0 | 1;
    }> = [
      { deg: 0,    expectedClass: "none",       expectedPivot: false, expectedDir: 0 },
      { deg: 45,   expectedClass: "small_turn", expectedPivot: false, expectedDir: 1 },
      { deg: 90,   expectedClass: "turn_90",    expectedPivot: false, expectedDir: 1 },
      { deg: -90,  expectedClass: "turn_90",    expectedPivot: false, expectedDir: -1 },
      { deg: 135,  expectedClass: "sharp_turn", expectedPivot: true,  expectedDir: 1 },
      { deg: 179,  expectedClass: "pivot_180",  expectedPivot: true,  expectedDir: 1 },
      { deg: 180,  expectedClass: "pivot_180",  expectedPivot: true,  expectedDir: 1 },
      { deg: 181,  expectedClass: "pivot_180",  expectedPivot: true,  expectedDir: -1 },
      { deg: -180, expectedClass: "pivot_180",  expectedPivot: true,  expectedDir: 1 },
    ];

    const trace: string[] = [];
    let allOk = true;
    let firstFail: string | null = null;
    for (const c of cases) {
      classifyYawTurnToRef(0, deg(c.deg), 4.5, 1, DEFAULT_CHARACTER_MOVEMENT_CONFIG, out);
      const ok =
        out.classification === c.expectedClass &&
        out.shouldPivot === c.expectedPivot &&
        out.turnDirection === c.expectedDir;
      trace.push(`${c.deg}°:${out.classification}(piv=${out.shouldPivot},d=${out.turnDirection})`);
      if (!ok) {
        allOk = false;
        if (!firstFail) {
          firstFail = `At ${c.deg}°: expected ${c.expectedClass}/piv=${c.expectedPivot}/dir=${c.expectedDir}, got ${out.classification}/piv=${out.shouldPivot}/dir=${out.turnDirection}`;
        }
      }
    }

    classifyYawTurnToRef(0, Math.PI, 4.5, -1, DEFAULT_CHARACTER_MOVEMENT_CONFIG, out);
    const tieBreakOk = out.classification === "pivot_180" && out.shouldPivot && out.turnDirection === -1;

    const passed = allOk && tieBreakOk;
    results.push({
      id: "R",
      name: "Robust Turn & 180° Pivot classifier (0°,45°,±90°,135°,179°,180°,181°,-180°) with consistent direction",
      passed,
      trace,
      failureReason: passed ? null : firstFail ?? "Tie-breaker at exact 180° failed",
    });
  }

  // Scenario S: Input Binding Conflict Audit (KeyC must NOT conflict between crouch and descend!).
  {
    const actions = DEFAULT_KEYBOARD_BINDINGS.actions;
    const crouchKeys = actions.crouch;
    const descendKeys = actions.descend;
    const keyCInCrouch = crouchKeys.includes("KeyC");
    const keyCInDescend = descendKeys.includes("KeyC");
    const descendStillBound = descendKeys.length > 0;

    const gameplayActions: readonly InputAction[] = [
      "interact",
      "sprint",
      "walkToggle",
      "crouch",
      "strafeLock",
      "jump",
      "dodge",
      "descend",
    ];
    const seen = new Map<string, InputAction>();
    const conflicts: string[] = [];
    for (const act of gameplayActions) {
      for (const code of actions[act]) {
        const prior = seen.get(code);
        if (prior) {
          conflicts.push(`${code}(${prior}&${act})`);
        } else {
          seen.set(code, act);
        }
      }
    }

    const passed = keyCInCrouch && !keyCInDescend && descendStillBound && conflicts.length === 0;
    results.push({
      id: "S",
      name: "InputBindings has zero KeyC conflict between crouch & descend and zero gameplay key overlaps",
      passed,
      trace: [
        `crouch=[${crouchKeys.join(",")}]`,
        `descend=[${descendKeys.join(",")}]`,
        `dodge=[${actions.dodge.join(",")}]`,
        `conflicts=${conflicts.length}`,
      ],
      failureReason: passed ? null : `KeyC/binding conflict detected: ${conflicts.join(", ")}`,
    });
  }

  // Scenario T (Instrumented in 02D.6.2): Extreme inputs (NaN, +/-Infinity, dt=0, dt=10,
  // extreme speeds, rapid direction reversals, and invalid inputs during active transitions)
  // must stay strictly finite & bounded across Tracker, BlendSpace, StateMachine, PoseLibrary & FootPlacement.
  {
    const bs = new CharacterLocomotionBlendSpace();
    const adv = new AdvancedLocomotionStateMachine();
    const lib = new CharacterProceduralAnimationLibrary();
    const fp = new CharacterFootPlacementController();
    const tracker = new CharacterPhysicalMotionTracker();
    const pose = createProceduralPoseBuffer();
    tracker.reset(0, 0, 0);

    const extremeInputs: ReadonlyArray<{
      readonly label: string;
      readonly dt: number;
      readonly spd: number;
      readonly dist: number;
      readonly lx: number;
      readonly lz: number;
      readonly grounded: boolean;
      readonly vy: number;
      readonly evasion: "none" | "dodge_roll";
    }> = [
      { label: "dt=0",          dt: 0,          spd: 0,                        dist: 0,          lx: 0,          lz: 1,                        grounded: true,  vy: -1,                       evasion: "none" },
      { label: "dt=10/+Inf/NaN",dt: 10,         spd: Number.POSITIVE_INFINITY, dist: Number.NaN, lx: Number.NaN, lz: Number.NEGATIVE_INFINITY, grounded: true,  vy: Number.POSITIVE_INFINITY, evasion: "none" },
      { label: "dt=NaN/negSpd", dt: Number.NaN, spd: -50,                      dist: -5,         lx: 1e6,        lz: -1e6,                     grounded: true,  vy: Number.NaN,               evasion: "none" },
      { label: "extremeSpd+R",  dt: FIXED_DT,   spd: 1e5,                      dist: 1e4,        lx: 1,          lz: 0,                        grounded: true,  vy: -1,                       evasion: "none" },
      { label: "rapidRev+L",    dt: FIXED_DT,   spd: 7.15,                     dist: 0.12,       lx: -1,         lz: 0,                        grounded: true,  vy: -1,                       evasion: "none" },
      { label: "jumpTransNaN",  dt: Number.NaN, spd: 7.15,                     dist: 0.12,       lx: 0,          lz: -1,                       grounded: false, vy: 7.0,                      evasion: "none" },
      { label: "dodgeTransNaN", dt: FIXED_DT,   spd: 7.15,                     dist: 0.12,       lx: 0,          lz: 1,                        grounded: true,  vy: Number.NEGATIVE_INFINITY, evasion: "dodge_roll" },
    ];

    const failures: string[] = [];
    const caseTraces: string[] = [];

    for (let i = 0; i < extremeInputs.length; i++) {
      const ex = extremeInputs[i];
      const phys = tracker.recordFixedStep(Number.NaN, Number.POSITIVE_INFINITY, i * 0.05, ex.dt, ex.spd);
      const s = bs.update(ex.dt, ex.spd, ex.dist, ex.lx, ex.lz, Number.NaN, true, ex.grounded);
      const a = adv.update(
        ex.dt,
        makeMotion({
          grounded: ex.grounded,
          moving: true,
          horizontalSpeed: ex.spd,
          actualHorizontalSpeed: phys.actualHorizontalSpeed,
          verticalSpeed: ex.vy,
          stepDistanceMeters: ex.dist,
          localMoveX: ex.lx,
          localMoveZ: ex.lz,
          evasionAction: ex.evasion,
          evasionProgress: ex.evasion === "dodge_roll" ? Number.NaN : 0,
        }),
        s.supportFoot
      );
      const evalParams: CharacterAnimationParameters = {
        state: a.state,
        previousState: a.previousState,
        stateTimeSec: a.stateTimeSec,
        stateProgress: a.stateProgress,
        horizontalSpeed: phys.actualHorizontalSpeed,
        verticalSpeed: ex.vy,
        normalizedSpeed: 0.5,
        localMoveX: s.localX,
        localMoveZ: s.localZ,
        directionSector: s.directionSector,
        crouchBlend: Number.NaN,
        strafeBlend: s.strafeBlend,
        angularVelocityRad: Number.NaN,
        turnDirection: a.turnDirection,
        bankAngleRad: Number.NaN,
        cyclePhase: s.cyclePhase,
        supportFoot: s.supportFoot,
        leftFootStance: s.leftFootStance,
        rightFootStance: s.rightFootStance,
        jumpOrigin: a.jumpOrigin,
        dodgeDirection: a.dodgeDirection,
        impactIntensity: a.impactIntensity,
        grounded: ex.grounded,
      };
      lib.evaluate(ex.dt, evalParams, s, pose);
      const fDiag = fp.apply(
        ex.dt,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NaN,
        Number.NaN,
        evalParams,
        pose,
        () => Number.NaN
      );

      const caseErrs: string[] = [];
      if (!Number.isFinite(phys.actualHorizontalSpeed) || !Number.isFinite(phys.stepDistanceMeters)) {
        caseErrs.push(`PhysicalTracker(spd=${phys.actualHorizontalSpeed},dist=${phys.stepDistanceMeters})`);
      }
      if (!Number.isFinite(s.cyclePhase) || s.cyclePhase < 0 || s.cyclePhase >= 1 || !Number.isFinite(s.localX) || !Number.isFinite(s.localZ)) {
        caseErrs.push(`BlendSpace(phase=${s.cyclePhase},local=${s.localX}/${s.localZ})`);
      }
      if (!Number.isFinite(a.stateTimeSec) || !Number.isFinite(a.stateProgress) || !Number.isFinite(a.impactIntensity)) {
        caseErrs.push(`StateMachine[${a.state}](t=${a.stateTimeSec},prog=${a.stateProgress})`);
      }
      if (!Number.isFinite(pose.pelvisOffsetX) || !Number.isFinite(pose.pelvisOffsetY) || !Number.isFinite(pose.pelvisOffsetZ)) {
        caseErrs.push(`PoseLibrary[${a.state}](pelvis=${pose.pelvisOffsetX}/${pose.pelvisOffsetY}/${pose.pelvisOffsetZ})`);
      }
      if (!Number.isFinite(fDiag.slopePitchRad) || !Number.isFinite(fDiag.slopeRollRad)) {
        caseErrs.push(`FootPlacement(slope=${fDiag.slopePitchRad}/${fDiag.slopeRollRad})`);
      }
      for (const bn of PROCEDURAL_BONE_NAMES) {
        const b = pose.bones[bn];
        if (
          !Number.isFinite(b.rx) ||
          !Number.isFinite(b.ry) ||
          !Number.isFinite(b.rz) ||
          Math.abs(b.rx) > 10 ||
          Math.abs(b.ry) > 10 ||
          Math.abs(b.rz) > 10
        ) {
          caseErrs.push(`Bone:${bn}[${a.state}](${b.rx},${b.ry},${b.rz})`);
          break;
        }
      }

      if (caseErrs.length > 0) {
        failures.push(`case#${i}(${ex.label})->${caseErrs.join(";")}`);
      }
      caseTraces.push(`${ex.label}:${a.state}:${caseErrs.length === 0 ? "ok" : "ERR"}`);
    }

    const allFinite = failures.length === 0;
    results.push({
      id: "T",
      name: "Extreme inputs (NaN, +/-Infinity, dt=0/10, extreme speeds, reversals & transition NaNs) stay finite & bounded",
      passed: allFinite,
      trace: caseTraces,
      failureReason: allFinite ? null : failures.join(" | "),
    });
  }

  // Scenario U: Reusable snapshot reference contract across core locomotion subsystems.
  {
    const core = new CharacterLocomotionStateMachine();
    const adv = new AdvancedLocomotionStateMachine();
    const bs = new CharacterLocomotionBlendSpace();
    const tracker = new CharacterPhysicalMotionTracker();
    tracker.reset(0, 0, 0);

    const c1 = core.update(FIXED_DT, { grounded: true, moving: false, sprinting: false, horizontalSpeed: 0, verticalSpeed: -1 });
    const c2 = core.update(FIXED_DT, { grounded: true, moving: true, sprinting: false, horizontalSpeed: 2, verticalSpeed: -1 });
    const a1 = adv.update(FIXED_DT, makeMotion(), "left");
    const a2 = adv.update(FIXED_DT, makeMotion({ moving: true, horizontalSpeed: 2 }), "right");
    const b1 = bs.update(FIXED_DT, 2, 0.03, 0, 1, 0, false, true);
    const b2 = bs.update(FIXED_DT, 4, 0.06, 0, 1, 0, false, true);
    const p1 = tracker.recordFixedStep(0, 0, 0.03, FIXED_DT, 2);
    const p2 = tracker.recordFixedStep(0, 0, 0.06, FIXED_DT, 2);

    const passed = c1 === c2 && a1 === a2 && b1 === b2 && p1 === p2;
    results.push({
      id: "U",
      name: "Core state machines, BlendSpace & PhysicalTracker reuse internal snapshot objects cleanly",
      passed,
      trace: [`core=${c1 === c2}`, `adv=${a1 === a2}`, `bs=${b1 === b2}`, `phys=${p1 === p2}`],
      failureReason: passed ? null : "Unexpected snapshot object reallocation detected",
    });
  }

  // Scenario V: Real procedural run arms counter-swing against the legs at both contacts.
  {
    const lib = new CharacterProceduralAnimationLibrary();
    const pose = createProceduralPoseBuffer();
    const phases = [0, 0.25, 0.5, 0.75];
    const observed: Array<{
      phase: number;
      leftThigh: number;
      rightThigh: number;
      leftArm: number;
      rightArm: number;
      leftElbow: number;
      rightElbow: number;
    }> = [];

    for (const phase of phases) {
      const blend = {
        idleWeight: 0,
        walkWeight: 0,
        runWeight: 1,
        sprintWeight: 0,
        localX: 0,
        localZ: 1,
        strafeBlend: 0,
        backwardBlend: 0,
        directionSector: "forward" as const,
        cyclePhase: phase,
        supportFoot: "left" as const,
        leftFootStance: 1,
        rightFootStance: 0,
        effectiveStrideLength: DEFAULT_CHARACTER_MOVEMENT_CONFIG.runStrideLength,
      };
      const params: CharacterAnimationParameters = {
        state: "run",
        previousState: "run",
        stateTimeSec: phase * 0.5,
        stateProgress: 0,
        horizontalSpeed: DEFAULT_CHARACTER_MOVEMENT_CONFIG.runSpeed,
        verticalSpeed: 0,
        normalizedSpeed: DEFAULT_CHARACTER_MOVEMENT_CONFIG.runSpeed / DEFAULT_CHARACTER_MOVEMENT_CONFIG.sprintSpeed,
        localMoveX: 0,
        localMoveZ: 1,
        directionSector: "forward",
        crouchBlend: 0,
        strafeBlend: 0,
        angularVelocityRad: 0,
        turnDirection: 0,
        bankAngleRad: 0,
        cyclePhase: phase,
        supportFoot: "left",
        leftFootStance: 1,
        rightFootStance: 0,
        jumpOrigin: "run",
        dodgeDirection: "forward",
        impactIntensity: 0,
        grounded: true,
      };
      lib.evaluate(FIXED_DT, params, blend, pose);
      observed.push({
        phase,
        leftThigh: pose.bones.thigh_l.rx,
        rightThigh: pose.bones.thigh_r.rx,
        leftArm: pose.bones.upperarm_l.rx,
        rightArm: pose.bones.upperarm_r.rx,
        leftElbow: pose.bones.lowerarm_l.rx,
        rightElbow: pose.bones.lowerarm_r.rx,
      });
    }

    const contact = observed[0];
    const oppositeContact = observed[2];
    const contralateralAtContact =
      contact!.leftThigh * contact!.leftArm < 0 &&
      contact!.rightThigh * contact!.rightArm < 0;
    const contralateralAtOppositeContact =
      oppositeContact!.leftThigh * oppositeContact!.leftArm < 0 &&
      oppositeContact!.rightThigh * oppositeContact!.rightArm < 0;
    const swappedHalfCycle =
      Math.sign(contact!.leftArm) === -Math.sign(oppositeContact!.leftArm) &&
      Math.sign(contact!.rightArm) === -Math.sign(oppositeContact!.rightArm);
    const finiteAndFlexed = observed.every((sample) =>
      [
        sample.leftThigh, sample.rightThigh, sample.leftArm, sample.rightArm,
        sample.leftElbow, sample.rightElbow,
      ].every(Number.isFinite) &&
      Math.abs(sample.leftElbow) >= 0.3 && Math.abs(sample.leftElbow) <= 1.6 &&
      Math.abs(sample.rightElbow) >= 0.3 && Math.abs(sample.rightElbow) <= 1.6
    );

    const passed =
      contralateralAtContact &&
      contralateralAtOppositeContact &&
      swappedHalfCycle &&
      finiteAndFlexed;

    results.push({
      id: "V",
      name: "Run gait arms counter-swing against both legs, swap at half-cycle, and keep elbows flexed/finite",
      passed,
      trace: observed.map((sample) =>
        `p=${sample.phase.toFixed(2)}: legs=${sample.leftThigh.toFixed(2)}/${sample.rightThigh.toFixed(2)} arms=${sample.leftArm.toFixed(2)}/${sample.rightArm.toFixed(2)} elbows=${sample.leftElbow.toFixed(2)}/${sample.rightElbow.toFixed(2)}`
      ),
      failureReason: passed
        ? null
        : `counterL=${contralateralAtContact}, counterR=${contralateralAtOppositeContact}, halfCycleSwap=${swappedHalfCycle}, finite/flexed=${finiteAndFlexed}`,
    });
  }

  return results;
}
