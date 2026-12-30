// Resolve ângulos do esqueleto a partir de alvos 3D reais da espada e do escudo.
import fs from "node:fs";
import { solveSkeleton, sword, shield, sub, dot, unit } from "./lib-skeleton.mjs";

const MODEL = "public/assets/characters/base/male/sb_humanoid_male_rebuilt_v4.glb";
const OUTPUT = "src/combat/CombatPoses.ts";
const force = process.argv.includes("--force");
if (!fs.existsSync(MODEL)) throw new Error("GLB humanoide não encontrado: " + MODEL);
if (!force && fs.existsSync(OUTPUT) && fs.readFileSync(OUTPUT, "utf8").includes("POSE_GENERATOR_REVISION = 3")) {
  process.exit(0);
}

const SIDE_IDLE = [[0.34, 0.78, 0.19], [0.28, 0, 0.96]];
const SIDE_CARRY = [[0.38, 0.80, 0.10], [0.78, -0.05, 0.62]];
const SHIELD_BACK = [[0.42, 0.86, -0.04], [0.85, 0, 0.52]];
const SHIELD_MID = [[0.36, 0.92, 0.22], [0.55, 0.05, 0.83]];
const SHIELD_FWD = [[0.32, 0.96, 0.30], [0.30, 0.08, 0.95]];
const SHIELD_HIGH = [[0.30, 1.18, 0.28], [0.35, 0.10, 0.93]];
const SHIELD_LOW = [[0.40, 0.74, 0.06], [0.82, -0.10, 0.56]];

