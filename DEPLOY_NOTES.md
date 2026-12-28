# Soul's Burden — Definitive Male Character Asset

The production character uses one stable GLB filename: `public/assets/characters/base/male/male.glb`.

## Required upload payload

- `public/assets/characters/base/male/male.glb`
- `public/assets/characters/base/male/male-manifest.json`
- `public/assets/characters/base/male/textures/skin_albedo.png`
- `public/assets/characters/base/male/textures/skin_normal.png`
- `public/assets/characters/base/male/textures/skin_orm.png`
- `public/assets/characters/base/male/textures/eye_iris_albedo.png`
- `docs/validation/male_turnaround.png`

The runtime profile, appearance controller and CI audit have been normalized to this stable path. The upload is not complete until all seven payload files are present and GitHub Actions passes.

## Compatibility contract

- glTF 2.0 binary; Y-up, +Z forward, approximately 1.80 m.
- Skeleton: `sb_humanoid_shared_v1`, 23 joints, 22 active deforming bones.
- Meshes: `sb_body_mesh` (48,588 vertices, 38 morphs) and `sb_eyes_mesh` (330 vertices, 8 morphs).
- Maximum four skin influences per vertex; normalized weights.
- Four external PBR texture maps under the stable `textures/` directory.
- Attribution and CC-BY-4.0 metadata are retained in `male-manifest.json`.

## Important

Do not deploy while the required GLB or texture files are absent. The character regression test is intentionally configured to fail on missing assets rather than silently skip validation.
