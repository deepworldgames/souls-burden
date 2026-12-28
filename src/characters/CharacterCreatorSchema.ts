import type { HumanoidMorphTargetId } from "./CharacterMorphProfile";

export type CreatorCategoryId =
  | "corpo"
  | "rosto"
  | "olhos"
  | "nariz"
  | "boca"
  | "sobrancelhas"
  | "cabelo"
  | "pele";

export interface CreatorCategorySpec {
  readonly id: CreatorCategoryId;
  readonly label: string;
  readonly cameraFocus: "full_body" | "head_closeup";
}

export const CREATOR_CATEGORIES: readonly CreatorCategorySpec[] = [
  { id: "corpo", label: "Corpo", cameraFocus: "full_body" },
  { id: "rosto", label: "Rosto", cameraFocus: "head_closeup" },
  { id: "olhos", label: "Olhos", cameraFocus: "head_closeup" },
  { id: "nariz", label: "Nariz", cameraFocus: "head_closeup" },
  { id: "boca", label: "Boca", cameraFocus: "head_closeup" },
  { id: "sobrancelhas", label: "Sobrancelhas", cameraFocus: "head_closeup" },
  { id: "cabelo", label: "Cabelo", cameraFocus: "head_closeup" },
  { id: "pele", label: "Pele", cameraFocus: "full_body" },
];

export type CreatorControlBinding =
  | {
      readonly id: string;
      readonly label: string;
      readonly category: CreatorCategoryId;
      readonly kind: "morph";
      readonly morphId: HumanoidMorphTargetId;
      readonly min: number;
      readonly max: number;
      readonly defaultValue: number;
    }
  | {
      readonly id: string;
      readonly label: string;
      readonly category: CreatorCategoryId;
      readonly kind: "color";
      readonly materialKey: "skinToneHex" | "irisColorHex" | "hairColorHex" | "eyebrowColorHex";
      readonly defaultValue: string;
    }
  | {
      readonly id: string;
      readonly label: string;
      readonly category: CreatorCategoryId;
      readonly kind: "material_scalar";
      readonly materialKey: "skinRoughness" | "subsurfaceIntensity" | "hairLengthScale" | "eyebrowThickness";
      readonly min: number;
      readonly max: number;
      readonly defaultValue: number;
    }
  | {
      readonly id: string;
      readonly label: string;
      readonly category: CreatorCategoryId;
      readonly kind: "preset";
      readonly presetKey: "hairStyle";
      readonly options: readonly string[];
      readonly defaultValue: string;
    };

