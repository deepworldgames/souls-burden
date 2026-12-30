import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const tmpDir = path.join(rootDir, ".tmp-character-tests");

const GLTF_CHUNK_JSON = 0x4e4f534a; // "JSON"
const GLTF_CHUNK_BIN = 0x004e4942; // "BIN\0"

const EXPECTED_BONES = [
  "root", "pelvis", "spine_01", "spine_02", "spine_03", "neck", "head",
  "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l",
  "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r",
  "thigh_l", "calf_l", "foot_l", "toe_l",
  "thigh_r", "calf_r", "foot_r", "toe_r",
];

const EXPECTED_BODY_MORPHS = [
  "face_jaw_width", "face_jaw_length", "face_cheek_width", "face_cheek_fullness",
  "face_brow_depth", "face_brow_height", "face_eye_size", "face_eye_spacing",
  "face_nose_width", "face_nose_length", "face_lip_fullness", "face_chin_projection",
  "body_height", "body_torso_length", "body_shoulder_width", "body_chest_depth",
  "body_waist_width", "body_hip_width", "body_arm_length", "body_leg_length",
  "body_muscle_mass", "body_fat_distribution",
  "face_forehead_width", "face_forehead_height", "face_jaw_angle", "face_chin_width",
  "face_eye_height", "face_eye_tilt", "face_nose_bridge", "face_nose_tip", "face_mouth_width",
  "body_neck_width", "body_biceps_volume", "body_forearm_width", "body_abdomen_volume",
  "body_glute_volume", "body_thigh_width", "body_calf_width",
];

const EXPECTED_EYE_MORPHS = [
  "face_eye_size", "face_eye_spacing", "face_eye_height", "face_eye_tilt",
  "face_brow_depth", "body_height", "body_torso_length", "body_leg_length",
];

function parseGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const magic = buf.toString("ascii", 0, 4);
  const version = buf.readUInt32LE(4);
  const totalLength = buf.readUInt32LE(8);
  if (magic !== "glTF" || version !== 2 || totalLength !== buf.length) {
    throw new Error(`Invalid GLB header in ${filePath}`);
  }
  let offset = 12;
  let gltf = null;
  let bin = null;
  while (offset < totalLength) {
    const chunkLen = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    offset += 8;
    const chunk = buf.subarray(offset, offset + chunkLen);
    if (chunkType === GLTF_CHUNK_JSON) gltf = JSON.parse(chunk.toString("utf8"));
    else if (chunkType === GLTF_CHUNK_BIN) bin = chunk;
    offset += chunkLen;
  }
  if (!gltf || !bin) throw new Error(`Missing JSON or BIN chunk in ${filePath}`);
  return { gltf, bin };
}

