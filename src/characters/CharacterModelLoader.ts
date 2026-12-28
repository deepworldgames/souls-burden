import {
  VertexBuffer,
  type AbstractMesh,
  type AssetContainer,
  type Bone,
  type MorphTarget,
  type MorphTargetManager,
  type Scene,
  type Skeleton,
  type TransformNode,
} from "@babylonjs/core";
import type { AssetManager } from "../core/AssetManager";
import {
  CHARACTER_ASSET_PROFILES,
  HUMANOID_BONE_PARENTS,
  HUMANOID_REQUIRED_BONES,
  type CharacterAssetProfile,
  type CharacterBodyType,
  type HumanoidBoneName,
} from "./CharacterAssetProfile";
import { Logger } from "../utils/Logger";

export interface PerMeshMorphAudit {
  readonly meshName: string;
  readonly meshFound: boolean;
  readonly hasMorphTargetManager: boolean;
  readonly expectedCount: number;
  readonly validTargetCount: number;
  readonly totalTargetCount: number;
  readonly targetNames: readonly string[];
  readonly missingTargets: readonly string[];
  readonly duplicateTargets: readonly string[];
  readonly invalidDeltaTargets: readonly string[];
  readonly nonFiniteTargets: readonly string[];
  readonly compatible: boolean;
}

export interface CharacterModelLoadResult {
  readonly profile: CharacterAssetProfile;
  readonly container: AssetContainer;
  readonly skeleton: Skeleton | null;
  readonly bodyMesh: AbstractMesh | null;
  readonly eyeMesh: AbstractMesh | null;
  readonly meshes: readonly AbstractMesh[];
  readonly skinnedMeshes: readonly AbstractMesh[];
  readonly missingBones: readonly string[];
  readonly invalidHierarchyBones: readonly string[];
  readonly skeletonBoneCount: number;
  readonly skinnedVertexCount: number;
  readonly invalidWeightVertexCount: number;
  readonly maxInfluencesPerVertex: number;
  readonly activeDeformingBoneCount: number;
  readonly bodyMorphTargetCount: number;
  readonly eyeMorphTargetCount: number;
  readonly missingBodyMorphTargets: readonly string[];
  readonly missingEyeMorphTargets: readonly string[];
  readonly duplicateBodyMorphTargets: readonly string[];
  readonly duplicateEyeMorphTargets: readonly string[];
  readonly invalidBodyMorphTargets: readonly string[];
  readonly invalidEyeMorphTargets: readonly string[];
  readonly bodyMorphCompatible: boolean;
  readonly eyeMorphCompatible: boolean;
  readonly bodyMorphAudit: PerMeshMorphAudit;
  readonly eyeMorphAudit: PerMeshMorphAudit;
  /** Backwards-compatible summary fields derived strictly from independent per-mesh audits. */
  readonly morphTargetCount: number;
  readonly morphTargetNames: readonly string[];
  readonly missingMorphTargets: readonly string[];
  readonly rigCompatible: boolean;
  readonly morphCompatible: boolean;
  readonly auditIssues: readonly string[];
  readonly compatible: boolean;
}

const WEIGHT_SUM_TOLERANCE = 0.025;
const MIN_ACTIVE_DEFORMING_BONES = 15;
const MIN_BODY_MORPH_DELTA_METERS = 0.002;
const MIN_EYE_MORPH_DELTA_METERS = 0.001;

/**
 * Loads and rigorously audits a modular humanoid GLB without owning the
 * scene's Rapier physics proxy. Compatibility requires:
 * 1. A valid Skeleton matching `sb_humanoid_shared_v1` with all 23 required bones.
 * 2. Exact anatomical parent-child hierarchy matching `HUMANOID_BONE_PARENTS`.
 * 3. Real skinned meshes with normalized `MatricesIndicesKind` / `MatricesWeightsKind`
 *    buffers across >= 15 active deforming bones.
 * 4. Independent per-mesh morph validation:
 *    - `sb_body_mesh` independently owns all 38 `HUMANOID_ALL_MORPH_TARGETS` with
 *      finite position data, no duplicates, and real geometric deformation.
 *    - `sb_eyes_mesh` independently owns all 8 `EYE_COORDINATED_MORPH_TARGETS` with
 *      finite position data, no duplicates, and real geometric deformation.
 */
export class CharacterModelLoader {
  private readonly assets: AssetManager;
  private readonly scene: Scene;
  private readonly attached = new Map<string, AssetContainer>();