export const CREATOR_CONTROLS: readonly CreatorControlBinding[] = [
  // 1. CORPO
  { id: "body_height", label: "Altura", category: "corpo", kind: "morph", morphId: "body_height", min: 0, max: 1, defaultValue: 0.5 },
  { id: "body_shoulder_width", label: "Largura dos Ombros", category: "corpo", kind: "morph", morphId: "body_shoulder_width", min: 0, max: 1, defaultValue: 0.5 },
  { id: "body_chest_depth", label: "Volume do Peito", category: "corpo", kind: "morph", morphId: "body_chest_depth", min: 0, max: 1, defaultValue: 0.5 },
  { id: "body_waist_width", label: "Largura da Cintura", category: "corpo", kind: "morph", morphId: "body_waist_width", min: 0, max: 1, defaultValue: 0.5 },
  { id: "body_abdomen_volume", label: "Volume Abdominal", category: "corpo", kind: "morph", morphId: "body_abdomen_volume", min: 0, max: 1, defaultValue: 0.5 },
  { id: "body_hip_width", label: "Largura do Quadril", category: "corpo", kind: "morph", morphId: "body_hip_width", min: 0, max: 1, defaultValue: 0.5 },
  { id: "body_biceps_volume", label: "Volume dos Braços", category: "corpo", kind: "morph", morphId: "body_biceps_volume", min: 0, max: 1, defaultValue: 0.5 },
  { id: "body_forearm_width", label: "Espessura dos Antebraços", category: "corpo", kind: "morph", morphId: "body_forearm_width", min: 0, max: 1, defaultValue: 0.5 },
  { id: "body_leg_length", label: "Comprimento das Pernas", category: "corpo", kind: "morph", morphId: "body_leg_length", min: 0, max: 1, defaultValue: 0.5 },
  { id: "body_thigh_width", label: "Espessura das Coxas", category: "corpo", kind: "morph", morphId: "body_thigh_width", min: 0, max: 1, defaultValue: 0.5 },
  { id: "body_calf_width", label: "Panturrilhas", category: "corpo", kind: "morph", morphId: "body_calf_width", min: 0, max: 1, defaultValue: 0.5 },

  // 2. ROSTO
  { id: "face_forehead_width", label: "Largura do Rosto / Testa", category: "rosto", kind: "morph", morphId: "face_forehead_width", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_forehead_height", label: "Altura do Rosto / Testa", category: "rosto", kind: "morph", morphId: "face_forehead_height", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_jaw_width", label: "Largura da Mandíbula", category: "rosto", kind: "morph", morphId: "face_jaw_width", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_jaw_angle", label: "Formato da Mandíbula", category: "rosto", kind: "morph", morphId: "face_jaw_angle", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_chin_projection", label: "Projeção do Queixo", category: "rosto", kind: "morph", morphId: "face_chin_projection", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_cheek_fullness", label: "Volume das Bochechas", category: "rosto", kind: "morph", morphId: "face_cheek_fullness", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_cheek_width", label: "Largura das Maçãs", category: "rosto", kind: "morph", morphId: "face_cheek_width", min: 0, max: 1, defaultValue: 0.5 },

  // 3. OLHOS
  { id: "face_eye_size", label: "Tamanho dos Olhos", category: "olhos", kind: "morph", morphId: "face_eye_size", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_eye_spacing", label: "Distância entre Olhos", category: "olhos", kind: "morph", morphId: "face_eye_spacing", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_eye_height", label: "Altura dos Olhos", category: "olhos", kind: "morph", morphId: "face_eye_height", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_eye_tilt", label: "Inclinação", category: "olhos", kind: "morph", morphId: "face_eye_tilt", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_brow_depth", label: "Profundidade Orbital", category: "olhos", kind: "morph", morphId: "face_brow_depth", min: 0, max: 1, defaultValue: 0.5 },
  { id: "iris_color", label: "Cor da Íris", category: "olhos", kind: "color", materialKey: "irisColorHex", defaultValue: "#4b6e56" },

  // 4. NARIZ
  { id: "face_nose_length", label: "Comprimento", category: "nariz", kind: "morph", morphId: "face_nose_length", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_nose_width", label: "Largura", category: "nariz", kind: "morph", morphId: "face_nose_width", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_nose_bridge", label: "Ponte / Projeção Nasal", category: "nariz", kind: "morph", morphId: "face_nose_bridge", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_nose_tip", label: "Formato da Ponta", category: "nariz", kind: "morph", morphId: "face_nose_tip", min: 0, max: 1, defaultValue: 0.5 },

  // 5. BOCA
  { id: "face_mouth_width", label: "Largura da Boca", category: "boca", kind: "morph", morphId: "face_mouth_width", min: 0, max: 1, defaultValue: 0.5 },
  { id: "face_lip_fullness", label: "Volume dos Lábios", category: "boca", kind: "morph", morphId: "face_lip_fullness", min: 0, max: 1, defaultValue: 0.5 },

  // 6. SOBRANCELHAS
  { id: "face_brow_height", label: "Altura das Sobrancelhas", category: "sobrancelhas", kind: "morph", morphId: "face_brow_height", min: 0, max: 1, defaultValue: 0.5 },
  { id: "eyebrow_thickness", label: "Espessura", category: "sobrancelhas", kind: "material_scalar", materialKey: "eyebrowThickness", min: 0.6, max: 1.5, defaultValue: 1.0 },
  { id: "eyebrow_color", label: "Cor das Sobrancelhas", category: "sobrancelhas", kind: "color", materialKey: "eyebrowColorHex", defaultValue: "#2a201a" },

  // 7. CABELO
  { id: "hair_style", label: "Estilo de Cabelo", category: "cabelo", kind: "preset", presetKey: "hairStyle", options: ["Curto Clássico", "Médio Guerreiro", "Longo Solto", "Raspado"], defaultValue: "Curto Clássico" },
  { id: "hair_color", label: "Cor do Cabelo", category: "cabelo", kind: "color", materialKey: "hairColorHex", defaultValue: "#2a201a" },
  { id: "hair_length", label: "Comprimento", category: "cabelo", kind: "material_scalar", materialKey: "hairLengthScale", min: 0.75, max: 1.35, defaultValue: 1.0 },

  // 8. PELE
  { id: "skin_tone", label: "Tonalidade da Pele", category: "pele", kind: "color", materialKey: "skinToneHex", defaultValue: "#ebd0be" },
  { id: "skin_roughness", label: "Rugosidade / Brilho", category: "pele", kind: "material_scalar", materialKey: "skinRoughness", min: 0.35, max: 0.8, defaultValue: 0.52 },
  { id: "subsurface_intensity", label: "Translucidez (SSS)", category: "pele", kind: "material_scalar", materialKey: "subsurfaceIntensity", min: 0.0, max: 0.6, defaultValue: 0.28 },
];
