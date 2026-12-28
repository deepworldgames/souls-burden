![Soul's Burden — Deepworld Games](./logo.png)

# SOUL'S BURDEN

**A dark fantasy action RPG by Deepworld Games**

[![Engine](https://img.shields.io/badge/Engine-Babylon.js-8A2BE2)](https://www.babylonjs.com/)
[![Language](https://img.shields.io/badge/Language-TypeScript-3178C6)](https://www.typescriptlang.org/)
[![Rendering](https://img.shields.io/badge/Rendering-WebGPU%20%7C%20WebGL%202-5B8CFF)](#technology)
[![Platforms](https://img.shields.io/badge/Platforms-PC%20%7C%20Mobile-444444)](#platforms)

**Soul's Burden** is a third-person dark fantasy action RPG built around demanding melee encounters, character progression, mysterious ruins, dungeons, bosses and competitive PvP. Its combat direction takes inspiration from the deliberate, timing-focused feel of *Dark Souls III*, while the project develops its own world, systems and identity.

> Enter the forgotten coliseum. Face the duel. Survive beneath the gaze of a thousand souls.

---

## Table of contents

- [The world and its lore](#the-world-and-its-lore)
- [Gameplay vision](#gameplay-vision)
- [Combat and progression](#combat-and-progression)
- [Character creation and animation](#character-creation-and-animation)
- [The PvP arena](#the-pvp-arena)
- [Platforms and controls](#platforms-and-controls)
- [Technology](#technology)
- [Current development status](#current-development-status)
- [Run locally](#run-locally)
- [Project structure](#project-structure)
- [Credits](#credits)

---

## The world and its lore

Soul's Burden takes place in a medieval dark fantasy world shaped by forgotten places, dangerous encounters and the weight carried by the souls who enter its trials.

One of the project's central scenes is an **ancient, forgotten coliseum**, illuminated by torches and surrounded by the presence of approximately a thousand souls. The arena is not merely a battlefield: its spectators react to the violence unfolding below, especially to well-timed parries, decisive strikes and critical moments.

The fighter enters this arena to survive.

The current visual identity of the arena's combatant is built around:
- Dark armour with aged golden details.
- A helmet crowned by a distinctive yellow plume.
- A sword and a shield bearing a lion motif.
- A solitary warrior facing dangerous opponents in a torchlit arena.

The title **Soul's Burden** evokes the weight of survival, conflict and the souls bound to this world. The narrative universe is being developed progressively; names of kingdoms, factions, historical eras and major story characters are intentionally not presented as established canon until they are defined in the project.

## Gameplay vision

Soul's Burden is designed as a third-person, 3D dark fantasy RPG with a deliberate, skill-based action foundation.

The overall direction includes:
- Challenging melee combat inspired by modern Soulslike games.
- Character attributes, combat status and equipment progression.
- Interchangeable character classes.
- A shared magic system, allowing magic to remain accessible across class choices.
- Dungeons, dangerous encounters and boss battles.
- PvP arenas and player-versus-player duels.
- A character creation direction focused on detailed appearance customization.
- A world and atmosphere built around ancient architecture, ruins and dark fantasy environments.

The initial development focus is the playable foundation and the PvP arena. The project is being developed in stages; design goals listed here should not be interpreted as features already released or fully implemented.

## Combat and progression

### Combat direction

Combat is intended to reward timing, positioning and deliberate decisions rather than button mashing. The established visual and gameplay references include:
- Sword-and-shield duels.
- Parrying and ripostes.
- Critical attacks and decisive openings.
- Responsive character movement and readable body animation.
- A strong connection between character movement, physical collisions and the arena.

### Character progression

The current design decisions include:

| System | Design decision |
| --- | --- |
| Attributes and status | RPG-style character attributes and combat status |
| Classes | Classes can be changed |
| Magic | Shared magic system; magic is not locked to one class |
| Attribute redistribution | Paid redistribution |
| Equipment | Equipment-based character progression |
| PvE | Dungeons and bosses |
| PvP | Dedicated arena and player duels |

These are project design specifications. Their implementation is being developed and validated in modules.

## Character creation and animation

The character system is being built around a modular humanoid foundation, designed to support future customization and equipment without tying every visual element to a single monolithic model.

The technical direction includes:
- A shared humanoid skeleton contract: `sb_humanoid_shared_v1`.
- A 23-bone humanoid rig.
- GLB/GLTF character assets.
- Separate responsibilities for body meshes, appearance, materials, morph targets, model loading and animation.
- Morph-target customization for facial and body proportions.
- Procedural locomotion and foot placement systems.
- A modular foundation intended to support hair, armour, weapons and other character assets.

The current production base character is the male humanoid GLB. Female body assets and future body-base integration remain reserved until the animation modules are completed; the shared humanoid architecture is being preserved so that future integration does not require rebuilding the whole character pipeline.

Animation work focuses on natural human articulation:
- Hips and knees must drive the correct leg movement.
- Shoulders and elbows must articulate the arms correctly.
- Locomotion should move the arms naturally forward and backward.
- Character motion should feel fluid and grounded, with appropriate foot placement and body coordination.

## The PvP arena

The first major environment milestone is a ruined, ancient coliseum with a dark fantasy atmosphere.

The arena environment includes development for:
- Procedural terrain with multiple levels of detail (LOD).
- Physically based rendering (PBR) materials for ancient stone, compacted earth, fine sand, gravel and weathered rock.
- Atmospheric sky, clouds and environmental details.
- Arena lighting and shadows.
- Ruined temple architecture, platforms, statues and battlefield details.
- Navigation boundaries and arena validation.
- Static collision geometry and terrain collision alignment.
- Performance optimizations for rendering and GPU memory.

The player movement foundation uses a physics-backed controller and a third-person camera. The current movement work includes camera-relative directional movement, acceleration and deceleration, walking, sprinting, gravity, jumping and grounded-state tracking.

The movement foundation is deliberately separate from the final character model, allowing the character asset and animation pipeline to evolve without changing the physics ownership model.

## Platforms and controls

The target experience is **landscape (16:9)** on both PC and mobile.

| Platform | Input |
| --- | --- |
| PC | Keyboard and mouse |
| Gamepad | Analog sticks and controller buttons |
| Mobile | Virtual joystick, touch camera control and on-screen action buttons |

The project has been tested on an iPhone 15 and a Lenovo Legion Go Z1 Extreme running SteamOS during the arena foundation work.

Graphics quality is intended to scale across a range of devices, from Low to Ultra settings, according to available hardware capabilities.

Multiplayer networking is part of the longer-term direction. The initial development path prioritizes a stable playable foundation before expanding the online experience.

## Technology

| Area | Technology |
| --- | --- |
| 3D engine | Babylon.js |
| Language | TypeScript |
| Build tooling | Vite |
| Physics | Rapier3D |
| Preferred rendering | WebGPU |
| Compatibility rendering | WebGL 2 fallback |
| Character asset format | GLB / GLTF |
| Target layout | Landscape, 16:9 |

## Current development status

Soul's Burden is under active development. The repository contains the engine foundation, arena environment, physics and collision systems, player movement, character asset pipeline, animation/locomotion modules, UI/input systems and validation scripts.

Development is organized into incremental modules so that each subsystem can be improved without unnecessarily destabilizing the others.

Current areas of work include:
- Arena environment, terrain, lighting and atmosphere.
- Collision and navigation validation.
- Third-person player movement and physics integration.
- Humanoid rig, character mesh and morph-target validation.
- More natural locomotion and joint articulation.
- Character appearance and customization foundations.
- Performance, device compatibility and production build validation.

**Development note:** this README describes both the current technical foundation and the accepted design direction. A feature is not considered complete merely because it appears in the design overview; implementation status is determined by the source code and its validation results.

## Run locally

### Requirements

- Node.js 22 or a compatible current LTS release.
- npm.

### Install dependencies

```bash
npm install
```

### Start the development server

```bash
npm run dev
```

### Run character regression tests

```bash
npm run test:character
```

### Type-check and build

```bash
npm run typecheck
npm run build
```

### Preview the production build

```bash
npm run preview -- --host 0.0.0.0
```

## Project structure

```text
.
├── public/
│   └── assets/
│       ├── characters/   # Humanoid GLB assets, candidates and morph data
│       └── textures/     # Arena PBR textures
├── scripts/              # Character regression and asset validation
├── src/
│   ├── audio/            # Audio systems
│   ├── camera/           # Camera controllers
│   ├── characters/       # Character, rig, morph and locomotion systems
│   ├── core/             # Engine, game loop, events and scene lifecycle
│   ├── environment/      # Arena, terrain, architecture, lighting and collisions
│   ├── input/            # Keyboard, gamepad and touch input
│   ├── networking/       # Networking interface foundation
│   ├── physics/          # Rapier physics and collision layers
│   ├── rendering/        # Renderer, graphics settings and quality management
│   ├── scenes/           # Boot, arena and test scenes
│   ├── ui/               # HUD and mobile controls
│   └── main.ts
├── index.html
├── package.json
└── vite.config.ts
```

## Credits

**Game development, design and direction**

**Deepworld Games**

![Deepworld Games — Developer](./desenvolvedor.png)

---

*Soul's Burden is an independent project developed by Deepworld Games. Dark fantasy, RPG and Soulslike inspirations are used as creative references; Soul's Burden is its own project and is not affiliated with or endorsed by the creators of those works.*
