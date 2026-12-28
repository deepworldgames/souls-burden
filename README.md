# Soul's Burden — Module 02B.5: Collision, Optimization & PvP Validation

**Studio:** Deepworld Games  
**Engine:** Babylon.js (`9.40.0`) + TypeScript (`7.1.2`) + Vite (`8.4.6` / Rolldown)  
**Physics:** Rapier3D (`@dimforge/rapier3d-compat@0.21.0`)  
**Rendering:** WebGPU preferred with automatic WebGL 2 fallback  
**Platforms:** PC (Lenovo Legion Go Z1 Extreme / SteamOS, Desktop) + Mobile (iPhone 15, Android — Landscape 16:9)  
**GitHub Pages:** `https://deepworldgames.github.io/souls-burden/`

---

## Module 02B.5 — Technical Audit, Collision Hardening & Performance Optimization

All approved systems from **Modules 01, 01.1, 02A, 02B.1, 02B.2, 02B.3, and 02B.4** are preserved intact with zero visual or layout redesign. Module 02B.5 resolves every reproducible technical defect uncovered during the arena-wide validation pass:

1. **Rapier3D Static Collision Hardening (`src/environment/TempleCollisions.ts`, `ArenaTerrain.ts`, `src/physics/PhysicsManager.ts`):**
   - **NW/NE Bridge Abutment Pier Snag Fixed:** Lowered pier colliders cleanly beneath the bridge deck (`y <= 2.13m` instead of `2.85m`), removing a `+20cm` invisible tripping barrier across both ends of the NW & NE temple bridges.
   - **Curved Staircase Ramp Alignment Fixed:** Applied exact horizontal normal offset (`+dir * sin(pitch) * halfThick`) to all 16 curved staircase ramp segments, eliminating `+4.7–5.1cm` vertical overshoot lips.
   - **Missing Protrusion Colliders Sealed:** Added simplified static colliders for all 6 monumental perimeter towers (with NW/NE join towers recessed to keep `>=2.8m` bridge clearance), both grand staircase foot pylons, both outer rear temple pilasters, and solid broken knee-wall parapet bays on the promenades and South dais (all drop-down notches remain open).
   - **Terrain Heightfield Trimesh Collider:** Replaced the flat `y = 0` ground box (`±28cm` mismatch vs `ArenaHeightfield`) with a single `24 × 24` static Rapier trimesh collider (`576` verts, `1,152` tris) conforming directly to `ArenaHeightfield.sampleHeight(x, z)`.
2. **Navigation & Boundary Consistency (`src/environment/ArenaNavigation.ts`, `ArenaValidator.ts`):**
   - Aligned `isInsidePlayableArena(x, z)` exactly with the Rapier wing containment walls (`|x| <= 16.8 && z in [21.5, 36.5]` or `r <= 27.3`), closing a false-negative corner gap at `(-16.8, 23.0)`.
   - Added zero-per-frame-cost load-time `ArenaValidator` checking all 6 PvP spawns, 4 flanking routes, escape probes, and collider/resource counts.
3. **Zero-Allocation Hot Loops & GPU/VRAM Optimizations (`TempleLayout.ts`, `PhysicsManager.ts`, `TempleMaterials.ts`, `ArenaLighting.ts`, `ArenaTerrain.ts`, `BattlefieldRuins.ts`, `EnvironmentalPolish.ts`):**
   - Lazily cached all static layout arrays in `TempleLayout` and `ArenaNavigation` (`0 bytes/frame` in `FreeCameraController.update()`).
   - Eliminated per-step `Array.from()` allocation in `PhysicsManager.step()` and per-call `Color3`/`Color4` allocations in `ArenaLighting.syncToSky()`.
   - Deduplicated shared `Texture` bindings in `TempleMaterials` (`textureCache`: `19 -> 13` texture objects, saving `~8 MB` GPU VRAM on mobile).
   - Removed flush `2.4cm` ground flagstones from shadow casters (`-2` shadow draw calls + zero flagstone shadow acne) and split detail shadow casters (`cobbleProto`, `masonryProto`, `drumProto`, `rubbleProto`) so `MEDIUM` renders monumental shadows cleanly while `HIGH`/`ULTRA` retain full detail shadows.

---

## Local Build & Validation

```bash
npm install
npm run typecheck
npm run build
npm run preview -- --host 0.0.0.0
```


---

## Module 02C — Character Controller & Player Movement

Module 02C introduces the first playable third-person character foundation while preserving the existing arena, renderer, input system, scene lifecycle, and single camera instance.

### Included

- A provisional capsule proxy used only for movement and collision validation; no final character model or animation assets are fabricated.
- Rapier3D kinematic capsule with obstacle sliding, slope limits, autostep, snap-to-ground, and a separate visual mesh.
- Camera-relative eight-direction movement with acceleration and deceleration.
- Walking, sprinting, gravity, jump initiation, and grounded-state tracking.
- Third-person camera follow using the existing `FreeCameraController`.
- Keyboard/mouse, gamepad, and mobile virtual-control input paths.
- Explicit character-controller disposal before the arena physics world is cleared.

### Controls

- Keyboard: WASD / arrows to move, Space to jump, Shift to sprint, mouse drag to orbit the camera, V to reset camera.
- Gamepad: left stick to move, right stick to orbit, Y / Triangle to jump, left-stick press to sprint.
- Mobile: left virtual joystick to move, right-side drag to orbit, Run and Jump touch buttons.

### Deliberate scope limits

This is the technical movement foundation only. It does not include final character creation, skeletal rigging, animation blending, dodge/roll, lock-on, combat, stamina, equipment, or multiplayer gameplay. The capsule proxy is expected to be replaced by a future approved GLB/GLTF character asset without changing the movement/physics ownership model.

### Validation status

The source package was inspected and updated in place. Static source/transpilation and asset-preservation checks are run as part of packaging. A full dependency-backed TypeScript build and live browser/device physics validation require the project's npm dependencies and runtime; these are not reported as passed unless actually executed.
