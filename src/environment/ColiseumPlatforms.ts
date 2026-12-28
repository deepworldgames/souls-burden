import { Mesh, Scene, Vector3 } from "@babylonjs/core";
import type { GraphicsConfig } from "../rendering/GraphicsSettings";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";
import { ArenaHeightfield } from "./ArenaHeightfield";
import { TempleGeometry } from "./TempleGeometry";
import { TempleLayout } from "./TempleLayout";
import type { TempleMaterials } from "./TempleMaterials";

/**
 * Module 02B.2 — Coliseum Elevation, Temple Integration & PvP Flanking Platforms:
 * - West & East curved perimeter flanking promenades (+2.65m) with vaulted masonry arches & broken knee-walls
 * - NW & NE arched stone connector bridges linking the promenades directly into the existing
 *   North Temple flanking staircase mid-landings (forming a continuous high-ground circuit)
 * - SW & SE curved promenade access staircases + South Overlook crescent dais (+1.55m) with twin curved stairs
 * - Ground-conforming weathered entry threshold aprons at the foot of the North Temple staircases
 *   (smoothly integrating the stairs into the sandy arena terrain)
 * All static geometry merges into 3 frozen-world-matrix draw calls with world-planar UV2 cloud shadows.
 */
export class ColiseumPlatforms {
  private readonly scene: Scene;
  private readonly materials: TempleMaterials;
  private readonly resources: ResourceTracker;

  private deckAshlarMesh: Mesh | null = null;
  private supportDarkMesh: Mesh | null = null;
  private parapetCarvedMesh: Mesh | null = null;

  constructor(
    scene: Scene,
    materials: TempleMaterials,
    resources: ResourceTracker,
    initialConfig: GraphicsConfig
  ) {
    this.scene = scene;
    this.materials = materials;
    this.resources = resources;

    this.buildColiseumPlatforms();
    this.applyQualityConfig(initialConfig);
  }

  public getShadowCasters(): Mesh[] {
    const casters: Mesh[] = [];
    if (this.deckAshlarMesh) casters.push(this.deckAshlarMesh);
    if (this.supportDarkMesh) casters.push(this.supportDarkMesh);
    if (this.parapetCarvedMesh) casters.push(this.parapetCarvedMesh);
    return casters;
  }

  public applyQualityConfig(config: GraphicsConfig): void {
    const showCarvedTrim = config.textureQuality !== "low";
    if (this.parapetCarvedMesh && !this.parapetCarvedMesh.isDisposed()) {
      this.parapetCarvedMesh.isVisible = showCarvedTrim;
    }
  }

