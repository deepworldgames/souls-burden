import type { CombatStateMachine } from "./CombatStateMachine";

export type PoseSet = Record<string, Record<string, number[]>>;
export interface Gait { walk: number; run: number; sprint: number; phase: number; speed: number; lookYaw: number }
export const STILL: Gait = { walk: 0, run: 0, sprint: 0, phase: 0, speed: 0, lookYaw: 0 };
type Keys = readonly (readonly [number, string])[];

/** Timeline em segundos: preparação, corte, impacto e acompanhamento. */
export const CLIPS: Record<string, Keys> = {
  LightAttack: [[0,"ready"], [0.13,"l1Wind"], [0.21,"l1Mid"], [0.27,"l1Hit"], [0.37,"l1End"], [0.5,"l1End"]],
  LightAttack2: [[0,"l1End"], [0.12,"l2Wind"], [0.2,"l2Mid"], [0.27,"l2Hit"], [0.37,"l2End"], [0.5,"l2End"]],
  HeavyCharge: [[0,"ready"], [0.4,"heavyMid"], [0.9,"heavyHigh"]],
  HeavyAttack: [[0,"heavyHigh"], [0.1,"heavyMid"], [0.22,"heavyHit"], [0.34,"heavyEnd"], [0.55,"heavyEnd"]],
  Recovery: [[0,"idle"]],
  BlockStart: [[0,"guard"]], Blocking: [[0,"guard"]], BlockImpact: [[0,"impact"], [0.25,"guard"]],
  ParryStart: [[0,"ready"], [0.12,"parryWind"]],
  ParryActive: [[0,"parryWind"], [0.1,"parrySweep"]],
  ParrySuccess: [[0,"parrySweep"], [0.22,"parrySweep"], [0.5,"ready"]],
  ParryFailure: [[0,"parrySweep"], [0.18,"broken"], [0.45,"ready"]],
  GuardBroken: [[0,"broken"]],
  CriticalRiposte: [[0,"ready"], [0.4,"draw"], [0.48,"draw"], [0.6,"thrust"], [0.9,"thrust"], [1.3,"ready"]],
};
const TRAILS: Record<string, [number, number, "light" | "heavy"]> = {
  LightAttack: [0.15, 0.4, "light"], LightAttack2: [0.14, 0.4, "light"],
  HeavyAttack: [0.04, 0.36, "heavy"], CriticalRiposte: [0.49, 0.66, "light"],
};
const LEGS = /^(thigh|calf|foot|pelvis)/;

/** Interpolação Hermite para transições de velocidade contínua entre poses. */
export function sampleClip(poses: PoseSet, keys: Keys, time: number): Record<string, number[]> {
  let i = 0;
  while (i < keys.length - 2 && time >= keys[i + 1]![0]) i++;
  const k = (n: number) => keys[Math.max(0, Math.min(keys.length - 1, n))]!;
  const [t0] = k(i), [t1] = k(i + 1), span = t1 - t0;
  const u = span > 0 ? Math.max(0, Math.min(1, (time - t0) / span)) : 0;
  const u2 = u * u, u3 = u2 * u, out: Record<string, number[]> = {};
  for (const bone of Object.keys(poses[k(i)[1]]!)) {
    const value = (n: number, axis: number) => poses[k(n)[1]]![bone]![axis]!;
    const slope = (n: number, axis: number) =>
      n <= 0 || n >= keys.length - 1 ? 0 : (value(n + 1, axis) - value(n - 1, axis)) / (k(n + 1)[0] - k(n - 1)[0]);
    out[bone] = [0, 1, 2].map((axis) =>
      (2*u3 - 3*u2 + 1) * value(i, axis) + (u3 - 2*u2 + u) * span * slope(i, axis) +
      (-2*u3 + 3*u2) * value(i + 1, axis) + (u3 - u2) * span * slope(i + 1, axis));
  }
  return out;
}

/** Camada procedural de combate; as rotações são combinadas com a locomoção existente. */
export class CombatAnimator {
  public readonly overlay: Record<string, number[]> = {};
  public trail: "light" | "heavy" | null = null;
  private from: Record<string, number[]> = {};
  private key = "";
  private elapsed = 0;
  private clock = 0;
  private readonly poses: PoseSet;

  constructor(poses: PoseSet) {
    this.poses = poses;
  }

