import { SWORD, type CombatStateMachine } from "./CombatStateMachine";

type Rotation = readonly [number, number, number];
type Pose = Readonly<Record<string, Rotation>>;

const READY: Pose = {
  upperarm_r: [-0.2, 0, -0.15], lowerarm_r: [-0.5, 0, 0], hand_r: [0, 0, 0],
  upperarm_l: [-0.2, 0, 0.15], lowerarm_l: [-0.5, -0.4, 0],
};
const GUARD: Pose = { ...READY, upperarm_l: [-0.6, -0.7, 0], lowerarm_l: [-1.0, -0.8, 0], spine_03: [0.08, -0.15, 0] };
const IMPACT: Pose = { ...GUARD, upperarm_l: [-0.35, -0.7, 0], spine_02: [-0.15, 0, 0] };
const SWEEP: Pose = { ...GUARD, upperarm_l: [-1.1, 0.5, 0], lowerarm_l: [-0.6, -0.4, 0], spine_03: [0, 0.35, 0] };
const OPEN: Pose = { ...READY, upperarm_l: [-0.3, 0.3, 0.9], upperarm_r: [0.1, 0, -0.6], spine_02: [-0.2, 0, 0] };
const WINDUP: Pose = { ...READY, upperarm_r: [-1.4, -1.4, 0], lowerarm_r: [-0.4, 0, 0], spine_02: [0, -0.3, 0], spine_03: [0, -0.35, 0] };
const SLASH: Pose = { ...READY, upperarm_r: [-1.3, 0.8, 0], lowerarm_r: [-0.2, 0, 0], hand_r: [0.3, 0, 0], spine_02: [0.05, 0.3, 0], spine_03: [0, 0.35, 0] };
const OVERHEAD: Pose = { ...READY, upperarm_r: [-2.9, 0, -0.2], lowerarm_r: [-0.3, 0, 0], spine_02: [-0.15, -0.15, 0], spine_03: [-0.15, -0.15, 0] };
const CHOP: Pose = { ...READY, upperarm_r: [-0.5, 0.1, 0], lowerarm_r: [-0.2, 0, 0], hand_r: [1.0, 0, 0], spine_02: [0.3, 0.1, 0], spine_03: [0.2, 0.1, 0] };
const PARRY_WINDUP: Pose = {
  ...READY, upperarm_l: [-0.3, -1.0, 0], lowerarm_l: [-1.2, -0.6, 0],
  spine_02: [0.1, -0.2, 0], spine_03: [0, -0.3, 0],
};
const PARRY_SWEEP: Pose = {
  ...READY, upperarm_l: [-1.3, 0.7, 0], lowerarm_l: [-0.5, -0.3, 0],
  spine_02: [0, 0.25, 0], spine_03: [0.1, 0.35, 0],
  thigh_l: [-0.2, 0, 0], calf_l: [0.2, 0, 0],
};
const LEGS: Pose = {
  thigh_l: [-0.55, 0, 0], calf_l: [0.6, 0, 0], thigh_r: [0.3, 0, 0], calf_r: [0.15, 0, 0],
};
const DRAW: Pose = {
  ...READY, upperarm_r: [0.5, 0, -0.2], lowerarm_r: [-1.6, 0, 0], hand_r: [1.1, 0, 0],
  spine_02: [0, -0.35, 0], spine_03: [0, -0.3, 0],
};
const THRUST: Pose = {
  ...READY, ...LEGS, upperarm_r: [-1.35, 0.1, 0], lowerarm_r: [-0.1, 0, 0], hand_r: [1.45, 0, 0],
  spine_02: [0.25, 0.25, 0], spine_03: [0.15, 0.25, 0],
};

function poseFor(combat: CombatStateMachine): Pose {
  switch (combat.state) {
    case "LightAttack": return combat.time < SWORD.light.hit[0]! ? WINDUP : SLASH;
    case "HeavyCharge": return OVERHEAD;
    case "HeavyAttack": return combat.time < SWORD.heavy.hit[0]! ? OVERHEAD : CHOP;
    case "BlockStart": case "Blocking": return GUARD;
    case "ParryStart": return PARRY_WINDUP;
    case "CriticalRiposte": return combat.time < 0.45 ? DRAW : combat.time < 0.95 ? THRUST : READY;
    case "BlockImpact": return IMPACT;
    case "ParryActive": return PARRY_SWEEP;
    case "ParrySuccess": return combat.time < 0.25 ? PARRY_SWEEP : READY;
    case "ParryFailure": case "GuardBroken": return OPEN;
    default: return READY;
  }
}

export class CombatAnimator {
  public readonly overlay: Record<string, number[]> = {};
  public update(dt: number, combat: CombatStateMachine, armed: boolean): void {
    const pose: Pose = armed ? poseFor(combat) : {};
    const alpha = 1 - Math.exp(-dt * (combat.state === "HeavyCharge" ? 6 : 22));
    for (const bone of new Set([...Object.keys(this.overlay), ...Object.keys(pose)])) {
      const target = pose[bone];
      const value = (this.overlay[bone] ??= [0, 0, 0, 0]);
      if (target) for (let i = 0; i < 3; i++) value[i]! += (target[i]! - value[i]!) * alpha;
      value[3]! += ((target ? 1 : 0) - value[3]!) * alpha;
    }
  }
}