  constructor(assets: AssetManager, scene: Scene) {
    this.assets = assets;
    this.scene = scene;
  }

  public async load(bodyType: CharacterBodyType, parent: TransformNode): Promise<CharacterModelLoadResult> {
    const profile = CHARACTER_ASSET_PROFILES[bodyType];
    const container = await this.assets.loadGLTF(profile.id, profile.glbUrl, this.scene);
    if (this.scene.isDisposed) throw new Error("Cannot attach character to a disposed scene.");

    // Guard against duplicate addAllToScene() calls on repeated model switches
    if (this.attached.has(profile.id)) {
      this.detach(bodyType);
    }

    container.addAllToScene();
    for (const root of container.rootNodes) {
      root.parent = parent;
    }
    this.attached.set(profile.id, container);

    const skeleton = container.skeletons[0] ?? null;
    const skeletonBoneCount = container.skeletons.reduce(
      (sum, current) => sum + current.bones.length,
      0
    );

    const boneMap = new Map<string, Bone>();
    for (const skel of container.skeletons) {
      for (const bone of skel.bones) {
        if (!boneMap.has(bone.name)) {
          boneMap.set(bone.name, bone);
        }
      }
    }

    const requiredSet = new Set<string>(HUMANOID_REQUIRED_BONES);
    const missingBones: string[] = [];
    const invalidHierarchyBones: string[] = [];
    const auditIssues: string[] = [];

    if (!skeleton) {
      auditIssues.push("No Skeleton found in imported GLB.");
    }

    for (const boneName of HUMANOID_REQUIRED_BONES) {
      const bone = boneMap.get(boneName);
      if (!bone) {
        missingBones.push(boneName);
        continue;
      }

      const expectedParent: HumanoidBoneName | null = HUMANOID_BONE_PARENTS[boneName];
      const actualParentName = this.resolveParentBoneName(bone, requiredSet);

      if (expectedParent === null) {
        if (actualParentName !== null) {
          invalidHierarchyBones.push(`${boneName} (expected root, found parent "${actualParentName}")`);
        }
      } else if (actualParentName !== expectedParent) {
        invalidHierarchyBones.push(
          `${boneName} (expected parent "${expectedParent}", found "${actualParentName ?? "none"}")`
        );
      }
    }

    if (missingBones.length > 0) {
      auditIssues.push(`Missing required bones (${missingBones.length}): ${missingBones.join(", ")}`);
    }
    if (invalidHierarchyBones.length > 0) {
      auditIssues.push(`Hierarchy mismatches (${invalidHierarchyBones.length}): ${invalidHierarchyBones.join("; ")}`);
    }

    // Audit real mesh skinning buffers & normalized vertex weights
    const skinnedMeshes: AbstractMesh[] = [];
    const activeBones = new Set<number>();
    let skinnedVertexCount = 0;
    let invalidWeightVertexCount = 0;
    let maxInfluencesPerVertex = 0;

    for (const mesh of container.meshes) {
      const meshSkeleton = mesh.skeleton;
      const indicesData = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind);
      const weightsData = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind);
      const positionsData = mesh.getVerticesData(VertexBuffer.PositionKind);

      if (!meshSkeleton || !indicesData || !weightsData || !positionsData) {
        continue;
      }

      const vertexCount = Math.floor(positionsData.length / 3);
      if (vertexCount <= 0) continue;

      const stride = Math.floor(weightsData.length / vertexCount);
      if (stride < 1 || stride > 4 || indicesData.length < vertexCount * stride) {
        auditIssues.push(`Mesh "${mesh.name}" has invalid skin buffer stride (${stride}).`);
        invalidWeightVertexCount += vertexCount;
        continue;
      }

      const maxBoneIndex = meshSkeleton.bones.length - 1;
      let meshInvalidVerts = 0;

      for (let v = 0; v < vertexCount; v++) {
        let sum = 0;
        let influences = 0;
        let vertValid = true;
        const base = v * stride;

        for (let slot = 0; slot < stride; slot++) {
          const w = weightsData[base + slot];
          const j = Math.round(indicesData[base + slot]);

          if (!Number.isFinite(w) || w < -1e-4) {
            vertValid = false;
            continue;
          }
          if (w > 1e-4) {
            influences++;
            sum += w;
            if (!Number.isFinite(j) || j < 0 || j > maxBoneIndex) {
              vertValid = false;
            } else {
              activeBones.add(j);
            }
          }
        }

        if (influences === 0 || Math.abs(sum - 1.0) > WEIGHT_SUM_TOLERANCE) {
          vertValid = false;
        }
        if (influences > maxInfluencesPerVertex) {
          maxInfluencesPerVertex = influences;
        }
        if (!vertValid) {
          meshInvalidVerts++;
        }
      }