function readVec3Float32(gltf, bin, accessorIndex) {
  const acc = gltf.accessors?.[accessorIndex];
  if (!acc) throw new Error(`Missing glTF accessor at index ${accessorIndex}`);
  if (acc.componentType !== 5126 || acc.type !== "VEC3") {
    throw new Error(`Expected FLOAT VEC3 accessor at index ${accessorIndex}`);
  }
  if (!Number.isInteger(acc.count) || acc.count < 0) {
    throw new Error(`Invalid accessor count at index ${accessorIndex}`);
  }

  // glTF permits sparse accessors without a base bufferView. Materialize the
  // base values as zeroes, then apply sparse overrides when present.
  const result = new Float32Array(acc.count * 3);
  if (acc.bufferView !== undefined) {
    const bv = gltf.bufferViews?.[acc.bufferView];
    if (!bv) throw new Error(`Accessor ${accessorIndex} references a missing bufferView`);
    const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const stride = bv.byteStride ?? 12;
    if (stride < 12) throw new Error(`Invalid VEC3 byteStride for accessor ${accessorIndex}`);
    for (let i = 0; i < acc.count; i++) {
      const offset = baseOffset + i * stride;
      if (offset + 12 > bin.length) throw new Error(`Accessor ${accessorIndex} exceeds GLB BIN chunk`);
      result[i * 3] = bin.readFloatLE(offset);
      result[i * 3 + 1] = bin.readFloatLE(offset + 4);
      result[i * 3 + 2] = bin.readFloatLE(offset + 8);
    }
  }

  if (acc.sparse) {
    const sparse = acc.sparse;
    const indicesView = gltf.bufferViews?.[sparse.indices?.bufferView];
    const valuesView = gltf.bufferViews?.[sparse.values?.bufferView];
    if (!indicesView || !valuesView) {
      throw new Error(`Sparse accessor ${accessorIndex} references a missing bufferView`);
    }
    const indexBytes = ({ 5121: 1, 5123: 2, 5125: 4 })[sparse.indices.componentType];
    if (!indexBytes) throw new Error(`Unsupported sparse index component type for accessor ${accessorIndex}`);
    const indicesOffset = (indicesView.byteOffset ?? 0) + (sparse.indices.byteOffset ?? 0);
    const valuesOffset = (valuesView.byteOffset ?? 0) + (sparse.values.byteOffset ?? 0);
    for (let i = 0; i < sparse.count; i++) {
      const io = indicesOffset + i * indexBytes;
      const vo = valuesOffset + i * 12;
      if (io + indexBytes > bin.length || vo + 12 > bin.length) {
        throw new Error(`Sparse accessor ${accessorIndex} exceeds GLB BIN chunk`);
      }
      const vertexIndex = indexBytes === 1 ? bin.readUInt8(io)
        : indexBytes === 2 ? bin.readUInt16LE(io) : bin.readUInt32LE(io);
      if (vertexIndex >= acc.count) throw new Error(`Sparse accessor ${accessorIndex} index is out of range`);
      result[vertexIndex * 3] = bin.readFloatLE(vo);
      result[vertexIndex * 3 + 1] = bin.readFloatLE(vo + 4);
      result[vertexIndex * 3 + 2] = bin.readFloatLE(vo + 8);
    }
  }
  return result;
}

