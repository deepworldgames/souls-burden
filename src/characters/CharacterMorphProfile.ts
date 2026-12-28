import type { CharacterBodyType } from "./CharacterAssetProfile";

export type MorphDomain = "face" | "body";

export type MorphCategoryId =
  | "head_face"
  | "jaw_chin"
  | "eyes_brows"
  | "nose"
  | "mouth_lips"
  | "torso"
  | "arms"
  | "legs"
  | "proportions"
  | "body_mass";

export interface MorphCategorySpec {
  readonly id: MorphCategoryId;
  readonly label: string;
  readonly domain: MorphDomain;
}

/**
 * Complete list of all 38 real glTF 2.0 morph targets baked into both
 * `sb_humanoid_male_base_01.glb` and `sb_humanoid_female_base_01.glb`:
 * - First 22 preserve exact Module 02D.1 canonical identifiers
 * - Additional 16 expand facial & body sculpting fidelity (Module 02D.4)
 */
export const HUMANOID_EXTENDED_MORPH_TARGETS = [
  "face_forehead_width",
  "face_forehead_height",
  "face_jaw_angle",
  "face_chin_width",
  "face_eye_height",
  "face_eye_tilt",
  "face_nose_bridge",
  "face_nose_tip",
  "face_mouth_width",
  "body_neck_width",
  "body_biceps_volume",
  "body_forearm_width",
  "body_abdomen_volume",
  "body_glute_volume",
  "body_thigh_width",
  "body_calf_width",
] as const;

export const HUMANOID_ALL_MORPH_TARGETS = [
  "face_jaw_width",
  "face_jaw_length",
  "face_cheek_width",
  "face_cheek_fullness",
  "face_brow_depth",
  "face_brow_height",
  "face_eye_size",
  "face_eye_spacing",
  "face_nose_width",
  "face_nose_length",
  "face_lip_fullness",
  "face_chin_projection",
  "body_height",
  "body_torso_length",
  "body_shoulder_width",
  "body_chest_depth",
  "body_waist_width",
  "body_hip_width",
  "body_arm_length",
  "body_leg_length",
  "body_muscle_mass",
  "body_fat_distribution",
  ...HUMANOID_EXTENDED_MORPH_TARGETS,
] as const;

export type HumanoidMorphTargetId = (typeof HUMANOID_ALL_MORPH_TARGETS)[number];

/** Morph targets synchronized across both `sb_body_mesh` and `sb_eyes_mesh`. */
export const EYE_COORDINATED_MORPH_TARGETS: readonly HumanoidMorphTargetId[] = [
  "face_eye_size",
  "face_eye_spacing",
  "face_eye_height",
  "face_eye_tilt",
  "face_brow_depth",
  "body_height",
  "body_torso_length",
  "body_leg_length",
];

export interface MorphParameterSpec {
  readonly id: HumanoidMorphTargetId;
  readonly label: string;
  readonly category: MorphCategoryId;
  readonly domain: MorphDomain;
  readonly min: number;
  readonly max: number;
  readonly defaultValue: number;
  readonly eyeCoordinated: boolean;
  readonly canonical02D1: boolean;
  /** Per-body influence multiplier (preserves distinct male/female anatomical ranges). */
  readonly bodyScale: Readonly<Record<CharacterBodyType, number>>;
}

export const HUMANOID_MORPH_CATEGORIES: readonly MorphCategorySpec[] = [
  { id: "head_face", label: "Cabeça e Rosto", domain: "face" },
  { id: "jaw_chin", label: "Mandíbula e Queixo", domain: "face" },
  { id: "eyes_brows", label: "Olhos e Sobrancelhas", domain: "face" },
  { id: "nose", label: "Nariz", domain: "face" },
  { id: "mouth_lips", label: "Boca e Lábios", domain: "face" },
  { id: "torso", label: "Tronco", domain: "body" },
  { id: "arms", label: "Braços", domain: "body" },
  { id: "legs", label: "Pernas", domain: "body" },
  { id: "proportions", label: "Proporções Gerais", domain: "body" },
  { id: "body_mass", label: "Massa Corporal", domain: "body" },
];

