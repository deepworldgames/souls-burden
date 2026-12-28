import { VertexBuffer, type AbstractMesh, type MorphTarget } from "@babylonjs/core";
import {
  HUMANOID_BODY_MESH_NAME,
  HUMANOID_EYES_MESH_NAME,
  type CharacterBodyType,
} from "./CharacterAssetProfile";
import type { CharacterMorphController } from "./CharacterMorphController";
import {
  EYE_COORDINATED_MORPH_TARGETS,
  HUMANOID_MORPH_PARAMETERS,
  type HumanoidMorphTargetId,
} from "./CharacterMorphProfile";
import type { CharacterRigTester, RigTestPoseId } from "./CharacterRigTester";
import { Logger } from "../utils/Logger";

export interface MorphTargetVerificationEntry {
  readonly id: HumanoidMorphTargetId;
  readonly presentOnBody: boolean;
  readonly presentOnEyes: boolean;
  readonly duplicateOnBody: boolean;
  readonly duplicateOnEyes: boolean;
  readonly maxVertexDeltaMeters: number;
  readonly affectedVertexCount: number;
  readonly eyeMaxVertexDeltaMeters: number;
  readonly eyeAffectedVertexCount: number;
  readonly valid: boolean;
}

export interface CharacterMorphAuditReport {
  readonly bodyType: CharacterBodyType;
  readonly passed: boolean;
  readonly expectedTargets: number;
  readonly verifiedTargets: number;
  readonly missingTargets: readonly HumanoidMorphTargetId[];
  readonly duplicateTargets: readonly HumanoidMorphTargetId[];
  readonly zeroDeltaTargets: readonly HumanoidMorphTargetId[];
  readonly eyeSyncedTargets: number;
  readonly eyeDeltaVerifiedTargets: number;
  readonly expectedEyeSyncedTargets: number;
  readonly combinationTestPassed: boolean;
  readonly resetTestPassed: boolean;
  readonly issues: readonly string[];
  readonly entries: readonly MorphTargetVerificationEntry[];
}

export interface CombinedPoseCheckResult {
  readonly pose: RigTestPoseId;
  readonly passed: boolean;
  readonly finiteTransforms: boolean;
  readonly skinningIntact: boolean;
  /**
   * Bounding-box sanity check only (finite world center, non-degenerate extents < 0.5m,
   * center within upper body bounds). Does NOT automatically prove exact anatomical
   * orbital socket alignment — visual eye inspection remains a required manual check.
   */
  readonly eyeBoundsSane: boolean;
  readonly boundsHeightMeters: number;
  readonly issue: string | null;
}

export interface MorphRigCombinedAuditReport {
  readonly bodyType: CharacterBodyType;
  readonly passed: boolean;
  readonly posesTested: number;
  readonly posesPassed: number;
  readonly restoredCleanly: boolean;
  /** Explicit disclosure: GLBs lack dedicated socket anchors, so orbital alignment is manual. */
  readonly anatomicalEyeAlignmentVerifiedAutomatically: false;
  readonly results: readonly CombinedPoseCheckResult[];
  readonly issues: readonly string[];
}

const MIN_BODY_DELTA_METERS = 0.002;
const MIN_EYE_DELTA_METERS = 0.001;

const COMBINED_TEST_POSES: readonly RigTestPoseId[] = [
  "bind",
  "arms_raise",
  "elbow_curl",
  "combat_squat",
  "spine_twist",
  "walk_cycle",
];

/**
 * Runtime morph target & combined Morph+Rig integrity auditor (Module 02D.5.1):
 * - Enforces independent per-mesh verification on `sb_body_mesh` (38 targets)
 *   and `sb_eyes_mesh` (8 coordinated targets) — never merging names globally
 * - Rejects missing, duplicate, non-finite, or zero-delta targets on either mesh
 * - Exercises min/mid/max, multi-slider combinations, and clean reset to neutral
 * - Verifies combined facial + body + proportion morphs across all 6 rig poses
 *   and reports bounding sanity honestly (`eyeBoundsSane`) without claiming
 *   automated anatomical socket alignment
 */
