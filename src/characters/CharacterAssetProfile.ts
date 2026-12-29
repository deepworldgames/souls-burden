import {
  EYE_COORDINATED_MORPH_TARGETS,
  HUMANOID_ALL_MORPH_TARGETS,
} from "./CharacterMorphProfile";

/** Stable asset contract for the Soul's Burden humanoid character pipeline. */
/** Active body types. Extend this union (e.g. `"male" | "female"`) in a future character patch. */
export type CharacterBodyType = "male";

export interface CharacterAssetProfile {
  readonly id: string;
  readonly bodyType: CharacterBodyType;
  readonly glbUrl: string;
  readonly skeletonId: string;
  readonly bodyMeshName: string;
  readonly eyeMeshName: string;
  readonly requiredBones: readonly string[];
  readonly morphTargets: readonly string[];
  readonly eyeMorphTargets: readonly string[];
  readonly unitHeight: number;
  readonly forwardAxis: "+Z" | "-Z";
}

/**
 * Shared rig naming contract (`sb_humanoid_shared_v1`). Names are intentionally
 * engine-agnostic so Blender/glTF-authored GLBs and Babylon.js runtime code
 * share the exact same 23-bone hierarchy across male and female characters.
 */
export const HUMANOID_BODY_MESH_NAME = "sb_body_mesh" as const;
export const HUMANOID_EYES_MESH_NAME = "sb_eyes_mesh" as const;

export const HUMANOID_REQUIRED_BONES = [
  "root", "pelvis", "spine_01", "spine_02", "spine_03", "neck", "head",
  "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l",
  "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r",
  "thigh_l", "calf_l", "foot_l", "toe_l",
  "thigh_r", "calf_r", "foot_r", "toe_r",
] as const;

export type HumanoidBoneName = (typeof HUMANOID_REQUIRED_BONES)[number];

/**
 * Canonical parent-child hierarchy for `sb_humanoid_shared_v1`.
 * Enforced by `CharacterModelLoader` during runtime compatibility audits.
 */
export const HUMANOID_BONE_PARENTS: Readonly<Record<HumanoidBoneName, HumanoidBoneName | null>> = {
  root: null,
  pelvis: "root",
  spine_01: "pelvis",
  spine_02: "spine_01",
  spine_03: "spine_02",
  neck: "spine_03",
  head: "neck",
  clavicle_l: "spine_03",
  upperarm_l: "clavicle_l",
  lowerarm_l: "upperarm_l",
  hand_l: "lowerarm_l",
  clavicle_r: "spine_03",
  upperarm_r: "clavicle_r",
  lowerarm_r: "upperarm_r",
  hand_r: "lowerarm_r",
  thigh_l: "pelvis",
  calf_l: "thigh_l",
  foot_l: "calf_l",
  toe_l: "foot_l",
  thigh_r: "pelvis",
  calf_r: "thigh_r",
  foot_r: "calf_r",
  toe_r: "foot_r",
};

/**
 * Prepared IK chains & socket anchors for future Foot IK, Hand IK, Two-Bone IK,
 * Look-At, Ground Alignment, Weapon Grip, and Shield Positioning.
 */
export interface HumanoidIKChainSpec {
  readonly id: string;
  readonly rootBone: HumanoidBoneName;
  readonly midBone: HumanoidBoneName;
  readonly effectorBone: HumanoidBoneName;
  readonly tipBone?: HumanoidBoneName;
}

export const HUMANOID_IK_CHAINS: Readonly<Record<"legLeft" | "legRight" | "armLeft" | "armRight", HumanoidIKChainSpec>> = {
  legLeft: {
    id: "ik_leg_l",
    rootBone: "thigh_l",
    midBone: "calf_l",
    effectorBone: "foot_l",
    tipBone: "toe_l",
  },
  legRight: {
    id: "ik_leg_r",
    rootBone: "thigh_r",
    midBone: "calf_r",
    effectorBone: "foot_r",
    tipBone: "toe_r",
  },
  armLeft: {
    id: "ik_arm_l",
    rootBone: "upperarm_l",
    midBone: "lowerarm_l",
    effectorBone: "hand_l",
  },
  armRight: {
    id: "ik_arm_r",
    rootBone: "upperarm_r",
    midBone: "lowerarm_r",
    effectorBone: "hand_r",
  },
};

export const HUMANOID_ATTACHMENT_ANCHORS = {
  lookAtHead: "head" as HumanoidBoneName,
  lookAtNeck: "neck" as HumanoidBoneName,
  weaponGripRight: "hand_r" as HumanoidBoneName,
  shieldMountLeft: "hand_l" as HumanoidBoneName,
  rootMotion: "root" as HumanoidBoneName,
  hipsCenter: "pelvis" as HumanoidBoneName,
} as const;

export const HUMANOID_RETARGETING_SPEC = {
  skeletonId: "sb_humanoid_shared_v1",
  restPose: "A-pose",
  rootMotionBone: "root" as HumanoidBoneName,
  pelvisTranslationBone: "pelvis" as HumanoidBoneName,
  maxInfluencesPerVertex: 4,
  plannedAnimationStates: [
    "idle",
    "walk",
    "run",
    "sprint",
    "jump",
    "fall",
    "landing",
    "dodge_roll",
    "light_attack",
    "heavy_attack",
    "block",
    "parry",
    "hit_reaction",
    "death",
  ] as const,
} as const;

/** Canonical slider-to-morph names. Values are normalized to [0, 1]. */
export const HUMANOID_MORPH_TARGETS = [
  "face_jaw_width", "face_jaw_length", "face_cheek_width", "face_cheek_fullness",
  "face_brow_depth", "face_brow_height", "face_eye_size", "face_eye_spacing",
  "face_nose_width", "face_nose_length", "face_lip_fullness", "face_chin_projection",
  "body_height", "body_torso_length", "body_shoulder_width", "body_chest_depth",
  "body_waist_width", "body_hip_width", "body_arm_length", "body_leg_length",
  "body_muscle_mass", "body_fat_distribution",
] as const;

export type HumanoidMorphTarget = (typeof HUMANOID_MORPH_TARGETS)[number];

export const CHARACTER_ASSET_PROFILES: Readonly<Record<CharacterBodyType, CharacterAssetProfile>> = {
  male: {
    id: "sb_humanoid_male_rebuilt_v4",
    bodyType: "male",
    glbUrl: "/assets/characters/base/male/sb_humanoid_male_rebuilt_v4.glb",
    skeletonId: "sb_humanoid_shared_v1",
    bodyMeshName: HUMANOID_BODY_MESH_NAME,
    eyeMeshName: HUMANOID_EYES_MESH_NAME,
    requiredBones: HUMANOID_REQUIRED_BONES,
    morphTargets: HUMANOID_ALL_MORPH_TARGETS,
    eyeMorphTargets: EYE_COORDINATED_MORPH_TARGETS,
    unitHeight: 1.8,
    forwardAxis: "+Z",
  },
};
