import fs from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

const read = (file) => {
  const b = fs.readFileSync(file), n = b.readUInt32LE(12);
  assert.equal(b.readUInt32LE(0), 0x46546c67); assert.equal(b.readUInt32LE(8), b.length);
  return { g: JSON.parse(b.subarray(20, 20 + n)), bin: b.subarray(28 + n) };
};
const bounds = ({ g }) => {
  const acc = g.meshes.map((m) => g.accessors[m.primitives[0].attributes.POSITION]);
  return [0, 1, 2].map((c) => Math.max(...acc.map((a) => a.max[c])) - Math.min(...acc.map((a) => a.min[c])));
};
const assets = {
  sword: read("public/assets/items/weapons/longsword/longsword.glb"),
  shield: read("public/assets/items/shields/medium_shield/medium_shield.glb"),
};

test("espada: partes separadas e dimensões", () => {
  assert.deepEqual(assets.sword.g.nodes.map((n) => n.name), ["blade", "guard", "grip", "pommel"]);
  const [w, h] = bounds(assets.sword);
  assert.ok(Math.abs(w - 0.16) < 0.01 && Math.abs(h - 1.1) < 0.02, `${w} x ${h}`);
});
test("escudo: dimensões", () => {
  const [w, h] = bounds(assets.shield);
  assert.ok(Math.abs(w - 0.58) < 0.01 && Math.abs(h - 0.8) < 0.02, `${w} x ${h}`);
});
test("materiais, texturas e geometria íntegros", () => {
  for (const { g, bin } of Object.values(assets)) {
    for (const m of g.materials) {
      const img = g.images[g.textures[m.pbrMetallicRoughness.baseColorTexture.index].source];
      const v = g.bufferViews[img.bufferView];
      assert.equal(bin.subarray(v.byteOffset + 1, v.byteOffset + 4).toString(), "PNG");
    }
    for (const a of g.accessors) {
      const v = g.bufferViews[a.bufferView];
      for (let i = 0; i < v.byteLength; i += 4) assert.ok(Number.isFinite(bin.readFloatLE(v.byteOffset + i)));
    }
  }
});
test("ossos de montagem existem no personagem", () => {
  const { g } = read("public/assets/characters/base/male/sb_humanoid_male_rebuilt_v4.glb");
  for (const bone of ["hand_r", "hand_l"]) assert.ok(g.nodes.some((n) => n.name === bone));
});