function auditGlbPerMesh(bodyType, fileName = `sb_humanoid_${bodyType}_base_01.glb`) {
  const glbPath = path.join(
    rootDir,
    "public",
    "assets",
    "characters",
    "base",
    bodyType,
    fileName
  );
  const { gltf, bin } = parseGlb(glbPath);

  const skin = gltf.skins?.[0];
  if (!skin || skin.name !== "sb_humanoid_shared_v1") {
    throw new Error(`${bodyType}: missing shared skin sb_humanoid_shared_v1`);
  }
  const jointNames = skin.joints.map((ji) => gltf.nodes[ji]?.name);
  if (jointNames.join(",") !== EXPECTED_BONES.join(",")) {
    throw new Error(`${bodyType}: joint list mismatch`);
  }

  const checkMesh = (meshName, requiredTargets, minDeltaMeters) => {
    const mesh = gltf.meshes.find((m) => m.name === meshName);
    if (!mesh) throw new Error(`${bodyType}: missing required mesh "${meshName}"`);
    const prim = mesh.primitives[0];
    const targetNames = mesh.extras?.targetNames ?? [];
    const targets = prim.targets ?? [];
    if (targetNames.length !== targets.length) {
      throw new Error(`${bodyType}:${meshName}: targetNames/targets length mismatch`);
    }

    const indexByName = new Map();
    for (let i = 0; i < targetNames.length; i++) {
      const name = targetNames[i];
      if (indexByName.has(name)) {
        throw new Error(`${bodyType}:${meshName}: duplicate morph target "${name}"`);
      }
      indexByName.set(name, i);
    }

    let smallestMaxDelta = Number.POSITIVE_INFINITY;
    for (const req of requiredTargets) {
      const idx = indexByName.get(req);
      if (idx === undefined) {
        throw new Error(`${bodyType}:${meshName}: missing required morph target "${req}"`);
      }
      const deltaArr = readVec3Float32(gltf, bin, targets[idx].POSITION);
      let maxDelta = 0;
      let affected = 0;
      for (let v = 0; v < deltaArr.length; v += 3) {
        const dx = deltaArr[v];
        const dy = deltaArr[v + 1];
        const dz = deltaArr[v + 2];
        if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) {
          throw new Error(`${bodyType}:${meshName}:${req}: non-finite delta`);
        }
        const mag = Math.hypot(dx, dy, dz);
        if (mag > 0.0005) affected++;
        if (mag > maxDelta) maxDelta = mag;
      }
      if (maxDelta < minDeltaMeters || affected === 0) {
        throw new Error(
          `${bodyType}:${meshName}:${req}: insufficient delta (${(maxDelta * 1000).toFixed(2)}mm, affected=${affected})`
        );
      }
      if (maxDelta < smallestMaxDelta) smallestMaxDelta = maxDelta;
    }

    return { count: requiredTargets.length, smallestMaxDeltaMm: smallestMaxDelta * 1000 };
  };

  const bodyAudit = checkMesh("sb_body_mesh", EXPECTED_BODY_MORPHS, 0.002);
  const eyeAudit = checkMesh("sb_eyes_mesh", EXPECTED_EYE_MORPHS, 0.001);

  // Module 02D.10.1: Verify eye mesh symmetry around the facial centerline.
  const eyeMesh = gltf.meshes.find((m) => m.name === "sb_eyes_mesh");
  if (!eyeMesh) throw new Error(`${bodyType}: missing sb_eyes_mesh`);
  const eyePos = readVec3Float32(gltf, bin, eyeMesh.primitives[0].attributes.POSITION);
  let sumEyeX = 0;
  for (let i = 0; i < eyePos.length; i += 3) sumEyeX += eyePos[i];
  const eyeCenterX = sumEyeX / (eyePos.length / 3);
  if (Math.abs(eyeCenterX) > 0.005) {
    throw new Error(`${bodyType}: asymmetric eye center X=${eyeCenterX.toFixed(4)}`);
  }

  // Module 02D.8: Verify new production body vertex counts, height bounds, skinning & backup presence
  const bodyMesh = gltf.meshes.find((m) => m.name === "sb_body_mesh");
  const bodyPosAcc = gltf.accessors[bodyMesh.primitives[0].attributes.POSITION];
  const expectedHeight = bodyType === "male" ? 1.8 : 1.68;
  const minY = bodyPosAcc.min?.[1] ?? 999;
  const maxY = bodyPosAcc.max?.[1] ?? 0;
  if (Math.abs(minY) > 0.005 || Math.abs(maxY - expectedHeight) > 0.02) {
    throw new Error(`${bodyType}: height bounds invalid [${minY.toFixed(4)}, ${maxY.toFixed(4)}] (expected [0, ${expectedHeight}])`);
  }
  if (bodyPosAcc.count < 10000) {
    throw new Error(`${bodyType}: expected new Module 02D.8 candidate topology (>= 10000 verts), found ${bodyPosAcc.count}`);
  }
  if (!bodyMesh.primitives[0].attributes.JOINTS_0 || !bodyMesh.primitives[0].attributes.WEIGHTS_0) {
    throw new Error(`${bodyType}: sb_body_mesh missing JOINTS_0 or WEIGHTS_0 skinning buffers`);
  }
  // Module 02D.9: Verify zero flipped-normal triangles (black spots) & zero stretched >6cm edges
  const bodyPos = readVec3Float32(gltf, bin, bodyMesh.primitives[0].attributes.POSITION);
  const bodyNrm = readVec3Float32(gltf, bin, bodyMesh.primitives[0].attributes.NORMAL);
  const idxAcc = gltf.accessors[bodyMesh.primitives[0].indices];
  const idxBv = gltf.bufferViews[idxAcc.bufferView];
  const idxOff = (idxBv.byteOffset ?? 0) + (idxAcc.byteOffset ?? 0);
  const absoluteIndexOffset = bin.byteOffset + idxOff;
  let idxArr;
  switch (idxAcc.componentType) {
    case 5121:
      idxArr = new Uint8Array(bin.buffer, absoluteIndexOffset, idxAcc.count);
      break;
    case 5123:
      idxArr = new Uint16Array(bin.buffer, absoluteIndexOffset, idxAcc.count);
      break;
    case 5125:
      idxArr = new Uint32Array(bin.buffer, absoluteIndexOffset, idxAcc.count);
      break;
    default:
      throw new Error(`${bodyType}: unsupported GLB index component type ${idxAcc.componentType}`);
  }
  let flippedTris = 0;
  let maxEdgeM = 0;
  for (let t = 0; t < idxArr.length; t += 3) {
    const a = idxArr[t] * 3, b = idxArr[t + 1] * 3, c = idxArr[t + 2] * 3;
    const e1x = bodyPos[b] - bodyPos[a], e1y = bodyPos[b + 1] - bodyPos[a + 1], e1z = bodyPos[b + 2] - bodyPos[a + 2];
    const e2x = bodyPos[c] - bodyPos[a], e2y = bodyPos[c + 1] - bodyPos[a + 1], e2z = bodyPos[c + 2] - bodyPos[a + 2];
    const e3x = bodyPos[c] - bodyPos[b], e3y = bodyPos[c + 1] - bodyPos[b + 1], e3z = bodyPos[c + 2] - bodyPos[b + 2];
    const mEdge = Math.max(Math.hypot(e1x, e1y, e1z), Math.hypot(e2x, e2y, e2z), Math.hypot(e3x, e3y, e3z));
    if (mEdge > maxEdgeM) maxEdgeM = mEdge;
    const fnx = e1y * e2z - e1z * e2y;
    const fny = e1z * e2x - e1x * e2z;
    const fnz = e1x * e2y - e1y * e2x;
    const vnx = bodyNrm[a] + bodyNrm[b] + bodyNrm[c];
    const vny = bodyNrm[a + 1] + bodyNrm[b + 1] + bodyNrm[c + 1];
    const vnz = bodyNrm[a + 2] + bodyNrm[b + 2] + bodyNrm[c + 2];
    if (fnx * vnx + fny * vny + fnz * vnz < 0) flippedTris++;
  }
  if (flippedTris > 0) {
    throw new Error(`${bodyType}: detected ${flippedTris} flipped-normal triangles (black-spot defect)`);
  }
  if (maxEdgeM > 0.06) {
    throw new Error(`${bodyType}: detected stretched triangle edge ${(maxEdgeM * 100).toFixed(2)}cm (> 6.0cm)`);
  }
  const backupPath = path.join(
    rootDir,
    "public",
    "assets",
    "characters",
    "backup",
    "v02d4",
    bodyType,
    `sb_humanoid_${bodyType}_base_01.v02d4.glb`
  );
  if (!fs.existsSync(backupPath)) {
    console.warn(`  [WARN] ${bodyType}: legacy rollback backup not found at ${backupPath} (skipped).`);
  }

  return {
    bodyType,
    fileName,
    verts: bodyPosAcc.count,
    heightM: maxY - minY,
    bones: jointNames.length,
    animations: (gltf.animations ?? []).length,
    bodyMorphs: bodyAudit.count,
    bodyMinDeltaMm: bodyAudit.smallestMaxDeltaMm,
    eyeMorphs: eyeAudit.count,
    eyeMinDeltaMm: eyeAudit.smallestMaxDeltaMm,
  };
}