  private buildColiseumPlatforms(): void {
    const ashlarParts: Mesh[] = [];
    const darkParts: Mesh[] = [];
    const carvedParts: Mesh[] = [];

    // -----------------------------------------------------------------------
    // 1. WEST & EAST CURVED FLANKING PROMENADES (+2.65m) + SOUTH OVERLOOK DAIS (+1.55m)
    // -----------------------------------------------------------------------
    for (const prom of TempleLayout.getElevatedPromenades()) {
      const startRad = (prom.startDeg * Math.PI) / 180;
      const endRad = (prom.endDeg * Math.PI) / 180;
      const arcSpanDeg = prom.endDeg - prom.startDeg;
      const arcSegs = Math.max(6, Math.round(arcSpanDeg / 4.5));

      // Solid dark cyclopean foundation base sunk deeply into terrain (-1.4m)
      const deckThickness = 0.42;
      const baseMesh = TempleGeometry.createCurvedDeckSegment(
        `sb-${prom.id}-base`,
        prom.innerRadius + 0.16,
        prom.outerRadius + 0.25,
        startRad,
        endRad,
        -1.4,
        prom.topY - deckThickness + 0.04,
        arcSegs,
        this.scene,
        3.8
      );
      darkParts.push(baseMesh);

      // Top weathered stone combat promenade deck
      const deckMesh = TempleGeometry.createCurvedDeckSegment(
        `sb-${prom.id}-deck`,
        prom.innerRadius,
        prom.outerRadius + 0.25,
        startRad,
        endRad,
        prom.topY - deckThickness,
        prom.topY,
        arcSegs,
        this.scene,
        3.4
      );
      ashlarParts.push(deckMesh);

      // Arena-facing buttress ribs & carved blind-arch corbels along undercroft
      if (prom.hasArchUndercroft) {
        const ribCount = 6;
        for (let r = 0; r < ribCount; r++) {
          const frac = (r + 0.5) / ribCount;
          const a = startRad + (endRad - startRad) * frac;
          const rx = Math.cos(a) * (prom.innerRadius + 0.08);
          const rz = Math.sin(a) * (prom.innerRadius + 0.08);
          const groundY = ArenaHeightfield.sampleHeight(rx, rz);
          const ribH = prom.topY - (groundY - 0.8);
          const rib = TempleGeometry.createWorldUVBox(
            `sb-${prom.id}-rib-${r}`,
            0.95,
            ribH,
            0.82,
            this.scene,
            { tileMeters: 3.0, topTaper: 0.9 }
          );
          rib.position.set(rx, groundY - 0.8 + ribH * 0.5, rz);
          rib.rotation.y = Math.atan2(rx, rz);
          darkParts.push(rib);
        }
      }

      // Broken low stone knee-wall parapets with wide tactical drop-down notches
      if (prom.hasParapet) {
        const bayCount = prom.id === "dais-south-overlook" ? 3 : 5;
        const degPerBay = arcSpanDeg / bayCount;
        for (let b = 0; b < bayCount; b++) {
          // Leave central & alternating drop-down openings so players never get trapped
          if (prom.id === "dais-south-overlook" && b === 1) continue;
          if (prom.id !== "dais-south-overlook" && b === 2) continue;

          const pStart = ((prom.startDeg + b * degPerBay + 1.8) * Math.PI) / 180;
          const pEnd = ((prom.startDeg + (b + 1) * degPerBay - 1.8) * Math.PI) / 180;
          if (pEnd <= pStart) continue;

          const wallH = b % 2 === 0 ? 0.92 : 0.64;
          const parapet = TempleGeometry.createCurvedDeckSegment(
            `sb-${prom.id}-parapet-${b}`,
            prom.innerRadius + 0.05,
            prom.innerRadius + 0.58,
            pStart,
            pEnd,
            prom.topY - 0.04,
            prom.topY + wallH,
            3,
            this.scene,
            2.8
          );
          carvedParts.push(parapet);
        }
      }
    }

    // -----------------------------------------------------------------------
    // 2. NW & NE ARCHED TEMPLE CONNECTOR BRIDGES (Promenades <-> Flanking Stairs)
    // -----------------------------------------------------------------------
    for (const br of TempleLayout.getTempleConnectorBridges()) {
      const dx = br.endX - br.startX;
      const dz = br.endZ - br.startZ;
      const length = Math.hypot(dx, dz);
      const midX = (br.startX + br.endX) * 0.5;
      const midZ = (br.startZ + br.endZ) * 0.5;
      const midY = (br.startY + br.endY) * 0.5;
      // Local +Z runs from start -> end; yaw = atan2(dx, dz) aligns local +Z with (dx, dz)
      const yaw = Math.atan2(dx, dz);

      // Bridge stone deck (+1.0m overlap on both ends for seamless flush transitions)
      const deckH = 0.52;
      const deck = TempleGeometry.createWorldUVBox(
        `sb-${br.id}-deck`,
        br.width,
        deckH,
        length + 1.1,
        this.scene,
        { tileMeters: 3.2, damageAmp: 0.02, damageSeed: br.startX > 0 ? 31 : 17 }
      );
      deck.position.set(midX, midY - deckH * 0.5, midZ);
      deck.rotation.y = yaw;
      ashlarParts.push(deck);

      // Carved stone vault arch under the connector bridge (preserves clear sightline beneath)
      const dirX = dx / length;
      const dirZ = dz / length;
      const archStart = new Vector3(
        br.startX + dirX * 1.1,
        midY - 2.35,
        br.startZ + dirZ * 1.1
      );
      const archEnd = new Vector3(
        br.endX - dirX * 1.1,
        midY - 2.35,
        br.endZ - dirZ * 1.1
      );
      const archBlocks = TempleGeometry.createSegmentedArchMeshes(
        `sb-${br.id}-vault`,
        archStart,
        archEnd,
        1.78,
        0.58,
        br.width * 0.94,
        false,
        1.0,
        this.scene,
        9
      );
      carvedParts.push(...archBlocks);

      // Twin heavy masonry abutment piers anchoring each end of the bridge into the ground
      for (const endFrac of [0.08, 0.92]) {
        const px = br.startX + dx * endFrac;
        const pz = br.startZ + dz * endFrac;
        const groundY = ArenaHeightfield.sampleHeight(px, pz);
        const pierBottom = Math.min(groundY - 1.2, -1.2);
        const pierH = midY - deckH - pierBottom + 0.08;
        const pier = TempleGeometry.createWorldUVBox(
          `sb-${br.id}-pier-${endFrac > 0.5 ? "n" : "s"}`,
          br.width * 0.96,
          pierH,
          1.75,
          this.scene,
          { tileMeters: 3.4, topTaper: 0.95 }
        );
        pier.position.set(px, pierBottom + pierH * 0.5, pz);
        pier.rotation.y = yaw;
        darkParts.push(pier);
      }

      // Low broken arena-facing side parapet along bridge (outer side meets perimeter/tower)
      const innerSign = br.startX < 0 ? 1 : -1;
      const perpX = Math.cos(yaw) * innerSign;
      const perpZ = -Math.sin(yaw) * innerSign;
      const rail = TempleGeometry.createWorldUVBox(
        `sb-${br.id}-rail`,
        0.48,
        0.72,
        length * 0.56,
        this.scene,
        { tileMeters: 2.6, damageAmp: 0.1, damageSeed: innerSign > 0 ? 53 : 67 }
      );
      rail.position.set(
        midX + perpX * (br.width * 0.5 - 0.24),
        midY + 0.34,
        midZ + perpZ * (br.width * 0.5 - 0.24)
      );
      rail.rotation.y = yaw;
      carvedParts.push(rail);
    }

    // -----------------------------------------------------------------------
    // 3. CURVED ACCESS STAIRCASES (SW/SE Promenades + South Overlook Twin Stairs)
    // -----------------------------------------------------------------------
    for (const st of TempleLayout.getCurvedStaircases()) {
      const degSpan = st.highDeg - st.lowDeg;
      const stepDeg = degSpan / st.stepCount;
      const stepRise = (st.highY - st.lowY) / st.stepCount;
      const overlapDeg = Math.sign(stepDeg) * 0.35;

      for (let i = 0; i < st.stepCount; i++) {
        const d0 = st.lowDeg + i * stepDeg;
        const d1 = st.lowDeg + (i + 1) * stepDeg + overlapDeg;
        const stepTopY = st.lowY + (i + 1) * stepRise;
        const midDegRad = (((d0 + d1) * 0.5) * Math.PI) / 180;
        const midR = (st.innerRadius + st.outerRadius) * 0.5;
        const groundY = ArenaHeightfield.sampleHeight(
          Math.cos(midDegRad) * midR,
          Math.sin(midDegRad) * midR
        );
        const stepBotY = Math.min(groundY - 0.85, st.lowY - 0.7);

        const stepMesh = TempleGeometry.createCurvedDeckSegment(
          `sb-${st.id}-step-${i}`,
          st.innerRadius,
          st.outerRadius + 0.18,
          (d0 * Math.PI) / 180,
          (d1 * Math.PI) / 180,
          stepBotY,
          stepTopY,
          1,
          this.scene,
          3.2
        );
        ashlarParts.push(stepMesh);
      }

      // Low weathered curb flanking the arena-facing edge of each curved staircase
      const curbMidRad = (((st.lowDeg + st.highDeg) * 0.5) * Math.PI) / 180;
      const curbX = Math.cos(curbMidRad) * (st.innerRadius - 0.15);
      const curbZ = Math.sin(curbMidRad) * (st.innerRadius - 0.15);
      const groundCurb = ArenaHeightfield.sampleHeight(curbX, curbZ);
      const lowPylon = TempleGeometry.createWorldUVBox(
        `sb-${st.id}-pylon`,
        1.1,
        1.65,
        1.1,
        this.scene,
        { tileMeters: 2.8, topTaper: 0.9, damageAmp: 0.12, damageSeed: Math.round(st.lowDeg) }
      );
      const footRad = (st.lowDeg * Math.PI) / 180;
      const fx = Math.cos(footRad) * (st.innerRadius + 0.25);
      const fz = Math.sin(footRad) * (st.innerRadius + 0.25);
      lowPylon.position.set(fx, Math.min(groundCurb, st.lowY) + 0.65, fz);
      lowPylon.rotation.y = Math.atan2(fx, fz);
      carvedParts.push(lowPylon);
    }

    // -----------------------------------------------------------------------
    // 4. WEATHERED GROUND-TRANSITION ENTRY APRONS AT FOOT OF NORTH TEMPLE STAIRS
    //    (Eliminates sharp step-to-sand edges at z = 13.0..14.7m & flanking stairs)
    // -----------------------------------------------------------------------
    for (const stair of TempleLayout.getStaircases()) {
      const apronCount = stair.id === "stair-grand-center" ? 5 : 2;
      const slabW = (stair.width - 0.4) / apronCount;
      for (let i = 0; i < apronCount; i++) {
        const lx = stair.centerX - stair.width * 0.5 + (i + 0.5) * slabW + 0.2;
        const lz = stair.startZ - 0.68 - (i % 2) * 0.28;
        const gy = ArenaHeightfield.sampleHeight(lx, lz);
        const slab = TempleGeometry.createWorldUVBox(
          `sb-${stair.id}-apron-${i}`,
          slabW * 0.88,
          0.26,
          1.35,
          this.scene,
          { tileMeters: 3.4, topTaper: 0.92, damageAmp: 0.025, damageSeed: i * 29 + 7 }
        );
        // Seat deeply (-0.10m) so top sits flush (+0.03m) above local ground height
        slab.position.set(lx, gy - 0.1, lz);
        slab.rotation.y = ((i % 3) - 1) * 0.04;
        ashlarParts.push(slab);
      }
    }

    // Merge all Module 02B.2 coliseum platform geometry into 3 static batched draw calls
    const mergedDeck = TempleGeometry.mergeStaticGroup(
      "sb-coliseum-platforms-deck",
      ashlarParts,
      this.materials.templeAshlar,
      true
    );
    if (mergedDeck) this.deckAshlarMesh = this.resources.trackMesh(mergedDeck);

    const mergedSupport = TempleGeometry.mergeStaticGroup(
      "sb-coliseum-platforms-supports",
      darkParts,
      this.materials.templeDarkStone,
      true
    );
    if (mergedSupport) this.supportDarkMesh = this.resources.trackMesh(mergedSupport);

    const mergedParapet = TempleGeometry.mergeStaticGroup(
      "sb-coliseum-platforms-parapets",
      carvedParts,
      this.materials.templeCarvedStone,
      true
    );
    if (mergedParapet) this.parapetCarvedMesh = this.resources.trackMesh(mergedParapet);

    Logger.info(
      "ColiseumPlatforms",
      "Built Module 02B.2 elevated flanking promenades, NW/NE temple connector bridges, curved side stairs, South dais & stair entry aprons."
    );
  }

  public dispose(): void {
    this.deckAshlarMesh = null;
    this.supportDarkMesh = null;
    this.parapetCarvedMesh = null;
  }
}