  public update(dt: number, combat: CombatStateMachine, armed: boolean, gait: Gait = STILL): void {
    const { state, time } = combat;
    const moving = gait.speed > 0.25;
    const sprinting = gait.sprint > 0.5;
    this.clock += dt;
    this.elapsed += dt;
    const key = String(armed) + ":" + state + ":" + String(moving) + ":" + String(sprinting);
    if (key !== this.key) {
      this.key = key;
      this.elapsed = 0;
      this.from = Object.fromEntries(Object.entries(this.overlay).map(([bone, value]) => [bone, [...value]]));
    }
    const window = TRAILS[state];
    this.trail = armed && window && time >= window[0] && time <= window[1] ? window[2] : null;

    let target: Record<string, number[]> = {};
    if (armed) {
      const clip = CLIPS[state];
      target = sampleClip(this.poses, clip ?? [[0, moving || sprinting ? "carry" : "idle"]], time);
      this.addLife(target, combat, gait, moving);
      // As pernas permanecem sob controle do sistema de locomoção para evitar deslizamento dos pés.
      if (moving) for (const bone of Object.keys(target)) if (LEGS.test(bone)) delete target[bone];
    }

    const attack = state.includes("Attack") || state.startsWith("Parry");
    const linear = Math.min(1, this.elapsed / (attack ? 0.09 : 0.22));
    const blend = linear * linear * (3 - 2 * linear);
    for (const bone of new Set([...Object.keys(this.overlay), ...Object.keys(target)])) {
      const to = target[bone];
      const old = this.from[bone];
      const fromWeight = old?.[3] ?? 0;
      const value = (this.overlay[bone] ??= [0, 0, 0, 0]);
      for (let axis = 0; axis < 3; axis++) {
        const start = fromWeight > 0.001 ? old![axis]! : (to?.[axis] ?? 0);
        value[axis] = start + ((to?.[axis] ?? start) - start) * blend;
      }
      value[3] = fromWeight + ((to ? 1 : 0) - fromWeight) * blend;
    }
  }

  private addLife(pose: Record<string, number[]>, combat: CombatStateMachine, gait: Gait, moving: boolean): void {
    const bump = (bone: string, axis: number, amount: number) => {
      const value = pose[bone];
      if (value) value[axis]! += amount;
    };
    if (combat.state === "HeavyCharge") {
      bump("spine_03", 1, -0.07 * combat.chargeLevel);
      if (combat.chargeLevel === 2) bump("spine_03", 2, Math.sin(this.clock * 38) * 0.012);
      return;
    }
    if (combat.busy) return;
    const breath = Math.sin(this.clock * 1.7), drift = Math.sin(this.clock * 0.73);
    // Respiração distribuída pela caixa torácica, com atraso sutil entre abdômen e peito.
    bump("spine_01", 0, breath * 0.006);
    bump("spine_02", 0, breath * 0.014);
    bump("spine_03", 0, breath * 0.022);
    bump("spine_01", 2, drift * 0.010);
    bump("spine_02", 2, drift * 0.014);
    bump("spine_03", 2, drift * 0.018);
    bump("upperarm_r", 2, -breath * 0.022);
    bump("upperarm_l", 2, breath * 0.015);
    bump("lowerarm_r", 0, drift * 0.035);
    bump("hand_r", 2, Math.sin(this.clock * 1.13) * 0.025);
    bump("neck", 1, gait.lookYaw * 0.4);
    bump("head", 1, gait.lookYaw * 0.6);
    if (!moving) return;
    const swing = gait.walk * 0.09 + gait.run * 0.18 + gait.sprint * 0.3;
    const step = gait.phase * Math.PI * 2;
    const blocking = combat.state === "Blocking";
    const torsoScale = blocking ? 0.42 : 1;

    // Mesmo com o escudo erguido, a caixa torácica acompanha a passada:
    // o quadril lidera, o peito contrarroda e a cabeça estabiliza o olhar.
    // A amplitude é reduzida na guarda para não deslocar a mão do escudo.
    bump("spine_01", 1, -Math.sin(step) * swing * 0.08 * torsoScale);
    bump("spine_02", 1, Math.sin(step) * swing * 0.18 * torsoScale);
    bump("spine_03", 1, Math.sin(step) * swing * 0.26 * torsoScale);
    bump("spine_01", 2, Math.cos(step) * swing * 0.08 * torsoScale);
    bump("spine_02", 2, Math.cos(step) * swing * 0.13 * torsoScale);
    bump("spine_03", 2, Math.cos(step) * swing * 0.16 * torsoScale);
    bump("spine_02", 0, Math.cos(step * 2) * swing * 0.045 * torsoScale);
    bump("spine_03", 0, Math.cos(step * 2) * swing * 0.06 * torsoScale);
    bump("neck", 1, -Math.sin(step) * swing * 0.20 * torsoScale);
    bump("head", 1, -Math.sin(step) * swing * 0.12 * torsoScale);

    if (blocking) return;
    // Braços e mãos acompanham a passada apenas fora da guarda ativa.
    bump("upperarm_r", 0, Math.sin(step) * swing);
    bump("lowerarm_r", 0, Math.sin(step - 0.7) * swing * 0.6);
    bump("hand_r", 0, Math.sin(step - 1.3) * swing * 0.4);
    bump("upperarm_l", 0, -Math.sin(step) * swing * 0.45);
    bump("lowerarm_l", 0, -Math.sin(step - 0.7) * swing * 0.25);
  }
}
