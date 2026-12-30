// Gera os GLBs de equipamento sem Blender: node scripts/generate-equipment.mjs
// Unidades em metros, Y-up, origem na empunhadura. Frente do escudo = +Z.
import fs from "node:fs";
import zlib from "node:zlib";

const sub = (a, b) => a.map((v, i) => v - b[i]);
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

/** Sólido fechado a partir de seções convexas; orienta as faces para fora. */
function loft(rings, closed = false) {
  const tris = [], n = rings[0].length;
  const last = closed ? rings.length : rings.length - 1;
  for (let i = 0; i < last; i++) {
    const a = rings[i], b = rings[(i + 1) % rings.length];
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      tris.push([a[j], a[k], b[k]], [a[j], b[k], b[j]]);
    }
  }
  if (!closed) {
    const a = rings[0], b = rings[rings.length - 1];
    for (let j = 1; j < n - 1; j++) tris.push([a[0], a[j+1], a[j]], [b[0], b[j], b[j+1]]);
  }
  const volume = tris.reduce((s, [p, q, r]) => s + dot(p, cross(q, r)), 0);
  const out = volume < 0 ? tris.map(([p, q, r]) => [p, r, q]) : tris;
  return out.filter(([p, q, r]) => Math.hypot(...cross(sub(q, p), sub(r, p))) > 1e-9);
}
const rectY = (x0, x1, y, z0, z1) => [[x0,y,z0],[x1,y,z0],[x1,y,z1],[x0,y,z1]];
const box = (x0,x1,y0,y1,z0,z1) => loft([rectY(x0,x1,y0,z0,z1), rectY(x0,x1,y1,z0,z1)]);
const oct = (y, rx, rz) => Array.from({ length: 8 }, (_, i) => {
  const a = i * Math.PI / 4; return [Math.cos(a)*rx, y, Math.sin(a)*rz];
});

function png(fn, s = 64) {
  const raw = Buffer.alloc(s * (s * 3 + 1));
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const noise = ((Math.sin(x*12.9898 + y*78.233) * 43758.5453) % 1 + 1) % 1;
    raw.set(fn(x, y, noise).map((v) => Math.max(0, Math.min(255, v | 0))), y*(s*3+1) + 1 + x*3);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4), crc = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]);
    len.writeUInt32BE(data.length); crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(s, 0); head.writeUInt32BE(s, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head),
    chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// metallic moderado: a arena não garante environment map para metal puro.
const MATERIALS = {
  steel:   { metal: 0.75, rough: 0.42, tex: png((x, y, n) => { const v = 150 + 22*Math.sin(x*1.7) + n*30; return [v, v+3, v+8]; }) },
  iron:    { metal: 0.7,  rough: 0.55, tex: png((x, y, n) => { const v = 78 + n*34; return [v, v, v+4]; }) },
  leather: { metal: 0,    rough: 0.8,  tex: png((x, y, n) => [52+n*22, 33+n*14, 22+n*10]) },
  wood:    { metal: 0,    rough: 0.75, tex: png((x, y, n) => { const g = 18*Math.sin(x*0.9 + Math.sin(y*0.12)*3) + n*14; return [96+g, 62+g*0.7, 36+g*0.4]; }) },
};

function writeGlb(file, parts) {
  const chunks = [], views = [], accessors = [];
  let offset = 0;
  const view = (buf) => {
    const pad = Buffer.alloc((4 - (buf.length % 4)) % 4);
    views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length });
    chunks.push(buf, pad); offset += buf.length + pad.length;
    return views.length - 1;
  };
  const accessor = (values, size) => {
    const a = { bufferView: view(Buffer.from(new Float32Array(values).buffer)), componentType: 5126,
      count: values.length / size, type: `VEC${size}` };
    if (size === 3) for (const [key, f] of [["min", Math.min], ["max", Math.max]])
      a[key] = [0,1,2].map((c) => Math.fround(values.reduce((m, v, i) => (i%3 === c ? f(m, v) : m), values[c])));
    return accessors.push(a) - 1;
  };
  const names = [...new Set(parts.map((p) => p.material))];
  const meshes = parts.map(({ name, material, tris }) => {
    const pos = [], nor = [], uv = [];
    for (const t of tris) {
      const c = cross(sub(t[1], t[0]), sub(t[2], t[0])), len = Math.hypot(...c), n = c.map((v) => v / len);
      const axis = n.map(Math.abs).indexOf(Math.max(...n.map(Math.abs)));
      for (const p of t) {
        pos.push(...p); nor.push(...n);
        uv.push((axis === 0 ? p[2] : p[0]) * 6, (axis === 1 ? p[2] : p[1]) * 3);
      }
    }
    return { name, primitives: [{ material: names.indexOf(material),
      attributes: { POSITION: accessor(pos, 3), NORMAL: accessor(nor, 3), TEXCOORD_0: accessor(uv, 2) } }] };
  });
  const images = names.map((n) => ({ bufferView: view(MATERIALS[n].tex), mimeType: "image/png" }));
  const json = {
    asset: { version: "2.0", generator: "souls-burden generate-equipment" },
    scene: 0, scenes: [{ nodes: parts.map((_, i) => i) }],
    nodes: parts.map((p, i) => ({ name: p.name, mesh: i })), meshes, accessors,
    images, textures: names.map((_, i) => ({ source: i })),
    materials: names.map((n, i) => ({ name: n, pbrMetallicRoughness: { baseColorTexture: { index: i },
      metallicFactor: MATERIALS[n].metal, roughnessFactor: MATERIALS[n].rough } })),
    bufferViews: views, buffers: [{ byteLength: offset }],
  };
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat(chunks);
  const head = (...v) => Buffer.from(new Uint32Array(v).buffer);
  fs.mkdirSync(file.slice(0, file.lastIndexOf("/")), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([head(0x46546c67, 2, 28 + text.length + bin.length),
    head(text.length, 0x4e4f534a), text, head(bin.length, 0x004e4942), bin]));
}