export class CharacterMorphTester {
  public static audit(
    controller: CharacterMorphController,
    meshes: readonly AbstractMesh[]
  ): CharacterMorphAuditReport {
    const bodyMesh = CharacterMorphTester.findExactMesh(meshes, HUMANOID_BODY_MESH_NAME);
    const eyesMesh = CharacterMorphTester.findExactMesh(meshes, HUMANOID_EYES_MESH_NAME);

    const missingTargets: HumanoidMorphTargetId[] = [];
    const duplicateTargets: HumanoidMorphTargetId[] = [];
    const zeroDeltaTargets: HumanoidMorphTargetId[] = [];
    const issues: string[] = [];
    const entries: MorphTargetVerificationEntry[] = [];

    if (!bodyMesh) {
      issues.push(`Required body mesh "${HUMANOID_BODY_MESH_NAME}" not found.`);
    }
    if (!eyesMesh) {
      issues.push(`Required eye mesh "${HUMANOID_EYES_MESH_NAME}" not found.`);
    }
    if (bodyMesh && eyesMesh && bodyMesh === eyesMesh) {
      issues.push("Body mesh and eye mesh resolved to the same mesh instance.");
    }

    const bodyIndex = CharacterMorphTester.indexMeshTargets(bodyMesh);
    const eyeIndex = CharacterMorphTester.indexMeshTargets(eyesMesh !== bodyMesh ? eyesMesh : null);

    let verifiedTargets = 0;
    let eyeSyncedTargets = 0;
    let eyeDeltaVerifiedTargets = 0;

    for (const spec of HUMANOID_MORPH_PARAMETERS) {
      const bodyTarget = bodyIndex.byName.get(spec.id) ?? null;
      const eyeTarget = eyeIndex.byName.get(spec.id) ?? null;
      const presentOnBody = bodyTarget !== null;
      const presentOnEyes = eyeTarget !== null;
      const duplicateOnBody = bodyIndex.duplicates.has(spec.id);
      const duplicateOnEyes = spec.eyeCoordinated && eyeIndex.duplicates.has(spec.id);

      if (duplicateOnBody || duplicateOnEyes) {
        duplicateTargets.push(spec.id);
        issues.push(
          `Duplicate morph target identifier "${spec.id}" detected on ${duplicateOnBody ? HUMANOID_BODY_MESH_NAME : HUMANOID_EYES_MESH_NAME}.`
        );
      }

      const bodyMeasure = CharacterMorphTester.measureTargetDelta(
        bodyMesh,
        bodyTarget?.getPositions() ?? null
      );

      let eyeMaxDelta = 0;
      let eyeAffected = 0;
      let eyeHasNonFinite = false;

      if (spec.eyeCoordinated) {
        if (presentOnEyes) {
          eyeSyncedTargets++;
          const eyeMeasure = CharacterMorphTester.measureTargetDelta(
            eyesMesh,
            eyeTarget?.getPositions() ?? null
          );
          eyeMaxDelta = eyeMeasure.maxDelta;
          eyeAffected = eyeMeasure.affected;
          eyeHasNonFinite = eyeMeasure.hasNonFinite;

          if (eyeHasNonFinite) {
            issues.push(`Eye morph target "${spec.id}" contains non-finite vertex positions.`);
          } else if (eyeMaxDelta >= MIN_EYE_DELTA_METERS && eyeAffected > 0) {
            eyeDeltaVerifiedTargets++;
          } else {
            issues.push(
              `Eye morph target "${spec.id}" has negligible geometric delta (max=${(eyeMaxDelta * 1000).toFixed(2)}mm, affected=${eyeAffected}).`
            );
          }
        } else {
          issues.push(`Eye-coordinated morph target "${spec.id}" missing on ${HUMANOID_EYES_MESH_NAME}.`);
        }
      }

      if (!presentOnBody) {
        missingTargets.push(spec.id);
        issues.push(`Missing morph target "${spec.id}" on ${HUMANOID_BODY_MESH_NAME}.`);
      } else if (bodyMeasure.hasNonFinite) {
        issues.push(`Morph target "${spec.id}" contains non-finite vertex positions.`);
      } else if (bodyMeasure.maxDelta < MIN_BODY_DELTA_METERS || bodyMeasure.affected === 0) {
        zeroDeltaTargets.push(spec.id);
        issues.push(
          `Morph target "${spec.id}" has negligible deformation (max=${(bodyMeasure.maxDelta * 1000).toFixed(2)}mm).`
        );
      }

      const minOk = controller.setValue(spec.id, spec.min);
      const midOk = controller.setValue(spec.id, 0.75);
      const maxOk = controller.setValue(spec.id, spec.max);
      const resetOk = controller.setValue(spec.id, spec.defaultValue);

      const eyeValid =
        !spec.eyeCoordinated ||
        (presentOnEyes &&
          !duplicateOnEyes &&
          !eyeHasNonFinite &&
          eyeMaxDelta >= MIN_EYE_DELTA_METERS &&
          eyeAffected > 0);

      const valid =
        presentOnBody &&
        !duplicateOnBody &&
        !bodyMeasure.hasNonFinite &&
        bodyMeasure.maxDelta >= MIN_BODY_DELTA_METERS &&
        bodyMeasure.affected > 0 &&
        eyeValid &&
        minOk &&
        midOk &&
        maxOk &&
        resetOk;

      if (valid) verifiedTargets++;
      entries.push({
        id: spec.id,
        presentOnBody,
        presentOnEyes,
        duplicateOnBody,
        duplicateOnEyes,
        maxVertexDeltaMeters: bodyMeasure.maxDelta,
        affectedVertexCount: bodyMeasure.affected,
        eyeMaxVertexDeltaMeters: eyeMaxDelta,
        eyeAffectedVertexCount: eyeAffected,
        valid,
      });
    }

    // Multi-slider combination validation
    controller.applyValues({
      body_height: 0.9,
      body_shoulder_width: 0.9,
      body_muscle_mass: 0.85,
      face_jaw_width: 0.88,
      face_eye_spacing: 0.8,
      face_nose_tip: 0.82,
    });
    const combinationTestPassed =
      Math.abs(controller.getValue("body_height") - 0.9) < 1e-4 &&
      Math.abs(controller.getValue("face_eye_spacing") - 0.8) < 1e-4 &&
      Math.abs(controller.getSignedInfluence("face_jaw_width")) > 0.5 &&
      Math.abs(controller.getSignedInfluence("body_height")) > 0.5;

    controller.resetAll();
    let resetTestPassed = true;
    for (const spec of HUMANOID_MORPH_PARAMETERS) {
      if (
        Math.abs(controller.getValue(spec.id) - spec.defaultValue) > 1e-5 ||
        Math.abs(controller.getSignedInfluence(spec.id)) > 1e-5
      ) {
        resetTestPassed = false;
        break;
      }
    }

    if (!combinationTestPassed) issues.push("Combined multi-slider application test failed.");
    if (!resetTestPassed) issues.push("Reset-to-default test left non-zero residual morph influences.");

    const expectedTargets = HUMANOID_MORPH_PARAMETERS.length;
    const allEntriesValid = entries.length === expectedTargets && entries.every((e) => e.valid);

    const passed =
      bodyMesh !== null &&
      eyesMesh !== null &&
      bodyMesh !== eyesMesh &&
      verifiedTargets === expectedTargets &&
      allEntriesValid &&
      missingTargets.length === 0 &&
      duplicateTargets.length === 0 &&
      zeroDeltaTargets.length === 0 &&
      eyeSyncedTargets === EYE_COORDINATED_MORPH_TARGETS.length &&
      eyeDeltaVerifiedTargets === EYE_COORDINATED_MORPH_TARGETS.length &&
      combinationTestPassed &&
      resetTestPassed &&
      issues.length === 0;

    const report: CharacterMorphAuditReport = {
      bodyType: controller.bodyType,
      passed,
      expectedTargets,
      verifiedTargets,
      missingTargets,
      duplicateTargets,
      zeroDeltaTargets,
      eyeSyncedTargets,
      eyeDeltaVerifiedTargets,
      expectedEyeSyncedTargets: EYE_COORDINATED_MORPH_TARGETS.length,
      combinationTestPassed,
      resetTestPassed,
      issues,
      entries,
    };

    if (passed) {
      Logger.info("CharacterMorphTester", `${controller.bodyType.toUpperCase()} per-mesh morph audit PASSED.`, {
        bodyVerified: `${verifiedTargets}/${expectedTargets}`,
        eyeVerified: `${eyeDeltaVerifiedTargets}/${EYE_COORDINATED_MORPH_TARGETS.length}`,
      });
    } else {
      Logger.warn("CharacterMorphTester", `${controller.bodyType.toUpperCase()} per-mesh morph audit failed.`, {
        verifiedTargets,
        expectedTargets,
        missingTargets,
        duplicateTargets,
        zeroDeltaTargets,
        eyeDeltaVerifiedTargets,
        issues,
      });
    }

    return report;
  }