const STD_SCALE = { male: 1.0 } as const;

export const HUMANOID_MORPH_PARAMETERS: readonly MorphParameterSpec[] = [
  // 1. Cabeça e Rosto
  { id: "face_forehead_height", label: "Altura da Testa", category: "head_face", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: STD_SCALE },
  { id: "face_cheek_width", label: "Largura das Maçãs", category: "head_face", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "face_cheek_fullness", label: "Volume das Bochechas", category: "head_face", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: STD_SCALE },

  // 2. Mandíbula e Queixo
  { id: "face_jaw_width", label: "Largura da Mandíbula", category: "jaw_chin", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: { male: 1.05 } },
  { id: "face_jaw_length", label: "Comprimento da Mandíbula", category: "jaw_chin", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "face_jaw_angle", label: "Ângulo da Mandíbula", category: "jaw_chin", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: { male: 1.05 } },
  { id: "face_chin_projection", label: "Projeção do Queixo", category: "jaw_chin", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "face_chin_width", label: "Largura do Queixo", category: "jaw_chin", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: { male: 1.05 } },

  // 3. Olhos e Sobrancelhas
  { id: "face_eye_size", label: "Tamanho dos Olhos", category: "eyes_brows", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: true, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "face_eye_spacing", label: "Distância dos Olhos", category: "eyes_brows", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: true, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "face_eye_height", label: "Altura dos Olhos", category: "eyes_brows", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: true, canonical02D1: false, bodyScale: STD_SCALE },
  { id: "face_eye_tilt", label: "Inclinação dos Olhos", category: "eyes_brows", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: true, canonical02D1: false, bodyScale: STD_SCALE },
  { id: "face_brow_depth", label: "Profundidade da Sobrancelha", category: "eyes_brows", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: true, canonical02D1: true, bodyScale: { male: 1.05 } },
  { id: "face_brow_height", label: "Altura da Sobrancelha", category: "eyes_brows", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "face_forehead_width", label: "Largura da Testa", category: "eyes_brows", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: STD_SCALE },

  // 4. Nariz
  { id: "face_nose_width", label: "Largura do Nariz", category: "nose", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "face_nose_length", label: "Comprimento do Nariz", category: "nose", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "face_nose_bridge", label: "Ponte Nasal", category: "nose", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: STD_SCALE },
  { id: "face_nose_tip", label: "Ponta do Nariz", category: "nose", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: STD_SCALE },

  // 5. Boca e Lábios
  { id: "face_lip_fullness", label: "Volume dos Lábios", category: "mouth_lips", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "face_mouth_width", label: "Largura da Boca", category: "mouth_lips", domain: "face", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: STD_SCALE },

  // 6. Tronco
  { id: "body_shoulder_width", label: "Largura dos Ombros", category: "torso", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: { male: 1.05 } },
  { id: "body_chest_depth", label: "Profundidade do Tórax", category: "torso", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "body_waist_width", label: "Largura da Cintura", category: "torso", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "body_abdomen_volume", label: "Volume Abdominal", category: "torso", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: STD_SCALE },

  // 7. Braços
  { id: "body_arm_length", label: "Comprimento dos Braços", category: "arms", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "body_biceps_volume", label: "Volume dos Bíceps", category: "arms", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: { male: 1.05 } },
  { id: "body_forearm_width", label: "Espessura dos Antebraços", category: "arms", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: STD_SCALE },

  // 8. Pernas
  { id: "body_hip_width", label: "Largura do Quadril", category: "legs", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: { male: 0.95 } },
  { id: "body_glute_volume", label: "Volume dos Glúteos", category: "legs", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: { male: 0.95 } },
  { id: "body_thigh_width", label: "Largura das Coxas", category: "legs", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: STD_SCALE },
  { id: "body_calf_width", label: "Volume das Panturrilhas", category: "legs", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: STD_SCALE },
  { id: "body_leg_length", label: "Comprimento das Pernas", category: "legs", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: true, canonical02D1: true, bodyScale: STD_SCALE },

  // 9. Proporções Gerais
  { id: "body_height", label: "Altura Total", category: "proportions", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: true, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "body_torso_length", label: "Comprimento do Tronco", category: "proportions", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: true, canonical02D1: true, bodyScale: STD_SCALE },
  { id: "body_neck_width", label: "Largura do Pescoço", category: "proportions", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: false, bodyScale: STD_SCALE },

  // 10. Massa Corporal
  { id: "body_muscle_mass", label: "Massa Muscular", category: "body_mass", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: { male: 1.05 } },
  { id: "body_fat_distribution", label: "Distribuição de Gordura", category: "body_mass", domain: "body", min: 0, max: 1, defaultValue: 0.5, eyeCoordinated: false, canonical02D1: true, bodyScale: STD_SCALE },
];

