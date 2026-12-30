import type { CombatStateMachine } from "./CombatStateMachine";
import type { TrailStyle } from "./TrailBuffer";

export type PoseSet = Record<string, Record<string, number[]>>;
export interface Gait { walk: number; run: number; sprint: number; phase: number; speed: number; lookYaw: number }
export const STILL: Gait = { walk: 0, run: 0, sprint: 0, phase: 0, speed: 0, lookYaw: 0 };
type Keys = readonly (readonly [number, string])[];

/** Timeline em segundos: preparação, aceleração, corte, impacto e desaceleração contínua. */
export const CLIPS: Record<string, Keys> = {
  LightAttack: [[0, "ready"], [0.12, "l1Wind"], [0.20, "l1Mid"], [0.26, "l1Hit"], [0.37, "l1End"], [0.5, "l1Settle"]],
  LightAttack2: [[0, "l1End"], [0.11, "l2Wind"], [0.19, "l2Mid"], [0.26, "l2Hit"], [0.37, "l2End"], [0.5, "l2Settle"]],
  HeavyCharge: [[0, "ready"], [0.38, "heavyMid"], [0.85, "heavyHigh"]],
  HeavyAttack: [[0, "heavyHigh"], [0.10, "heavyMid"], [0.21, "heavyHit"], [0.35, "heavyEnd"], [0.55, "heavySettle"]],
  Recovery: [[0, "idle"]],
  BlockStart: [[0, "guard"]], Blocking: [[0, "guard"]], BlockImpact: [[0, "impact"], [0.25, "guard"]],
  ParryStart: [[0, "ready"], [0.12, "parryWind"]],
  ParryActive: [[0, "parryWind"], [0.1, "parrySweep"]],
  ParrySuccess: [[0, "parrySweep"], [0.22, "parrySweep"], [0.5, "ready"]],
  ParryFailure: [[0, "parrySweep"], [0.18, "broken"], [0.45, "ready"]],
  GuardBroken: [[0, "broken"]],
  CriticalRiposte: [[0, "ready"], [0.38, "draw"], [0.47, "draw"], [0.59, "thrust"], [0.88, "thrust"], [1.3, "ready"]],
};

const TRAILS: Record<string, [number, number, TrailStyle]> = {
  LightAttack: [0.13, 0.42, "light"],
  LightAttack2: [0.12, 0.42, "light"],
  HeavyAttack: [0.04, 0.42, "heavy"],
  CriticalRiposte: [0.47, 0.74, "critical"],
};

const LEGS = /^(thigh|calf|foot|pelvis)/;
const ARM_BONES = /^(clavicle|upperarm|lowerarm|hand)_[lr]$/;
const LOCOMOTION_OWNED_ARM_STATES: ReadonlySet<string> = new Set(["CombatIdle", "Recovery"]);

function wrapAngle(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  if (rad > Math.PI || rad < -Math.PI) return Math.atan2(Math.sin(rad), Math.cos(rad));
  return rad;
}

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
      (2 * u3 - 3 * u2 + 1) * value(i, axis) + (u3 - 2 * u2 + u) * span * slope(i, axis) +
      (-2 * u3 + 3 * u2) * value(i + 1, axis) + (u3 - u2) * span * slope(i + 1, axis));
  }
  return out;
}