  /**
   * Combined Morph + Rig verification across all 6 Module 02D.3 poses.
   * Note: Eye bounding checks are honestly labeled `eyeBoundsSane` because the
   * current GLBs do not include dedicated orbital socket anchor nodes; exact
   * anatomical eye socket alignment must be visually verified in MorphTestScene.
   */
  public static auditMorphWithRig(
    controller: CharacterMorphController,
    rigTester: CharacterRigTester | null,
    meshes: readonly AbstractMesh[]
  ): MorphRigCombinedAuditReport {
    const bodyMesh = CharacterMorphTester.findExactMesh(meshes, HUMANOID_BODY_MESH_NAME);
    const eyesMesh = CharacterMorphTester.findExactMesh(meshes, HUMANOID_EYES_MESH_NAME);

    const issues: string[] = [];
    const results: CombinedPoseCheckResult[] = [];

    if (!rigTester || !bodyMesh || !bodyMesh.skeleton || !eyesMesh) {
      issues.push("Missing CharacterRigTester, skinned body mesh, or eye mesh for combined Morph+Rig test.");
      return {
        bodyType: controller.bodyType,
        passed: false,
        posesTested: 0,
        posesPassed: 0,
        restoredCleanly: false,
        anatomicalEyeAlignmentVerifiedAutomatically: false,
        results,
        issues,
      };
    }

    const savedMorphs = controller.exportState();
    const savedPose = rigTester.getPose();
    const skeleton = bodyMesh.skeleton;

    controller.applyValues({
      face_jaw_width: 0.9,
      face_cheek_width: 0.85,
      face_brow_depth: 0.88,
      face_eye_size: 0.85,
      face_eye_spacing: 0.8,
      face_eye_height: 0.78,
      face_nose_tip: 0.86,
      body_height: 0.88,
      body_torso_length: 0.82,
      body_shoulder_width: 0.9,
      body_chest_depth: 0.85,
      body_hip_width: 0.82,
      body_arm_length: 0.84,
      body_leg_length: 0.84,
      body_muscle_mass: 0.9,
    });

    let posesPassed = 0;

    for (const pose of COMBINED_TEST_POSES) {
      rigTester.setPose(pose);
      if (pose === "walk_cycle") {
        rigTester.update(0.35);
      }

      skeleton.prepare();

      // 1. Verify all skeleton bone matrices are finite
      let finiteTransforms = true;
      const boneMatrices = skeleton.getTransformMatrices(bodyMesh);
      if (!boneMatrices || boneMatrices.length < skeleton.bones.length * 16) {
        finiteTransforms = false;
      } else {
        for (let i = 0; i < boneMatrices.length; i++) {
          if (!Number.isFinite(boneMatrices[i])) {
            finiteTransforms = false;
            break;
          }
        }
      }

      // 2. Verify active skinning binding, per-mesh MorphTargetManagers & applied morph influences
      const activeBodyMorph =
        Math.abs(bodyMesh.morphTargetManager?.getTargetByName("body_height")?.influence ?? 0) > 0.1;
      const activeEyeMorph =
        Math.abs(eyesMesh.morphTargetManager?.getTargetByName("body_height")?.influence ?? 0) > 0.1;
      const skinningIntact =
        bodyMesh.skeleton === skeleton &&
        (bodyMesh.morphTargetManager?.numTargets ?? 0) >= HUMANOID_MORPH_PARAMETERS.length &&
        eyesMesh.skeleton === skeleton &&
        (eyesMesh.morphTargetManager?.numTargets ?? 0) >= EYE_COORDINATED_MORPH_TARGETS.length &&
        activeBodyMorph &&
        activeEyeMorph;

      // 3. Verify plausible body world bounds & eye bounding-box sanity using
      //    Babylon.js 9.40.0 deformation-aware IMeshDataOptions (`applySkeleton` + `applyMorph`).
      bodyMesh.computeWorldMatrix(true);
      bodyMesh.refreshBoundingInfo({
        applySkeleton: true,
        applyMorph: true,
      });
      const bodyBox = bodyMesh.getBoundingInfo().boundingBox;
      const bMin = bodyBox.minimumWorld;
      const bMax = bodyBox.maximumWorld;
      const boundsHeight = bMax.y - bMin.y;
      const boundsSane =
        Number.isFinite(boundsHeight) &&
        boundsHeight >= 0.8 &&
        boundsHeight <= 3.5 &&
        Number.isFinite(bMin.x) &&
        Number.isFinite(bMax.z);

      eyesMesh.computeWorldMatrix(true);
      eyesMesh.refreshBoundingInfo({
        applySkeleton: true,
        applyMorph: true,
      });
      const eyeBox = eyesMesh.getBoundingInfo().boundingBox;
      const eyeCenter = eyeBox.centerWorld;
      const eyeExt = eyeBox.extendSizeWorld;
      const eyeBoundsSane =
        Number.isFinite(eyeCenter.x) &&
        Number.isFinite(eyeCenter.y) &&
        Number.isFinite(eyeCenter.z) &&
        eyeExt.x > 0.005 &&
        eyeExt.y > 0.005 &&
        eyeExt.z > 0.005 &&
        eyeExt.x < 0.5 &&
        eyeExt.y < 0.5 &&
        eyeExt.z < 0.5 &&
        eyeCenter.y >= bMin.y + boundsHeight * 0.5 &&
        eyeCenter.y <= bMax.y + 0.25;

      let issue: string | null = null;
      if (!finiteTransforms) issue = `Pose "${pose}" produced non-finite skeleton matrices.`;
      else if (!skinningIntact) issue = `Pose "${pose}" lost skeleton or per-mesh morph manager binding.`;
      else if (!boundsSane) issue = `Pose "${pose}" produced abnormal body bounds height (${boundsHeight.toFixed(2)}m).`;
      else if (!eyeBoundsSane) issue = `Pose "${pose}" produced non-finite or out-of-range eye mesh bounds.`;

      const poseOk = issue === null;
      if (issue === null) {
        posesPassed++;
      } else {
        issues.push(issue);
      }

      results.push({
        pose,
        passed: poseOk,
        finiteTransforms,
        skinningIntact,
        eyeBoundsSane,
        boundsHeightMeters: Number.isFinite(boundsHeight) ? boundsHeight : 0,
        issue,
      });
    }

    // Restore original morphs, rig pose & deformation-aware bounding boxes cleanly
    controller.resetAll();
    controller.applyValues(savedMorphs);
    rigTester.setPose(savedPose);
    skeleton.prepare();
    bodyMesh.computeWorldMatrix(true);
    bodyMesh.refreshBoundingInfo({
      applySkeleton: true,
      applyMorph: true,
    });
    eyesMesh.computeWorldMatrix(true);
    eyesMesh.refreshBoundingInfo({
      applySkeleton: true,
      applyMorph: true,
    });

    let restoredCleanly = true;
    for (const spec of HUMANOID_MORPH_PARAMETERS) {
      if (Math.abs(controller.getValue(spec.id) - savedMorphs[spec.id]) > 1e-4) {
        restoredCleanly = false;
        break;
      }
    }
    if (!restoredCleanly) {
      issues.push("Failed to cleanly restore morph state after combined Morph+Rig test.");
    }

    const passed =
      posesPassed === COMBINED_TEST_POSES.length &&
      restoredCleanly &&
      issues.length === 0;

    const report: MorphRigCombinedAuditReport = {
      bodyType: controller.bodyType,
      passed,
      posesTested: COMBINED_TEST_POSES.length,
      posesPassed,
      restoredCleanly,
      anatomicalEyeAlignmentVerifiedAutomatically: false,
      results,
      issues,
    };

    if (passed) {
      Logger.info(
        "CharacterMorphTester",
        `${controller.bodyType.toUpperCase()} combined Morph+Rig audit PASSED (${posesPassed}/${COMBINED_TEST_POSES.length} poses; eyeBoundsSane=true; manual visual eye-socket check still required).`
      );
    } else {
      Logger.warn("CharacterMorphTester", `${controller.bodyType.toUpperCase()} combined Morph+Rig audit failed.`, report);
    }

    return report;
  }