const part = (name, material, ...solids) => ({ name, material, tris: solids.flat() });
const diamond = (y, w, t) => [[w,y,0],[0,y,t],[-w,y,0],[0,y,-t]];

writeGlb("public/assets/items/weapons/longsword/longsword.glb", [
  part("blade", "steel", loft([diamond(0.1125,0.026,0.0045), diamond(0.55,0.022,0.0035),
    diamond(0.87,0.018,0.0028), diamond(0.9625,0,0)])),
  part("guard", "iron", loft([[-0.08,0.008],[-0.03,0.011],[0,0.018],[0.03,0.011],[0.08,0.008]]
    .map(([x, h]) => [[x,0.095-h,-0.011],[x,0.095+h,-0.011],[x,0.095+h,0.011],[x,0.095-h,0.011]]))),
  part("grip", "leather", loft([oct(-0.0775,0.0165,0.013), oct(0,0.018,0.0145), oct(0.0775,0.0155,0.012)])),
  part("pommel", "iron", loft([oct(-0.1325,0.008,0.007), oct(-0.12,0.028,0.018),
    oct(-0.092,0.028,0.018), oct(-0.0775,0.013,0.011)])),
]);

const HALF = 0.29, TOP = 0.34, TIP = -0.46, THICK = 0.022;
const face = (x) => 0.075 - 0.45 * x * x;
const bottom = (x) => TIP + 0.52 * Math.pow(Math.abs(x) / HALF, 1.7);
const xs = Array.from({ length: 13 }, (_, i) => -HALF + (i * HALF) / 6);
const outline = [...xs.map((x) => [x, TOP]), [HALF, 0.2], ...[...xs].reverse().map((x) => [x, bottom(x)]), [-HALF, 0.2]];
const rim = loft(outline.map(([x, y]) => {
  const ix = x * 0.93, iy = -0.02 + (y + 0.02) * 0.94;
  return [[ix,iy,face(ix)-0.004], [x,y,face(x)-0.004], [x,y,face(x)+THICK+0.006], [ix,iy,face(ix)+THICK+0.006]];
}), true);
const planks = xs.slice(1).map((x1, i) => {
  const x0 = xs[i];
  const ring = (y0, y1) => [[x0,y0,face(x0)], [x1,y1,face(x1)], [x1,y1,face(x1)+THICK], [x0,y0,face(x0)+THICK]];
  return loft([ring(bottom(x0), bottom(x1)), ring(TOP, TOP)]);
});
const front = face(0) + THICK;
const rivets = [-0.34, -0.18, 0, 0.16, 0.29].map((y) => box(-0.01,0.01,y-0.01,y+0.01,front+0.006,front+0.016));

writeGlb("public/assets/items/shields/medium_shield/medium_shield.glb", [
  part("planks", "wood", ...planks),
  part("rim", "iron", rim),
  part("reinforcement", "iron", box(-0.022,0.022,bottom(0.022),TOP,front-0.002,front+0.008), ...rivets),
  part("handle", "leather", box(-0.012,0.012,-0.075,0.075,-0.013,0.013)),
  part("handle_mounts", "iron", box(-0.016,0.016,0.062,0.085,0.008,face(0)), box(-0.016,0.016,-0.085,-0.062,0.008,face(0))),
  part("arm_strap", "leather", box(-0.17,-0.135,-0.09,0.09,face(0.17)-0.03,face(0.17)-0.018),
    box(-0.17,-0.135,0.075,0.09,face(0.17)-0.02,face(0.135)), box(-0.17,-0.135,-0.09,-0.075,face(0.17)-0.02,face(0.135))),
]);
console.log("GLBs gerados.");
