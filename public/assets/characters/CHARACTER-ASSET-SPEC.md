# Soul's Burden — Character Base Asset Contract (02D.1)

This folder defines the original character asset pipeline. No third-party game
mesh, skeleton, animation, texture, or extracted asset is included.

## Required base GLBs

- `base/male/sb_humanoid_male_base_01.glb`
- `base/female/sb_humanoid_female_base_01.glb`

Both assets must use the shared skeleton ID `sb_humanoid_shared_v1`, be authored
in a neutral A-pose, face local +Z, use meters, and have a nominal standing
height of 1.80 m (male) / 1.68 m (female). Runtime scaling may normalize these
heights; do not bake gameplay scale into bone transforms.

## Shared skeleton

Required bone names are defined in `src/characters/CharacterAssetProfile.ts`.
The two bodies must have identical bone names, hierarchy, rest pose, and bone
roll/orientation. Additional twist/helper bones are allowed, but the required
bones must remain stable for retargeting and modular equipment.

## Morph targets

Use the canonical names in `HUMANOID_MORPH_TARGETS`. Every target must be present
on the relevant body/head mesh where it has a meaningful deformation. Slider
values are normalized to [0, 1]. A target may be neutral at 0.5; document that
mapping in the customization data rather than changing its canonical name.

## GLB conventions

- glTF 2.0 binary (.glb), Y-up, meters, +Z forward.
- Apply object transforms; keep the armature at identity where practical.
- Skin weights: maximum 4 influences per vertex, normalized to 1.0.
- Keep body, head, eyes, teeth, hair, and equipment as separable mesh objects.
- Use PBR metallic-roughness materials and embedded texture images.
- Avoid animation clips in the base body deliverable; locomotion/combat clips
  will be versioned separately and retargeted against the shared rig.
- Include a neutral bind pose and validate that shoulders, elbows, hips, and
  knees deform without collapsing.

## Performance tiers

Author a high-detail source mesh, then deliver runtime LODs (LOD0/LOD1/LOD2).
Mobile must be able to select a lower LOD and reduced texture resolution. Do not
force the highest mesh/texture tier on iPhone-class hardware.

## Current status

The runtime contract and loader/audit path are implemented. The two GLB meshes
are intentionally not fabricated: they require real sculpting, retopology,
UVs, skinning, and morph-target authoring in a 3D content pipeline.
