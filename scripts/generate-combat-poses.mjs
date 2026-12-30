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

const SIDE = [[0.38,0.76,0.15], [0.8,0,0.6]];
// nome: [punho, direção da lâmina, centro do escudo, face do escudo, giro, inclinação, joelhos, passada]
const TARGETS = {
  idle: [[-0.3,1.05,0.25],[0.1,0.7,0.7], [0.34,0.76,0.18],[0.25,0,0.97], -0.12,0.04,0.04,0],
  ready: [[-0.3,1.05,0.25],[0.1,0.7,0.7], [0.34,0.76,0.18],[0.25,0,0.97], -0.12,0.04,0.04,0],
  carry: [[-0.38,0.98,0.05],[-0.1,-0.35,-0.93], ...SIDE, 0,0.10,0,0],
  guard: [[-0.36,1.05,0.1],[0,0.5,0.85], [0.08,1.22,0.48],[0,0,1], -0.22,-0.11,0.12,0.04],
  impact: [[-0.38,1.05,0.05],[0,0.6,0.8], [0.1,1.28,0.3],[0,0.15,1], -0.4,-0.08,0.32,0.18],
  parryWind: [[-0.36,1.05,0.1],[0,0.5,0.85], [-0.04,1.58,0.22],[-0.25,0.15,0.95], -0.28,-0.06,0.12,0.02],
  parrySweep: [[-0.4,1.0,0.0],[-0.2,0.4,0.9], [0.08,1.88,0.16],[0.1,0.2,0.97], 0.04,0.02,0.08,0.02],
  broken: [[-0.45,0.9,0.05],[-0.4,-0.6,0.6], [0.45,0.95,0.1],[1,0,0], 0,-0.25,0.2,-0.15],
  l1Wind: [[-0.45,1.5,0],[-0.35,0.65,-0.65], ...SIDE, -0.55,0,0.2,-0.08],
  l1Mid: [[-0.25,1.35,0.45],[-0.6,0.35,0.7], ...SIDE, -0.15,0.08,0.24,0.1],
  l1Hit: [[0,1.15,0.52],[0.15,-0.05,1], ...SIDE, 0.25,0.16,0.28,0.2],
  l1End: [[0.2,0.95,0.3],[0.85,-0.4,0.3], ...SIDE, 0.55,0.22,0.26,0.2],
  l2Wind: [[0.18,1.38,0.2],[0.75,0.55,-0.35], ...SIDE, 0.6,0.05,0.22,0.15],
  l2Mid: [[0,1.32,0.48],[0.55,0.25,0.8], ...SIDE, 0.2,0.1,0.25,0.15],
  l2Hit: [[-0.25,1.18,0.5],[-0.2,0,0.98], ...SIDE, -0.2,0.16,0.28,0.1],
  l2End: [[-0.52,1.0,0.2],[-0.9,-0.3,0.3], ...SIDE, -0.5,0.18,0.26,0.05],
  heavyHigh: [[-0.22,1.72,-0.02],[0,0.15,-1], [0.3,1.2,0.3],[0.3,0,0.95], -0.35,-0.18,0.24,0],
  heavyMid: [[-0.2,1.62,0.38],[0,0.95,0.3], ...SIDE, -0.1,0.05,0.25,0.12],
  heavyHit: [[-0.12,1.1,0.55],[0.05,-0.15,1], ...SIDE, 0.15,0.4,0.35,0.25],
  heavyEnd: [[-0.1,0.85,0.4],[0.1,-0.7,0.7], ...SIDE, 0.2,0.5,0.4,0.25],
  draw: [[-0.36,1.12,-0.1],[0.1,0.05,1], ...SIDE, -0.55,0.08,0.25,0.1],
  thrust: [[-0.12,1.2,0.62],[0.08,0,1], ...SIDE, 0.35,0.25,0.35,0.3],
};
const LIMITS = {
  upperarm_r: [[-3.1,0.9],[-1.6,1.6],[-1.8,0.35]], lowerarm_r: [[-2.3,0],[-1.2,1.2]], hand_r: [[-0.9,1.6],[-1.2,1.2],[-0.8,0.8]],
  upperarm_l: [[-3.1,0.9],[-1.6,1.6],[-0.35,1.8]], lowerarm_l: [[-2.3,0],[-1.3,1.3]], hand_l: [[-0.9,0.9],[-1.2,1.2],[-0.8,0.8]],
};
const footY = (get) => Math.min(get("foot_l").pos[1], get("foot_r").pos[1]);
const restFoot = footY(solveSkeleton({}));

function body(twist, lean, knees, stride) {
  const pose = {};
  // Distribui a inclinação e a rotação pela lombar, tórax e caixa torácica,
  // evitando que o tronco inteiro funcione como uma peça rígida.
  pose.spine_01 = [lean * 0.22, twist * 0.18, 0];
  pose.spine_02 = [lean * 0.34, twist * 0.28, 0];
  pose.spine_03 = [lean * 0.44, twist * 0.40, 0];
  pose.pelvis = [lean * 0.08, twist * 0.14, 0];
  pose.neck = [-lean * 0.42, -twist * 0.48, 0];
  pose.head = [-lean * 0.28, -twist * 0.38, 0];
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
  const bones = ["upperarm_" + side, "lowerarm_" + side, "hand_" + side];
  const vars = bones.flatMap((bone) => LIMITS[bone].map((range, axis) => ({ bone, axis, range })));
  for (const bone of bones) pose[bone] = [0,0,0];
  const cost = (x) => {
    vars.forEach((v, i) => (pose[v.bone][v.axis] = x[i]));
    const get = solveSkeleton(pose);
    const now = side === "r" ? sword(get) : shield(get);
    const offset = sub(side === "r" ? now.grip : now.center, target);
    const face = side === "r" ? now.dir : now.normal;
    return 40 * dot(offset, offset) + 5 * (1 - dot(face, unit(aim))) +
      x.reduce((sum, value, i) => sum + (i > 4 ? 0.06 : 0.01) * value * value +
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