/** Camada procedural de combate; as rotações são combinadas com a locomoção existente. */
export class CombatAnimator {
  public readonly overlay: Record<string, number[]> = {};
  public trail: TrailStyle | null = null;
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
      if (moving) {
        for (const bone of Object.keys(target)) {
          if (LEGS.test(bone)) delete target[bone];
        }

        // A pose "carry" é uma pose absoluta de equipamento, não um ciclo de corrida.
        // Enquanto o combate está neutro/recuperando, ela não pode substituir o balanço
        // contralateral dos braços calculado pela CharacterProceduralAnimationLibrary.
        // Guarda, ataques, parry e riposte continuam com autoridade sobre os braços.
        if (LOCOMOTION_OWNED_ARM_STATES.has(state)) {
          for (const bone of Object.keys(target)) {
            if (ARM_BONES.test(bone)) delete target[bone];
          }
        }
      }
    }

    const attack = state.includes("Attack") || state.startsWith("Parry") || state === "CriticalRiposte";
    const blendDuration = attack ? 0.08 : state === "Recovery" ? 0.20 : 0.22;
    const linear = Math.min(1, this.elapsed / blendDuration);
    const blend = linear * linear * (3 - 2 * linear);
    for (const bone of new Set([...Object.keys(this.overlay), ...Object.keys(target)])) {
      const to = target[bone];
      const old = this.from[bone];
      const fromWeight = old?.[3] ?? 0;
      const value = (this.overlay[bone] ??= [0, 0, 0, 0]);
      for (let axis = 0; axis < 3; axis++) {
        const start = fromWeight > 0.001 ? old![axis]! : (to?.[axis] ?? 0);
        const dest = to?.[axis] ?? start;
        value[axis] = start + wrapAngle(dest - start) * blend;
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
      const charge = combat.chargeLevel;
      const breath = Math.sin(this.clock * 2.4);
      // Tensão progressiva do tronco, ombros e braço da espada conforme a carga sobe.
      bump("spine_01", 1, -0.025 * charge);
      bump("spine_02", 1, -0.045 * charge);
      bump("spine_03", 1, -0.075 * charge);
      bump("spine_02", 0, -0.02 * charge + breath * 0.008);
      bump("spine_03", 0, -0.03 * charge + breath * 0.012);
      bump("clavicle_r", 2, -0.035 * charge);
      bump("clavicle_r", 1, -0.04 * charge);
      bump("upperarm_r", 0, -0.045 * charge);
      if (charge >= 1) {
        const tremor = Math.sin(this.clock * (charge === 2 ? 40 : 28)) * (charge === 2 ? 0.014 : 0.006);
        bump("spine_03", 2, tremor);
        bump("clavicle_r", 2, tremor * 0.9);
        bump("hand_r", 2, tremor * 1.4);
      }
      return;
    }

    if (combat.busy) {
      // Micro-dinâmica de acompanhamento de punho e clavícula durante golpes ativos.
      if (combat.state === "LightAttack" || combat.state === "LightAttack2" || combat.state === "HeavyAttack") {
        const snap = Math.sin(Math.min(1, combat.time / 0.34) * Math.PI);
        const dir = combat.state === "LightAttack2" ? -1 : 1;
        bump("clavicle_r", 1, dir * snap * 0.055);
        bump("clavicle_l", 1, -dir * snap * 0.035);
        bump("hand_r", 0, snap * 0.06);
      }
      return;
    }

    const breath = Math.sin(this.clock * 1.65);
    const breathChest = Math.sin(this.clock * 1.65 - 0.45);
    const drift = Math.sin(this.clock * 0.71);

    // Respiração distribuída pela caixa torácica e clavículas com atraso orgânico.
    bump("spine_01", 0, breath * 0.007);
    bump("spine_02", 0, breath * 0.015);
    bump("spine_03", 0, breathChest * 0.024);
    bump("spine_01", 2, drift * 0.011);
    bump("spine_02", 2, drift * 0.015);
    bump("spine_03", 2, drift * 0.019);
    bump("clavicle_r", 2, -breathChest * 0.014);
    bump("clavicle_l", 2, breathChest * 0.014);
    bump("upperarm_r", 2, -breathChest * 0.020);
    bump("upperarm_l", 2, breathChest * 0.016);
    bump("lowerarm_r", 0, drift * 0.032 - breathChest * 0.014);
    bump("hand_r", 2, Math.sin(this.clock * 1.13) * 0.026);
    bump("neck", 1, gait.lookYaw * 0.42);
    bump("head", 1, gait.lookYaw * 0.58);

    if (!moving) return;

    // Fase real da locomoção: phase=0 corresponde ao contato do pé esquerdo à frente.
    // Assim, em phase=0 o braço direito e ombro direito avançam (-cos = -1 em rx, +cos = +1 em ry),
    // enquanto o braço esquerdo e ombro esquerdo recuam em contrafase natural.
    const step = gait.phase * Math.PI * 2;
    const strideCos = Math.cos(step);
    const strideLag = Math.cos(step - 0.32);
    const elbowLag = Math.cos(step - 0.58);
    const wristLag = Math.cos(step - 0.95);
    const impactDouble = Math.cos(step * 2);
    const lateralStep = Math.sin(step);

    const walkAmp = gait.walk;
    const runAmp = gait.run;
    const sprintAmp = gait.sprint;
    const torsoAmp = walkAmp * 0.16 + runAmp * 0.28 + sprintAmp * 0.42;
    const armAmp = walkAmp * 0.30 + runAmp * 0.48 + sprintAmp * 0.64;
    const blocking = combat.state === "Blocking" || combat.state === "BlockStart";
    const torsoScale = blocking ? 0.42 : 1.0;

    // Contrarrotação humana da caixa torácica (quadril lidera, tórax contrarroda, cabeça estabiliza).
    bump("spine_01", 1, strideCos * torsoAmp * 0.12 * torsoScale);
    bump("spine_02", 1, strideLag * torsoAmp * 0.24 * torsoScale);
    bump("spine_03", 1, strideLag * torsoAmp * 0.34 * torsoScale);

    // Oscilação frontal S-curve acompanhando transferência de peso entre os pés.
    bump("spine_01", 2, lateralStep * torsoAmp * 0.10 * torsoScale);
    bump("spine_02", 2, lateralStep * torsoAmp * 0.15 * torsoScale);
    bump("spine_03", 2, lateralStep * torsoAmp * 0.18 * torsoScale);

    // Inclinação progressiva para frente em corrida/sprint + amortecimento de impacto por passo.
    const runLean = (runAmp * 0.14 + sprintAmp * 0.28) * torsoScale;
    bump("spine_01", 0, runLean * 0.30 + impactDouble * torsoAmp * 0.045 * torsoScale);
    bump("spine_02", 0, runLean * 0.38 + impactDouble * torsoAmp * 0.065 * torsoScale);
    bump("spine_03", 0, runLean * 0.32 + impactDouble * torsoAmp * 0.080 * torsoScale);

    // Pescoço e cabeça estabilizam o olhar no horizonte.
    bump("neck", 1, -strideLag * torsoAmp * 0.28 * torsoScale);
    bump("head", 1, -strideLag * torsoAmp * 0.24 * torsoScale);
    bump("neck", 0, -runLean * 0.42);
    bump("head", 0, -runLean * 0.46);

    if (blocking) {
      // Na guarda ativa, o escudo permanece firme à frente com leve amortecimento de clavícula.
      bump("clavicle_l", 2, impactDouble * torsoAmp * 0.03);
      bump("clavicle_r", 2, -impactDouble * torsoAmp * 0.04);
      return;
    }

    // Clavículas protraem/retraem e amortecem verticalmente em sincronia real com o balanço dos braços.
    bump("clavicle_r", 1, strideCos * armAmp * 0.22);
    bump("clavicle_r", 2, -strideCos * armAmp * 0.09 - impactDouble * torsoAmp * 0.055);
    bump("clavicle_l", 1, strideCos * armAmp * 0.18);
    bump("clavicle_l", 2, -strideCos * armAmp * 0.08 + impactDouble * torsoAmp * 0.050);

    // Braço direito (espada): vai para frente (-rx) e para trás (+rx) acompanhando a passada,
    // com flexão atrasada do cotovelo e inércia realista do punho pelo peso da lâmina.
    bump("upperarm_r", 0, -strideCos * armAmp - runLean * 0.55);
    bump("upperarm_r", 1, strideCos * armAmp * 0.18);
    bump("upperarm_r", 2, Math.max(0, strideCos) * armAmp * 0.08);
    bump("lowerarm_r", 0, -elbowLag * armAmp * 0.58 - (runAmp * 0.22 + sprintAmp * 0.36));
    bump("hand_r", 0, -wristLag * armAmp * 0.34);
    bump("hand_r", 2, strideCos * armAmp * 0.10);

    // Braço esquerdo (escudo): contrabalanço natural em oposição ao braço da espada.
    bump("upperarm_l", 0, strideCos * armAmp * 0.78 - runLean * 0.45);
    bump("upperarm_l", 1, strideCos * armAmp * 0.16);
    bump("upperarm_l", 2, -Math.max(0, -strideCos) * armAmp * 0.07);
    bump("lowerarm_l", 0, elbowLag * armAmp * 0.42 - (runAmp * 0.16 + sprintAmp * 0.26));
    bump("hand_l", 0, wristLag * armAmp * 0.18);
  }
}