// nome: [punho, direção da lâmina, centro do escudo, face do escudo, giro, inclinação, joelhos, passada, inclinação lateral]
const TARGETS = {
  idle: [[-0.30, 1.04, 0.24], [0.10, 0.70, 0.70], ...SIDE_IDLE, -0.12, 0.04, 0.05, 0, -0.02],
  ready: [[-0.30, 1.05, 0.26], [0.08, 0.68, 0.73], ...SIDE_IDLE, -0.14, 0.05, 0.07, 0.02, -0.02],
  carry: [[-0.36, 0.93, 0.06], [-0.08, -0.45, -0.89], ...SIDE_CARRY, 0, 0.09, 0, 0, 0],
  guard: [[-0.35, 1.04, 0.12], [0.02, 0.52, 0.85], [0.08, 1.22, 0.48], [0, 0, 1], -0.22, -0.10, 0.14, 0.05, 0.04],
  impact: [[-0.38, 1.02, 0.04], [-0.05, 0.62, 0.78], [0.10, 1.27, 0.30], [0, 0.16, 0.98], -0.42, -0.10, 0.32, 0.18, 0.08],
  parryWind: [[-0.36, 1.04, 0.10], [0, 0.50, 0.86], [-0.04, 1.54, 0.24], [-0.24, 0.14, 0.96], -0.28, -0.06, 0.14, 0.02, 0.05],
  parrySweep: [[-0.41, 0.99, -0.02], [-0.20, 0.40, 0.89], [0.10, 1.84, 0.18], [0.14, 0.22, 0.96], 0.06, 0.02, 0.10, 0.04, -0.05],
  broken: [[-0.46, 0.88, 0.04], [-0.42, -0.58, 0.69], [0.46, 0.94, 0.08], [0.98, 0, 0.18], 0, -0.24, 0.22, -0.15, -0.06],

  // Ataque leve 1: corte diagonal direito -> esquerdo com preparação do tronco e desaceleração contínua
  l1Wind: [[-0.47, 1.48, -0.06], [-0.38, 0.62, -0.68], ...SHIELD_FWD, -0.58, -0.02, 0.22, -0.09, -0.10],
  l1Mid: [[-0.26, 1.33, 0.46], [-0.58, 0.30, 0.75], ...SHIELD_MID, -0.14, 0.10, 0.26, 0.12, -0.03],
  l1Hit: [[0.02, 1.14, 0.54], [0.18, -0.06, 0.98], ...SHIELD_BACK, 0.28, 0.18, 0.29, 0.22, 0.07],
  l1End: [[0.24, 0.96, 0.32], [0.86, -0.34, 0.38], ...SHIELD_LOW, 0.56, 0.23, 0.28, 0.22, 0.10],
  l1Settle: [[0.16, 1.02, 0.34], [0.72, -0.18, 0.67], ...SIDE_CARRY, 0.40, 0.15, 0.20, 0.14, 0.05],

  // Ataque leve 2: corte reverso esquerdo -> direito com chicote de ombro e retorno fluido
  l2Wind: [[0.20, 1.36, 0.22], [0.76, 0.52, -0.38], ...SHIELD_LOW, 0.62, 0.06, 0.24, 0.16, 0.09],
  l2Mid: [[0, 1.30, 0.50], [0.56, 0.22, 0.80], ...SHIELD_MID, 0.18, 0.12, 0.26, 0.16, 0.02],
  l2Hit: [[-0.26, 1.16, 0.52], [-0.22, -0.02, 0.97], ...SHIELD_FWD, -0.24, 0.18, 0.28, 0.10, -0.06],
  l2End: [[-0.54, 0.98, 0.20], [-0.90, -0.28, 0.33], ...SHIELD_FWD, -0.54, 0.20, 0.27, 0.04, -0.10],
  l2Settle: [[-0.44, 1.03, 0.22], [-0.62, 0.12, 0.77], ...SIDE_IDLE, -0.34, 0.12, 0.18, 0.02, -0.05],

  // Ataque pesado: elevação plena de ombros/tórax e golpe descendente com peso corporal
  heavyHigh: [[-0.22, 1.72, -0.04], [0, 0.18, -0.98], ...SHIELD_HIGH, -0.38, -0.18, 0.24, -0.04, -0.08],
  heavyMid: [[-0.20, 1.60, 0.40], [0.02, 0.94, 0.34], ...SHIELD_MID, -0.10, 0.06, 0.26, 0.14, -0.02],
  heavyHit: [[-0.10, 1.08, 0.56], [0.06, -0.18, 0.98], ...SHIELD_BACK, 0.18, 0.40, 0.36, 0.26, 0.06],
  heavyEnd: [[-0.08, 0.84, 0.42], [0.12, -0.72, 0.68], ...SHIELD_LOW, 0.24, 0.48, 0.40, 0.26, 0.08],
  heavySettle: [[-0.16, 0.94, 0.36], [0.10, -0.42, 0.90], ...SIDE_CARRY, 0.12, 0.32, 0.28, 0.16, 0.04],

  // Riposte crítico: recolhimento firme e estocada profunda com avanço completo
  draw: [[-0.38, 1.12, -0.12], [0.08, 0.04, 0.99], ...SHIELD_FWD, -0.58, 0.06, 0.26, 0.10, -0.07],
  thrust: [[-0.10, 1.20, 0.64], [0.06, 0, 1], ...SHIELD_BACK, 0.38, 0.26, 0.36, 0.32, 0.07],
};

const LIMITS = {
  clavicle_r: [[0, 0], [-0.26, 0.28], [-0.24, 0.12]],
  upperarm_r: [[-3.1, 0.95], [-1.6, 1.6], [-1.85, 0.35]],
  lowerarm_r: [[-2.35, -0.06], [-1.2, 1.2]],
  hand_r: [[-0.95, 1.6], [-1.2, 1.2], [-0.85, 0.85]],
  clavicle_l: [[0, 0], [-0.28, 0.26], [-0.12, 0.24]],
  upperarm_l: [[-3.1, 0.95], [-1.6, 1.6], [-0.35, 1.85]],
  lowerarm_l: [[-2.35, -0.06], [-1.3, 1.3]],
  hand_l: [[-0.95, 0.95], [-1.2, 1.2], [-0.85, 0.85]],
};
const footY = (get) => Math.min(get("foot_l").pos[1], get("foot_r").pos[1]);
const restFoot = footY(solveSkeleton({}));

