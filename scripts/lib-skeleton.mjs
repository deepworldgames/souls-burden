// Cinemática direta do esqueleto real do GLB (ordem de rotação Ry·Rx·Rz).
import fs from "node:fs";

const modelPath = "public/assets/characters/base/male/sb_humanoid_male_rebuilt_v4.glb";
if (!fs.existsSync(modelPath)) throw new Error("GLB humanoide não encontrado em " + modelPath);
const binary = fs.readFileSync(modelPath);
const gltf = JSON.parse(binary.subarray(20, 20 + binary.readUInt32LE(12)));

export const add = (a, b) => a.map((v, i) => v + b[i]);
export const sub = (a, b) => a.map((v, i) => v - b[i]);
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a) => {
  const length = Math.hypot(...a);
  if (length < 1e-8) throw new Error("Vetor de direção inválido ao gerar poses.");
  return a.map((v) => v / length);
};
const multiply = (A, B) => A.map((row) => [0, 1, 2].map((j) =>
  row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
const apply = (A, v) => A.map((row) => dot(row, v));
const rx = (a) => [[1,0,0],[0,Math.cos(a),-Math.sin(a)],[0,Math.sin(a),Math.cos(a)]];
const ry = (a) => [[Math.cos(a),0,Math.sin(a)],[0,1,0],[-Math.sin(a),0,Math.cos(a)]];
const rz = (a) => [[Math.cos(a),-Math.sin(a),0],[Math.sin(a),Math.cos(a),0],[0,0,1]];
const quaternion = ([x,y,z,w]) => [
  [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
  [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
  [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]
];
const nodes = new Map(gltf.nodes.map((node, index) => [node.name, { ...node, index }]));
const parent = {};
gltf.nodes.forEach((node) => (node.children ?? []).forEach((child) => {
  parent[gltf.nodes[child].name] = node.name;
}));

export function solveSkeleton(pose) {
  const cache = new Map();
  const get = (name) => {
    if (cache.has(name)) return cache.get(name);
    const node = nodes.get(name);
    if (!node) throw new Error("Osso ausente no GLB: " + name);
    const parentTransform = name === "root"
      ? { pos: [0,0,0], rot: [[1,0,0],[0,1,0],[0,0,1]] }
      : get(parent[name]);
    const angles = pose[name] ?? [0,0,0];
    const translation = [...(node.translation ?? [0,0,0])];
    if (name === "pelvis") translation[1] += pose.pelvisY?.[0] ?? 0;
    const out = {
      pos: add(parentTransform.pos, apply(parentTransform.rot, translation)),
      rot: multiply(parentTransform.rot, multiply(
        quaternion(node.rotation ?? [0,0,0,1]),
        multiply(ry(angles[1]), multiply(rx(angles[0]), rz(angles[2])))
      ))
    };
    cache.set(name, out);
    return out;
  };
  return get;
}

// Encaixes equivalentes aos offsets usados pelo EquipmentConfig.
export function sword(get) {
  const hand = get("hand_r");
  const rotation = multiply(hand.rot, rx(80 * Math.PI / 180));
  const grip = add(hand.pos, apply(hand.rot, [-0.037, -0.063, 0.034]));
  const at = (y) => add(grip, apply(rotation, [0, y, 0]));
  return { grip, dir: apply(rotation, [0,1,0]), base: at(0.11), tip: at(0.96) };
}
export function shield(get) {
  const hand = get("hand_l");
  const rotation = multiply(hand.rot, ry(Math.PI / 2));
  const origin = add(hand.pos, apply(hand.rot, [0.037, -0.063, 0.034]));
  return { center: add(origin, apply(rotation, [0, -0.02, 0.075])), normal: apply(rotation, [0,0,1]) };
}
