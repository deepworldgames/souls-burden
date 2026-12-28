import { Quaternion, type Bone, type Skeleton, type TransformNode } from "@babylonjs/core";
import type { HumanoidBoneName } from "./CharacterAssetProfile";

export type RigTestPoseId =
  | "bind"
  | "arms_raise"
  | "elbow_curl"
  | "combat_squat"
  | "spine_twist"
  | "walk_cycle";

interface EulerTriple {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface BoundJoint {
  readonly name: HumanoidBoneName;
  readonly node: TransformNode;
  readonly bindRotation: Quaternion;
}

const STATIC_TEST_POSES: Readonly<Record<Exclude<RigTestPoseId, "walk_cycle">, Partial<Record<HumanoidBoneName, EulerTriple>>>> = {
  bind: {},
  arms_raise: {
    clavicle_l: { x: 0, y: 0, z: 0.22 },
    upperarm_l: { x: 0, y: 0, z: 0.95 },
    clavicle_r: { x: 0, y: 0, z: -0.22 },
    upperarm_r: { x: 0, y: 0, z: -0.95 },
  },
  elbow_curl: {
    upperarm_l: { x: 0.35, y: 0, z: 0.25 },
    lowerarm_l: { x: 1.35, y: 0, z: 0 },
    hand_l: { x: 0.4, y: 0, z: 0 },
    upperarm_r: { x: 0.35, y: 0, z: -0.25 },
    lowerarm_r: { x: 1.35, y: 0, z: 0 },
    hand_r: { x: 0.4, y: 0, z: 0 },
  },
  combat_squat: {
    pelvis: { x: 0.18, y: 0, z: 0 },
    spine_01: { x: 0.12, y: 0, z: 0 },
    thigh_l: { x: -1.05, y: 0, z: 0.1 },
    calf_l: { x: 1.25, y: 0, z: 0 },
    foot_l: { x: -0.22, y: 0, z: 0 },
    thigh_r: { x: -1.05, y: 0, z: -0.1 },
    calf_r: { x: 1.25, y: 0, z: 0 },
    foot_r: { x: -0.22, y: 0, z: 0 },
    upperarm_l: { x: 0.4, y: 0, z: 0.2 },
    lowerarm_l: { x: 0.9, y: 0, z: 0 },
    upperarm_r: { x: 0.4, y: 0, z: -0.2 },
    lowerarm_r: { x: 0.9, y: 0, z: 0 },
  },
  spine_twist: {
    spine_01: { x: 0, y: 0.18, z: 0 },
    spine_02: { x: 0, y: 0.22, z: 0 },
    spine_03: { x: 0, y: 0.24, z: 0 },
    neck: { x: 0.1, y: 0.28, z: 0 },
    head: { x: 0.08, y: 0.32, z: 0 },
  },
};

/**
 * Interactive deformation inspector for `sb_humanoid_shared_v1` skeletons.
 * Drives linked glTF `TransformNode` rotations relative to their captured bind
 * pose without mutating or inventing animation clips.
 */
export class CharacterRigTester {
  private readonly joints = new Map<HumanoidBoneName, BoundJoint>();
  private readonly tmpDelta = new Quaternion();
  private readonly tmpResult = new Quaternion();
  private activePose: RigTestPoseId = "bind";
  private elapsedSec = 0;

  constructor(skeleton: Skeleton) {
    this.captureBindPose(skeleton);
  }

  private captureBindPose(skeleton: Skeleton): void {
    for (const bone of skeleton.bones) {
      const node = this.resolveJointNode(bone);
      if (!node) continue;
      if (!node.rotationQuaternion) {
        node.rotationQuaternion = Quaternion.FromEulerVector(node.rotation);
      }
      const name = bone.name as HumanoidBoneName;
      this.joints.set(name, {
        name,
        node,
        bindRotation: node.rotationQuaternion.clone(),
      });
    }
  }

  private resolveJointNode(bone: Bone): TransformNode | null {
    return bone.getTransformNode();
  }

  public setPose(pose: RigTestPoseId): void {
    this.activePose = pose;
    this.elapsedSec = 0;
    this.resetToBindPose();
    if (pose !== "walk_cycle") {
      this.applyStaticPose(STATIC_TEST_POSES[pose]);
    }
  }

  public getPose(): RigTestPoseId {
    return this.activePose;
  }

  public update(deltaSec: number): void {
    if (this.activePose !== "walk_cycle") {
      return;
    }
    this.elapsedSec += deltaSec;
    const phase = this.elapsedSec * 3.4;
    const s = Math.sin(phase);
    const c = Math.cos(phase);

    this.resetToBindPose();
    this.applyJointOffset("spine_01", 0.05, s * 0.08, 0);
    this.applyJointOffset("spine_02", 0.04, s * 0.1, 0);
    this.applyJointOffset("spine_03", 0.02, -s * 0.12, 0);
    this.applyJointOffset("head", 0, s * 0.1, 0);

    // Legs (opposite swing + knee bend + toe roll)
    this.applyJointOffset("thigh_l", s * 0.52, 0, 0);
    this.applyJointOffset("calf_l", Math.max(0, -c) * 0.78 + 0.12, 0, 0);
    this.applyJointOffset("foot_l", -s * 0.18, 0, 0);
    this.applyJointOffset("toe_l", Math.max(0, s) * -0.25, 0, 0);

    this.applyJointOffset("thigh_r", -s * 0.52, 0, 0);
    this.applyJointOffset("calf_r", Math.max(0, c) * 0.78 + 0.12, 0, 0);
    this.applyJointOffset("foot_r", s * 0.18, 0, 0);
    this.applyJointOffset("toe_r", Math.max(0, -s) * -0.25, 0, 0);

    // Arms (counter-swing with natural elbow flexion)
    this.applyJointOffset("clavicle_l", 0, 0, -0.05 + s * 0.04);
    this.applyJointOffset("upperarm_l", -s * 0.42, 0, -0.35);
    this.applyJointOffset("lowerarm_l", Math.max(0.25, 0.45 - s * 0.35), 0, 0);
    this.applyJointOffset("hand_l", 0.12, 0, 0);

    this.applyJointOffset("clavicle_r", 0, 0, 0.05 - s * 0.04);
    this.applyJointOffset("upperarm_r", s * 0.42, 0, 0.35);
    this.applyJointOffset("lowerarm_r", Math.max(0.25, 0.45 + s * 0.35), 0, 0);
    this.applyJointOffset("hand_r", 0.12, 0, 0);
  }

  public resetToBindPose(): void {
    for (const joint of this.joints.values()) {
      if (joint.node.rotationQuaternion) {
        joint.node.rotationQuaternion.copyFrom(joint.bindRotation);
      }
    }
  }

  private applyStaticPose(pose: Partial<Record<HumanoidBoneName, EulerTriple>>): void {
    for (const [boneName, euler] of Object.entries(pose)) {
      if (!euler) continue;
      this.applyJointOffset(boneName as HumanoidBoneName, euler.x, euler.y, euler.z);
    }
  }

  private applyJointOffset(boneName: HumanoidBoneName, rx: number, ry: number, rz: number): void {
    const joint = this.joints.get(boneName);
    if (!joint || !joint.node.rotationQuaternion) return;
    Quaternion.RotationYawPitchRollToRef(ry, rx, rz, this.tmpDelta);
    joint.bindRotation.multiplyToRef(this.tmpDelta, this.tmpResult);
    joint.node.rotationQuaternion.copyFrom(this.tmpResult);
  }

  public dispose(): void {
    this.resetToBindPose();
    this.joints.clear();
  }
}