function body(twist, lean, knees, stride, sideTilt = 0) {
  const pose = {};
  // Distribui inclinação frontal, rotação axial e inclinação lateral pela pelve, lombar e tórax.
  pose.spine_01 = [lean * 0.22, twist * 0.18, sideTilt * 0.25];
  pose.spine_02 = [lean * 0.34, twist * 0.28, sideTilt * 0.38];
  pose.spine_03 = [lean * 0.44, twist * 0.40, sideTilt * 0.37];
  pose.pelvis = [lean * 0.08, twist * 0.14, -sideTilt * 0.28];
  pose.neck = [-lean * 0.42, -twist * 0.48, -sideTilt * 0.45];
  pose.head = [-lean * 0.28, -twist * 0.38, -sideTilt * 0.35];
  for (const [side, step] of [["l", -stride], ["r", stride]]) {
    const thigh = -knees + step;
    pose["thigh_" + side] = [thigh, -twist * 0.12, 0];
    pose["calf_" + side] = [2 * knees, 0, 0];
    pose["foot_" + side] = [-(thigh + 2 * knees), 0, 0];
  }
  pose.pelvisY = [restFoot - footY(solveSkeleton(pose)), 0, 0];
  return pose;
}

let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function solveArm(pose, side, target, aim, previous) {
  const bones = ["clavicle_" + side, "upperarm_" + side, "lowerarm_" + side, "hand_" + side];
  const vars = bones.flatMap((bone) =>
    LIMITS[bone]
      .map((range, axis) => ({
        bone,
        axis,
        range,
        reg: bone.startsWith("clavicle") ? 0.28 : bone.startsWith("hand") ? 0.06 : 0.01,
      }))
      .filter((v) => v.range[1] > v.range[0])
  );
  for (const bone of bones) pose[bone] = [0, 0, 0];
  const cost = (x) => {
    vars.forEach((v, i) => (pose[v.bone][v.axis] = x[i]));
    const get = solveSkeleton(pose);
    const now = side === "r" ? sword(get) : shield(get);
    const offset = sub(side === "r" ? now.grip : now.center, target);
    const face = side === "r" ? now.dir : now.normal;
    return 42 * dot(offset, offset) + 5.5 * (1 - dot(face, unit(aim))) +
      x.reduce((sum, value, i) => sum + vars[i].reg * value * value +
        (previous ? 0.015 * (value - previous[i]) ** 2 : 0), 0);
  };
  let best = null, bestCost = Infinity;
  for (let start = 0; start < 14; start++) {
    const x = start === 0 && previous ? [...previous] :
      vars.map((v) => v.range[0] + random() * (v.range[1] - v.range[0]));
    let current = cost(x);
    for (let step = 0.6; step > 0.005; step *= 0.8) {
      for (let pass = 0; pass < 3; pass++) vars.forEach((v, i) => {
        for (const direction of [step, -step]) {
          const old = x[i];
          x[i] = Math.min(v.range[1], Math.max(v.range[0], old + direction));
          const next = cost(x);
          if (next < current) current = next;
          else x[i] = old;
        }
      });
    }
    if (current < bestCost) [best, bestCost] = [x, current];
  }
  cost(best);
  return best;
}

const poses = {};
let right = null, left = null;
for (const [name, [grip, blade, center, normal, ...torso]] of Object.entries(TARGETS)) {
  const pose = body(...torso);
  right = solveArm(pose, "r", grip, blade, right);
  left = solveArm(pose, "l", center, normal, left);
  poses[name] = Object.fromEntries(Object.entries(pose).map(([bone, value]) =>
    [bone, value.map((number) => +number.toFixed(3))]));
}
fs.mkdirSync("src/combat", { recursive: true });
fs.writeFileSync(OUTPUT,
  "// Gerado por scripts/generate-combat-poses.mjs. Não editar à mão.\n" +
  "export const POSE_GENERATOR_REVISION = 3;\n" +
  "export const POSES: Record<string, Record<string, number[]>> = " + JSON.stringify(poses) + ";\n");
