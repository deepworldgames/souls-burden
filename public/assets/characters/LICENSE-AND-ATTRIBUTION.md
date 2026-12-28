# Character Base Models — License & Attribution Registry

## Male Base Body (`public/assets/characters/base/male/sb_humanoid_male_base_01.glb`)
- **Original Title:** Male body base mesh (highpoly)
- **Original Author:** Mandrake (https://sketchfab.com/mandrake_3d)
- **Source URL:** https://sketchfab.com/3d-models/male-body-base-mesh-highpoly-9311f4f8fa1a4fe4bb0027ff7e8fd795
- **License:** Creative Commons Attribution 4.0 International (**CC-BY-4.0**, http://creativecommons.org/licenses/by/4.0/)
- **Modifications by DeepWorld Games:** Welded 5 Sketchfab 16-bit splits into a single continuous mesh, adaptively retopologized to 13,392 vertices / 27,248 triangles for mobile real-time use, normalized to 1.80m (+Y up, +Z forward, A-pose), generated UVs, added `sb_eyes_mesh`, rigged to `sb_humanoid_shared_v1` (23 bones), painted anatomical skin weights, and authored 38 body + 8 eye morph targets.

## Female Base Body (`public/assets/characters/base/female/sb_humanoid_female_base_01.glb`)
- **Source Files:** `candidates/female/female_base_mesh.glb` and `female_base_mesh.fbx`
- **License Audit Finding:** Neither the GLB JSON chunk nor the FBX binary metadata (`Creator: Blender Foundation`) declares an author or usage license.
- **Compliance Policy:** **PENDING LICENSE VERIFICATION.** Integrated locally for technical development and QA only. **Do NOT publish or redistribute publicly** (including public GitHub Pages releases) until written license clearance or a verified CC0/CC-BY/commercial license is documented here.

## Legacy Backup (`public/assets/characters/backup/v02d4/`)
- Original procedural parametric base meshes from Module 02D.4 (`v02d4.glb`) preserved for instant rollback if needed.