      skinnedMeshes.push(mesh);
      skinnedVertexCount += vertexCount;
      invalidWeightVertexCount += meshInvalidVerts;

      if (meshInvalidVerts > 0) {
        auditIssues.push(
          `Mesh "${mesh.name}" has ${meshInvalidVerts}/${vertexCount} vertices with invalid or unnormalized weights.`
        );
      }
    }

    if (skinnedMeshes.length === 0 || skinnedVertexCount === 0) {
      auditIssues.push("No skinned meshes with valid JOINTS_0/WEIGHTS_0 vertex buffers found.");
    }
    if (activeBones.size < MIN_ACTIVE_DEFORMING_BONES) {
      auditIssues.push(
        `Insufficient active deforming bones (${activeBones.size} found; expected >= ${MIN_ACTIVE_DEFORMING_BONES}).`
      );
    }

    // Strict independent per-mesh lookup by exact canonical GLB mesh name
    const bodyMesh = this.findRequiredMeshByName(container.meshes, profile.bodyMeshName);
    const eyeMesh = this.findRequiredMeshByName(container.meshes, profile.eyeMeshName);

    if (bodyMesh !== null && eyeMesh !== null && bodyMesh === eyeMesh) {
      auditIssues.push(
        `Body mesh "${profile.bodyMeshName}" and eye mesh "${profile.eyeMeshName}" resolved to the same mesh instance.`
      );
    }

    const bodyMorphAudit = this.auditMeshMorphTargets(
      bodyMesh,
      profile.bodyMeshName,
      profile.morphTargets,
      MIN_BODY_MORPH_DELTA_METERS,
      auditIssues
    );

    const eyeMorphAudit = this.auditMeshMorphTargets(
      eyeMesh !== bodyMesh ? eyeMesh : null,
      profile.eyeMeshName,
      profile.eyeMorphTargets,
      MIN_EYE_MORPH_DELTA_METERS,
      auditIssues
    );

    const bodyMorphCompatible = bodyMorphAudit.compatible;
    const eyeMorphCompatible = eyeMorphAudit.compatible;
    const morphCompatible =
      bodyMesh !== eyeMesh && bodyMorphCompatible && eyeMorphCompatible;

    const missingMorphTargets = [
      ...bodyMorphAudit.missingTargets.map((t) => `${profile.bodyMeshName}:${t}`),
      ...eyeMorphAudit.missingTargets.map((t) => `${profile.eyeMeshName}:${t}`),
    ];

    const rigCompatible =
      skeleton !== null &&
      missingBones.length === 0 &&
      invalidHierarchyBones.length === 0 &&
      skinnedMeshes.length > 0 &&
      skinnedVertexCount > 0 &&
      invalidWeightVertexCount === 0 &&
      maxInfluencesPerVertex <= 4 &&
      activeBones.size >= MIN_ACTIVE_DEFORMING_BONES;

    const compatible = rigCompatible && morphCompatible;

    const result: CharacterModelLoadResult = {
      profile,
      container,
      skeleton,
      bodyMesh,
      eyeMesh,
      meshes: container.meshes,
      skinnedMeshes,
      missingBones,
      invalidHierarchyBones,
      skeletonBoneCount,
      skinnedVertexCount,
      invalidWeightVertexCount,
      maxInfluencesPerVertex,
      activeDeformingBoneCount: activeBones.size,
      bodyMorphTargetCount: bodyMorphAudit.validTargetCount,
      eyeMorphTargetCount: eyeMorphAudit.validTargetCount,
      missingBodyMorphTargets: bodyMorphAudit.missingTargets,
      missingEyeMorphTargets: eyeMorphAudit.missingTargets,
      duplicateBodyMorphTargets: bodyMorphAudit.duplicateTargets,
      duplicateEyeMorphTargets: eyeMorphAudit.duplicateTargets,
      invalidBodyMorphTargets: [
        ...bodyMorphAudit.invalidDeltaTargets,
        ...bodyMorphAudit.nonFiniteTargets,
      ],
      invalidEyeMorphTargets: [
        ...eyeMorphAudit.invalidDeltaTargets,
        ...eyeMorphAudit.nonFiniteTargets,
      ],
      bodyMorphCompatible,
      eyeMorphCompatible,
      bodyMorphAudit,
      eyeMorphAudit,
      morphTargetCount: bodyMorphAudit.validTargetCount,
      morphTargetNames: bodyMorphAudit.targetNames,
      missingMorphTargets,
      rigCompatible,
      morphCompatible,
      auditIssues,
      compatible,
    };

    if (!result.compatible) {
      Logger.warn(
        "CharacterModelLoader",
        `Character asset ${profile.id} failed ${profile.skeletonId} rig & per-mesh morph audit.`,
        {
          skeletons: container.skeletons.length,
          missingBones,
          invalidHierarchyBones,
          rigCompatible,
          bodyMorphCompatible,
          eyeMorphCompatible,
          bodyMorphTargetCount: bodyMorphAudit.validTargetCount,
          eyeMorphTargetCount: eyeMorphAudit.validTargetCount,
          missingBodyMorphTargets: bodyMorphAudit.missingTargets,
          missingEyeMorphTargets: eyeMorphAudit.missingTargets,
          auditIssues,
        }
      );
    } else {
      Logger.info("CharacterModelLoader", `Loaded verified ${bodyType} humanoid (${profile.skeletonId}).`, {
        bones: result.skeletonBoneCount,
        skinnedMeshes: skinnedMeshes.length,
        skinnedVertices: skinnedVertexCount,
        activeDeformingBones: activeBones.size,
        bodyMorphs: `${bodyMorphAudit.validTargetCount}/${bodyMorphAudit.expectedCount}`,
        eyeMorphs: `${eyeMorphAudit.validTargetCount}/${eyeMorphAudit.expectedCount}`,
      });
    }
    return result;
  }

  private findRequiredMeshByName(
    meshes: readonly AbstractMesh[],
    expectedName: string
  ): AbstractMesh | null {
    // Match exact GLB mesh name (or Babylon primitive suffix `expectedName_primitive0`)
    // and ensure the mesh actually owns vertex position geometry.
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

  private auditMeshMorphTargets(
    mesh: AbstractMesh | null,
    expectedMeshName: string,
    requiredTargets: readonly string[],
    minDeltaMeters: number,
    auditIssues: string[]
  ): PerMeshMorphAudit {
    const missingTargets: string[] = [];
    const duplicateTargets: string[] = [];
    const invalidDeltaTargets: string[] = [];
    const nonFiniteTargets: string[] = [];
    const targetNames: string[] = [];

    if (!mesh) {
      auditIssues.push(`Required mesh "${expectedMeshName}" was not found in GLB.`);
      return {
        meshName: expectedMeshName,
        meshFound: false,
        hasMorphTargetManager: false,
        expectedCount: requiredTargets.length,
        validTargetCount: 0,
        totalTargetCount: 0,
        targetNames,
        missingTargets: [...requiredTargets],
        duplicateTargets,
        invalidDeltaTargets,
        nonFiniteTargets,
        compatible: false,
      };
    }

    const manager = mesh.morphTargetManager;
    if (!manager) {
      auditIssues.push(`Mesh "${mesh.name}" has no MorphTargetManager.`);
      return {
        meshName: mesh.name,
        meshFound: true,
        hasMorphTargetManager: false,
        expectedCount: requiredTargets.length,
        validTargetCount: 0,
        totalTargetCount: 0,
        targetNames,
        missingTargets: [...requiredTargets],
        duplicateTargets,
        invalidDeltaTargets,
        nonFiniteTargets,
        compatible: false,
      };
    }

    const targetsByName = new Map<string, MorphTarget>();
    const duplicateSet = new Set<string>();

    for (let i = 0; i < manager.numTargets; i++) {
      const target = manager.getTarget(i);
      const name = target?.name ?? "";
      if (!target || !name) continue;
      targetNames.push(name);
      if (targetsByName.has(name)) {
        duplicateSet.add(name);
      } else {
        targetsByName.set(name, target);
      }
    }

    const basePositions = mesh.getVerticesData(VertexBuffer.PositionKind);
    let validTargetCount = 0;

    for (const requiredName of requiredTargets) {
      if (duplicateSet.has(requiredName)) {
        duplicateTargets.push(requiredName);
      }

      const target = targetsByName.get(requiredName);
      if (!target) {
        missingTargets.push(requiredName);
        continue;
      }

      const targetPositions = target.getPositions();
      if (!targetPositions || targetPositions.length < 3 || !basePositions) {
        invalidDeltaTargets.push(requiredName);
        continue;
      }

      const vertCount = Math.min(
        Math.floor(targetPositions.length / 3),
        Math.floor(basePositions.length / 3)
      );
      if (vertCount <= 0) {
        invalidDeltaTargets.push(requiredName);
        continue;
      }

      let maxDelta = 0;
      let affectedVerts = 0;
      let finite = true;

      for (let v = 0; v < vertCount; v++) {
        const px = targetPositions[v * 3];
        const py = targetPositions[v * 3 + 1];
        const pz = targetPositions[v * 3 + 2];
        if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
          finite = false;
          break;
        }
        const dx = px - basePositions[v * 3];
        const dy = py - basePositions[v * 3 + 1];
        const dz = pz - basePositions[v * 3 + 2];
        const mag = Math.hypot(dx, dy, dz);
        if (mag > 0.0005) affectedVerts++;
        if (mag > maxDelta) maxDelta = mag;
      }

      if (!finite) {
        nonFiniteTargets.push(requiredName);
      } else if (maxDelta < minDeltaMeters || affectedVerts === 0) {
        invalidDeltaTargets.push(requiredName);
      } else if (!duplicateSet.has(requiredName)) {
        validTargetCount++;
      }
    }

    if (missingTargets.length > 0) {
      auditIssues.push(
        `Mesh "${mesh.name}" missing ${missingTargets.length}/${requiredTargets.length} required morph targets: ${missingTargets.slice(0, 6).join(", ")}${missingTargets.length > 6 ? "..." : ""}`
      );
    }
    if (duplicateTargets.length > 0) {
      auditIssues.push(
        `Mesh "${mesh.name}" has duplicate morph target identifiers: ${duplicateTargets.join(", ")}`
      );
    }
    if (nonFiniteTargets.length > 0) {
      auditIssues.push(
        `Mesh "${mesh.name}" has non-finite morph target positions: ${nonFiniteTargets.join(", ")}`
      );
    }
    if (invalidDeltaTargets.length > 0) {
      auditIssues.push(
        `Mesh "${mesh.name}" has morph targets with negligible/empty geometry delta: ${invalidDeltaTargets.join(", ")}`
      );
    }

    const compatible =
      missingTargets.length === 0 &&
      duplicateTargets.length === 0 &&
      nonFiniteTargets.length === 0 &&
      invalidDeltaTargets.length === 0 &&
      validTargetCount === requiredTargets.length;

    return {
      meshName: mesh.name,
      meshFound: true,
      hasMorphTargetManager: true,
      expectedCount: requiredTargets.length,
      validTargetCount,
      totalTargetCount: manager.numTargets,
      targetNames,
      missingTargets,
      duplicateTargets,
      invalidDeltaTargets,
      nonFiniteTargets,
      compatible,
    };
  }

  private resolveParentBoneName(bone: Bone, requiredSet: Set<string>): string | null {
    const boneParent = bone.getParent();
    if (boneParent && requiredSet.has(boneParent.name)) {
      return boneParent.name;
    }
    const tnParent = bone.getTransformNode()?.parent;
    if (tnParent && requiredSet.has(tnParent.name)) {
      return tnParent.name;
    }
    return null;
  }

  public setMorph(mesh: AbstractMesh, targetName: string, value: number): boolean {
    const manager: MorphTargetManager | null = mesh.morphTargetManager;
    if (!manager) return false;
    const target = manager.getTargetByName(targetName);
    if (!target) return false;
    target.influence = Math.max(-1, Math.min(1, value));
    return true;
  }

  public detach(bodyType: CharacterBodyType): void {
    const profile = CHARACTER_ASSET_PROFILES[bodyType];
    const container = this.attached.get(profile.id);
    if (!container) return;
    for (const root of container.rootNodes) {
      root.parent = null;
    }
    container.removeAllFromScene();
    this.attached.delete(profile.id);
  }

  public detachAll(): void {
    for (const bodyType of Object.keys(CHARACTER_ASSET_PROFILES) as CharacterBodyType[]) this.detach(bodyType);
  }
}