let failed = false;

try {
  fs.rmSync(tmpDir, { recursive: true, force: true });

  const tscBin = path.join(rootDir, "node_modules", "typescript", "bin", "tsc");
  if (!fs.existsSync(tscBin)) {
    throw new Error("Local TypeScript compiler not found at node_modules/typescript/bin/tsc. Run `npm install` first.");
  }

  console.log("[test:character] Compiling real TypeScript locomotion module & regression suite...");
  execFileSync(
    process.execPath,
    [
      tscBin,
      "--ignoreConfig",
      "--rootDir", rootDir,
      "--target", "ES2022",
      "--module", "NodeNext",
      "--moduleResolution", "NodeNext",
      "--lib", "ES2022",
      "--strict",
      "--noUnusedLocals",
      "--noUnusedParameters",
      "--skipLibCheck",
      "--outDir", tmpDir,
      path.join(rootDir, "src", "characters", "CharacterMovementConfig.ts"),
      path.join(rootDir, "src", "characters", "CharacterLocomotionState.ts"),
      path.join(rootDir, "src", "characters", "CharacterLocomotionBlendSpace.ts"),
      path.join(rootDir, "src", "characters", "CharacterProceduralAnimationLibrary.ts"),
      path.join(rootDir, "src", "characters", "CharacterFootPlacementController.ts"),
      path.join(rootDir, "src", "input", "InputBindings.ts"),
      path.join(rootDir, "scripts", "character-regression.ts"),
    ],
    { cwd: rootDir, stdio: "inherit" }
  );

  const suiteModuleUrl = pathToFileURL(
    path.join(tmpDir, "scripts", "character-regression.js")
  ).href;
  const { runLocomotionRegressionSuite } = await import(suiteModuleUrl);

  console.log("\n[test:character] Running locomotion, physical-sync, pivot & binding regression scenarios (A–U):");
  const results = runLocomotionRegressionSuite();
  for (const r of results) {
    const tag = r.passed ? "PASS" : "FAIL";
    console.log(`  [${tag}] Scenario ${r.id}: ${r.name}`);
    console.log(`         Trace: ${r.trace.join(" -> ")}`);
    if (!r.passed) {
      console.error(`         Reason: ${r.failureReason}`);
      failed = true;
    }
  }

  console.log("\n[test:character] Running independent per-mesh GLB morph & skeleton audit:");
  const assetsToAudit = [
    { bodyType: "male", fileName: "sb_humanoid_male_rebuilt_v4.glb", label: "active/male" },
  ];  for (const asset of assetsToAudit) {
    const res = auditGlbPerMesh(asset.bodyType, asset.fileName);
    console.log(
      `  [PASS] ${asset.label} ${res.bodyType.toUpperCase()} GLB ${res.fileName}: verts=${res.verts}, h=${res.heightM.toFixed(2)}m, bones=${res.bones}/23, bodyMorphs=${res.bodyMorphs}/38 (minDelta=${res.bodyMinDeltaMm.toFixed(1)}mm), eyeMorphs=${res.eyeMorphs}/8 (minDelta=${res.eyeMinDeltaMm.toFixed(1)}mm), animClips=${res.animations}`
    );
  }

  console.log("\n[test:character] Auditing rebuilt PBR texture assets:");
  const textureSets = [
    { label: "active-male", folder: "textures_v4" },
  ];
  for (const textureSet of textureSets) {
    const textureRoot = path.join(
      rootDir, "public", "assets", "characters", "base", "male", textureSet.folder
    );
    for (const textureName of ["skin_albedo.png", "skin_normal.png", "skin_orm.png", "eye_iris_albedo.png"]) {
      const texturePath = path.join(textureRoot, textureName);
      if (!fs.existsSync(texturePath)) throw new Error(`Missing ${textureSet.label} character texture: ${texturePath}`);
      const png = fs.readFileSync(texturePath);
      if (png.length < 64 || png.toString("ascii", 1, 4) !== "PNG") {
        throw new Error(`Invalid PNG texture header: ${texturePath}`);
      }
      const width = png.readUInt32BE(16);
      const height = png.readUInt32BE(20);
      if (width < 256 || height < 256) {
        throw new Error(`Character texture resolution too small: ${textureName} (${width}x${height})`);
      }
      console.log(`  [PASS] ${textureSet.label}/${textureName}: ${width}x${height}`);
    }
  }

  const expectedManifests = [
    { fileName: "male-manifest.json", assetId: "sb_humanoid_male_rebuilt_v4", glb: "sb_humanoid_male_rebuilt_v4.glb", texturePrefix: "textures_v4/" },
  ];
  for (const expected of expectedManifests) {
    const manifestPath = path.join(
      rootDir, "public", "assets", "characters", "base", "male", expected.fileName
    );
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (
      manifest.assetId !== expected.assetId ||
      manifest.file !== expected.glb ||
      manifest.skeletonId !== "sb_humanoid_shared_v1" ||
      manifest.boneCount !== EXPECTED_BONES.length ||
      manifest.maxInfluencesPerVertex !== 4 ||
      manifest.bodyMorphTargets !== EXPECTED_BODY_MORPHS.length ||
      manifest.eyeMorphTargets !== EXPECTED_EYE_MORPHS.length ||
      !Array.isArray(manifest.textures) ||
      manifest.textures.length !== 4 ||
      manifest.textures.some((texture) => typeof texture.file !== "string" || !texture.file.startsWith(expected.texturePrefix))
    ) {
      throw new Error(`${expected.fileName} does not match the GLB/runtime character contract.`);
    }
    console.log(`  [PASS] ${expected.fileName} matches the rig, morph and texture contract.`);
  }
} catch (err) {
  console.error("\n[test:character] ERROR:", err instanceof Error ? err.message : String(err));
  failed = true;
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

if (failed) {
  console.error("\n[test:character] FAILED — one or more character regression checks failed.");
  process.exit(1);
}

console.log("\n[test:character] ALL CHARACTER REGRESSION CHECKS PASSED.");
