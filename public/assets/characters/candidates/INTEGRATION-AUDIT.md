# Soul's Burden — Candidate Body Asset Audit

Status: **STAGED / NOT RUNTIME-INTEGRATED**

The newly supplied male and female models are preserved under `public/assets/characters/candidates/`. The runtime profiles still point to the existing, validated `base/male/` and `base/female/` GLBs. This is intentional: replacing the runtime GLBs before rigging and deformation validation would break the current character contract.

## Existing runtime contract

- Shared skeleton: `sb_humanoid_shared_v1`, 23 named bones.
- Body mesh: `sb_body_mesh`, skinned, normalized weights, maximum 4 influences per vertex.
- Eyes mesh: `sb_eyes_mesh`, independently skinned.
- Body morphs: 38 targets; eye morphs: 8 coordinated targets.
- Coordinate convention: +Y up, +Z forward; male reference height 1.80 m, female 1.68 m.
- Runtime loader validates bone names/hierarchy, skin weights, active deforming bones, and per-mesh morph deltas.

## Supplied male candidate

File: `male/male_body_base_mesh_highpoly.glb`

- GLB 2.0; 5 mesh primitives/objects; approximately 320,630 source vertices and 475,650 triangles (sum of source primitive counts).
- No skin, no skeleton, no animations, no morph targets, no UV accessor reported in the source GLB primitives.
- Source node includes an axis conversion matrix; raw geometry is approximately 7.31 units tall in its transformed scene bounds, so scale and orientation must be normalized before rigging.
- Sketchfab metadata identifies author Mandrake, source model `Male body base mesh (highpoly)`, and license CC-BY-4.0. Preserve attribution when redistributing.

## Supplied female candidate

Files: `female/female_base_mesh.glb`, `.fbx`, and preview PNG.

- GLB 2.0; one mesh primitive; 18,614 vertices and 30,000 triangles.
- No skin, no skeleton, no animations, no morph targets.
- UV coordinates are present in the supplied GLB.
- Approximate scene height: 2.0 units; target runtime height is 1.68 m, subject to visual alignment and pose normalization.
- The supplied archive did not include explicit author/license metadata. Confirm the source license and attribution before public redistribution.

## Required work before runtime replacement

1. Inspect and normalize each source mesh (axis, scale, origin, A-pose, normals, topology, material slots, UVs).
2. Decide whether the five male objects are separate body regions/material shells or overlapping duplicate surfaces; resolve intersections and hidden/internal faces.
3. Build one shared 23-bone rig with matching names, exact parent hierarchy, and measured rest-pose transforms.
4. Generate and validate anatomical skin weights (maximum 4 influences, normalized sums, no zero-weight vertices, smooth shoulder/hip/elbow/knee transitions).
5. Create/align separate eye geometry and the 8 coordinated eye morph targets.
6. Rebuild the 38 body morph targets for each new topology; old vertex-index morph arrays cannot be copied onto new meshes.
7. Validate representative extreme poses and motion: walk/run/sprint, start/stop, 90°/180° pivots, jump/fall/landing, dodge/backstep, crouch, attack, block, hit reaction, death; check volume preservation, self-intersection, foot sliding and armor clipping.
8. Run character regression, TypeScript typecheck, Vite production build, and in-engine visual QA on both bodies.

## Safety decision

Do not change `CHARACTER_ASSET_PROFILES` or overwrite the validated runtime GLBs until all required checks pass. An unrigged static mesh may render, but it cannot satisfy the existing animation, IK, foot-placement, or character-customization requirements. Automatic nearest-bone weights alone are not accepted as final-quality rigging for this project.