export const MORPH_PARAMETER_BY_ID: ReadonlyMap<HumanoidMorphTargetId, MorphParameterSpec> = new Map(
  HUMANOID_MORPH_PARAMETERS.map((spec) => [spec.id, spec])
);

export type CharacterMorphPresetId = "default" | "heavy_warden" | "gaunt_ascetic" | "lithe_stalker";

export interface CharacterMorphPreset {
  readonly id: CharacterMorphPresetId;
  readonly label: string;
  readonly values: Partial<Record<HumanoidMorphTargetId, number>>;
}

/** Curated dark-fantasy validation presets proving visually distinct silhouettes from one base mesh. */
export const CHARACTER_MORPH_PRESETS: readonly CharacterMorphPreset[] = [
  {
    id: "default",
    label: "Padrão (Neutro)",
    values: {},
  },
  {
    id: "heavy_warden",
    label: "Guardião Colossal",
    values: {
      body_height: 0.92,
      body_shoulder_width: 0.95,
      body_chest_depth: 0.88,
      body_muscle_mass: 0.96,
      body_neck_width: 0.88,
      body_biceps_volume: 0.92,
      body_forearm_width: 0.86,
      body_thigh_width: 0.85,
      body_calf_width: 0.82,
      face_jaw_width: 0.92,
      face_jaw_angle: 0.95,
      face_chin_width: 0.85,
      face_brow_depth: 0.92,
      face_nose_bridge: 0.82,
    },
  },
  {
    id: "gaunt_ascetic",
    label: "Asceta Espectral",
    values: {
      body_height: 0.85,
      body_torso_length: 0.78,
      body_leg_length: 0.84,
      body_arm_length: 0.82,
      body_shoulder_width: 0.16,
      body_waist_width: 0.15,
      body_muscle_mass: 0.12,
      body_fat_distribution: 0.08,
      face_jaw_width: 0.14,
      face_jaw_length: 0.86,
      face_cheek_fullness: 0.08,
      face_cheek_width: 0.82,
      face_eye_size: 0.78,
      face_brow_depth: 0.82,
      face_nose_length: 0.84,
      face_nose_width: 0.18,
    },
  },
  {
    id: "lithe_stalker",
    label: "Caçador Ágil",
    values: {
      body_height: 0.34,
      body_leg_length: 0.72,
      body_waist_width: 0.22,
      body_hip_width: 0.74,
      body_glute_volume: 0.76,
      body_muscle_mass: 0.64,
      body_fat_distribution: 0.26,
      face_eye_size: 0.74,
      face_eye_tilt: 0.8,
      face_cheek_width: 0.72,
      face_jaw_width: 0.28,
      face_chin_projection: 0.64,
      face_lip_fullness: 0.74,
      face_nose_tip: 0.68,
    },
  },
];

export function getMorphParametersByCategory(category: MorphCategoryId): MorphParameterSpec[] {
  return HUMANOID_MORPH_PARAMETERS.filter((spec) => spec.category === category);
}