  private static findExactMesh(
    meshes: readonly AbstractMesh[],
    expectedName: string
  ): AbstractMesh | null {
    for (const mesh of meshes) {
      if (
        (mesh.name === expectedName || mesh.name.startsWith(`${expectedName}_primitive`)) &&
        mesh.getVerticesData(VertexBuffer.PositionKind) !== null
      ) {
        return mesh;
      }
    }
    return null;
  }

  private static indexMeshTargets(mesh: AbstractMesh | null): {
    byName: Map<string, MorphTarget>;
    duplicates: Set<string>;
  } {
    const byName = new Map<string, MorphTarget>();
    const duplicates = new Set<string>();
    const manager = mesh?.morphTargetManager;
    if (!manager) return { byName, duplicates };

    for (let i = 0; i < manager.numTargets; i++) {
      const target = manager.getTarget(i);
      const name = target?.name ?? "";
      if (!target || !name) continue;
      if (byName.has(name)) {
        duplicates.add(name);
      } else {
        byName.set(name, target);
      }
    }
    return { byName, duplicates };
  }

  private static measureTargetDelta(
    mesh: AbstractMesh | null,
    positions: Float32Array | number[] | null
  ): { maxDelta: number; affected: number; hasNonFinite: boolean } {
    if (!positions || positions.length < 3) {
      return { maxDelta: 0, affected: 0, hasNonFinite: false };
    }
    const basePos = mesh?.getVerticesData(VertexBuffer.PositionKind) ?? null;
    if (!basePos) {
      return { maxDelta: 0, affected: 0, hasNonFinite: false };
    }
    const count = Math.min(Math.floor(positions.length / 3), Math.floor(basePos.length / 3));
    let maxDelta = 0;
    let affected = 0;
    let hasNonFinite = false;

    for (let i = 0; i < count; i++) {
      const px = positions[i * 3];
      const py = positions[i * 3 + 1];
      const pz = positions[i * 3 + 2];
      if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
        hasNonFinite = true;
        break;
      }
      const dx = px - basePos[i * 3];
      const dy = py - basePos[i * 3 + 1];
      const dz = pz - basePos[i * 3 + 2];
      const mag = Math.hypot(dx, dy, dz);
      if (mag > 0.0005) affected++;
      if (mag > maxDelta) maxDelta = mag;
    }

    return { maxDelta, affected, hasNonFinite };
  }
}
