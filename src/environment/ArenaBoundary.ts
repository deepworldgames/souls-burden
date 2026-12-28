import { Mesh, Scene, Vector3 } from "@babylonjs/core";
import type { GraphicsConfig } from "../rendering/GraphicsSettings";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";
import { ArenaHeightfield } from "./ArenaHeightfield";
import { TempleGeometry } from "./TempleGeometry";
import { ARENA_ARCHITECTURE_METRICS, TempleLayout } from "./TempleLayout";
import type { TempleMaterials } from "./TempleMaterials";

/**
 * Builds the massive, visually ruined yet physically continuous coliseum
 * perimeter enclosing the entire 56m+ battlefield:
 * - 20 curved weathered perimeter masonry segments with jagged ruined crowns
 * - Buttress piers & controlled recessed blind-arch niches (closed behind by outer curtain)
 * - 6 monumental ruined towers framing the skyline
 * - Solid West & East wing walls tying the circular coliseum into the North side temple
 * - Quality-scaled trim/cornice layer (hidden on LOW for mobile perf)
 */
export class ArenaBoundary {
  private readonly scene: Scene;
  private readonly materials: TempleMaterials;
  private readonly resources: ResourceTracker;

  private mainWallMesh: Mesh | null = null;
  private darkFoundationMesh: Mesh | null = null;
  private trimDetailMesh: Mesh | null = null;

  constructor(
    scene: Scene,
    materials: TempleMaterials,
    resources: ResourceTracker,
    initialConfig: GraphicsConfig
  ) {
    this.scene = scene;
    this.materials = materials;
    this.resources = resources;

    this.buildBoundaryGeometry();
    this.applyQualityConfig(initialConfig);
  }

  public getShadowCasters(): Mesh[] {
    const casters: Mesh[] = [];
    if (this.mainWallMesh) casters.push(this.mainWallMesh);
    if (this.darkFoundationMesh) casters.push(this.darkFoundationMesh);
    return casters;
  }

  public applyQualityConfig(config: GraphicsConfig): void {
    if (this.trimDetailMesh && !this.trimDetailMesh.isDisposed()) {
      this.trimDetailMesh.isVisible = config.textureQuality !== "low";
    }
  }

  private buildBoundaryGeometry(): void {
    const wallParts: Mesh[] = [];
    const darkParts: Mesh[] = [];
    const trimParts: Mesh[] = [];

    const segments = TempleLayout.getPerimeterSegments();
    const towers = TempleLayout.getPerimeterTowers();
    const m = ARENA_ARCHITECTURE_METRICS;

    // 1. Curved ruined perimeter wall segments (280 deg arc connecting NW & NE temple bastions)
    for (const seg of segments) {
      const bottomY = seg.baseHeight;
      const totalH = seg.wallHeight - bottomY;

      // Solid continuous lower curtain wall (always intact at base — prevents visual holes)
      const lowerH = Math.min(totalH * 0.62, 6.4 - bottomY);
      const lowerWall = TempleGeometry.createWorldUVBox(
        `sb-perim-low-${seg.index}`,
        seg.width,
        lowerH,
        seg.thickness,
        this.scene,
        { tileMeters: 4.0, damageAmp: 0.04, damageSeed: seg.damageSeed }
      );
      lowerWall.position.set(seg.centerX, bottomY + lowerH * 0.5, seg.centerZ);
      lowerWall.rotation.y = seg.yaw;
      wallParts.push(lowerWall);

      // Stepped ruined upper masonry blocks (3 sub-bays with deterministic jagged heights)
      const subCount = 3;
      const subW = (seg.width - 0.15) / subCount;
      const tx = Math.cos(seg.yaw);
      const tz = -Math.sin(seg.yaw);
      const upperBaseY = bottomY + lowerH - 0.18;

      for (let b = 0; b < subCount; b++) {
        const offsetAlong = (b - 1) * (subW * 0.96);
        const hNoise = Math.sin(seg.damageSeed * 0.7 + b * 2.4) * 0.5 + 0.5;
        const upperH = Math.max(1.2, (seg.wallHeight - upperBaseY) * (0.45 + 0.65 * hNoise));

        const upperBlock = TempleGeometry.createWorldUVBox(
          `sb-perim-up-${seg.index}-${b}`,
          subW + 0.14,
          upperH,
          seg.thickness * 0.86,
          this.scene,
          { tileMeters: 3.8, damageAmp: 0.24, damageSeed: seg.damageSeed + b * 11 }
        );
        upperBlock.position.set(
          seg.centerX + tx * offsetAlong,
          upperBaseY + upperH * 0.5,
          seg.centerZ + tz * offsetAlong
        );
        upperBlock.rotation.y = seg.yaw;
        wallParts.push(upperBlock);
      }

      // Dark cyclopean footing plinth on arena-facing side (anchors wall deeply into berm)
      const radOutX = Math.sin(seg.yaw);
      const radOutZ = Math.cos(seg.yaw);
      const footingH = 2.6;
      const footing = TempleGeometry.createWorldUVBox(
        `sb-perim-foot-${seg.index}`,
        seg.width + 0.2,
        footingH,
        seg.thickness + 0.9,
        this.scene,
        { tileMeters: 3.6, topTaper: 0.92 }
      );
      footing.position.set(seg.centerX, bottomY + footingH * 0.5, seg.centerZ);
      footing.rotation.y = seg.yaw;
      darkParts.push(footing);

      // Heavy buttress pier on inner arena face (breaks flat curvature & casts deep shadows)
      if (seg.hasButtress) {
        const buttressH = Math.max(5.5, seg.wallHeight * 0.82 - bottomY);
        const buttress = TempleGeometry.createWorldUVBox(
          `sb-perim-buttress-${seg.index}`,
          1.75,
          buttressH,
          1.95,
          this.scene,
          { tileMeters: 3.4, topTaper: 0.82, damageAmp: 0.16, damageSeed: seg.damageSeed + 4 }
        );
        buttress.position.set(
          seg.centerX - radOutX * (seg.thickness * 0.48),
          bottomY + buttressH * 0.5,
          seg.centerZ - radOutZ * (seg.thickness * 0.48)
        );
        buttress.rotation.y = seg.yaw;
        darkParts.push(buttress);
      }

      // Controlled recessed blind-arch coliseum niche (visually monumental opening backed by solid curtain wall)
      if (seg.hasBlindArch) {
        const nicheSpan = seg.width * 0.58;
        const innerOffset = seg.thickness * 0.46;
        const archCenterX = seg.centerX - radOutX * innerOffset;
        const archCenterZ = seg.centerZ - radOutZ * innerOffset;
        const p1 = new Vector3(
          archCenterX - tx * (nicheSpan * 0.5),
          bottomY + 4.4,
          archCenterZ - tz * (nicheSpan * 0.5)
        );
        const p2 = new Vector3(
          archCenterX + tx * (nicheSpan * 0.5),
          bottomY + 4.4,
          archCenterZ + tz * (nicheSpan * 0.5)
        );
        const archBlocks = TempleGeometry.createSegmentedArchMeshes(
          `sb-perim-niche-${seg.index}`,
          p1,
          p2,
          1.85,
          0.68,
          0.95,
          false,
          1.0,
          this.scene,
          7
        );
        trimParts.push(...archBlocks);

        // Twin jamb pilasters flanking the blind arch
        for (const side of [-1, 1]) {
          const jamb = TempleGeometry.createWorldUVBox(
            `sb-perim-jamb-${seg.index}-${side}`,
            0.78,
            5.0,
            0.9,
            this.scene,
            { tileMeters: 3.2 }
          );
          jamb.position.set(
            archCenterX + tx * (side * nicheSpan * 0.5),
            bottomY + 2.5,
            archCenterZ + tz * (side * nicheSpan * 0.5)
          );
          jamb.rotation.y = seg.yaw;
          trimParts.push(jamb);
        }
      }

      // Mid-height cornice belt trim (hidden on LOW)
      const cornice = TempleGeometry.createWorldUVBox(
        `sb-perim-cornice-${seg.index}`,
        seg.width + 0.1,
        0.55,
        seg.thickness + 0.55,
        this.scene,
        { tileMeters: 3.2 }
      );
      cornice.position.set(seg.centerX, bottomY + lowerH, seg.centerZ);
      cornice.rotation.y = seg.yaw;
      trimParts.push(cornice);
    }

    // 2. Six monumental ruined perimeter towers (skyline landmarks)
    for (let ti = 0; ti < towers.length; ti++) {
      const t = towers[ti];
      const groundY = ArenaHeightfield.sampleHeight(t.x, t.z);
      const baseY = Math.min(groundY - 2.0, -1.2);
      const towerTotalH = t.height - baseY;

      // Battered dark stone plinth base
      const plinthH = 4.6;
      const plinth = TempleGeometry.createWorldUVBox(
        `sb-${t.id}-plinth`,
        t.width * 1.18,
        plinthH,
        t.depth * 1.18,
        this.scene,
        { tileMeters: 3.8, topTaper: 0.9 }
      );
      plinth.position.set(t.x, baseY + plinthH * 0.5, t.z);
      plinth.rotation.y = t.yaw;
      darkParts.push(plinth);

      // Main tapered tower shaft
      const shaftH = towerTotalH - plinthH * 0.65;
      const shaft = TempleGeometry.createWorldUVBox(
        `sb-${t.id}-shaft`,
        t.width,
        shaftH,
        t.depth,
        this.scene,
        { tileMeters: 4.0, topTaper: 0.88, damageAmp: 0.25, damageSeed: ti * 37 + 9 }
      );
      shaft.position.set(t.x, baseY + plinthH * 0.65 + shaftH * 0.5, t.z);
      shaft.rotation.y = t.yaw;
      wallParts.push(shaft);

      // Ruined broken turret crown (3 asymmetric jagged corner merlons — never uniform boxes)
      const crownY = t.height - 0.4;
      const cosY = Math.cos(t.yaw);
      const sinY = Math.sin(t.yaw);
      const cornerOffsets: Array<[number, number, number]> = [
        [-t.width * 0.3, -t.depth * 0.3, 2.8 + t.brokenTopBias * 1.1],
        [t.width * 0.3, -t.depth * 0.28, 1.9 - t.brokenTopBias * 0.9],
        [-t.width * 0.26, t.depth * 0.3, 2.3 - t.brokenTopBias * 0.6],
        [t.width * 0.28, t.depth * 0.28, 1.4 + t.brokenTopBias * 0.8],
      ];

      for (let ci = 0; ci < cornerOffsets.length; ci++) {
        const [ox, oz, mh] = cornerOffsets[ci];
        if (mh < 1.2) continue;
        const wx = t.x + ox * cosY + oz * sinY;
        const wz = t.z - ox * sinY + oz * cosY;
        const merlon = TempleGeometry.createWorldUVBox(
          `sb-${t.id}-merlon-${ci}`,
          t.width * 0.34,
          mh,
          t.depth * 0.34,
          this.scene,
          { tileMeters: 3.0, damageAmp: 0.35, damageSeed: ti * 53 + ci * 13 }
        );
        merlon.position.set(wx, crownY + mh * 0.5, wz);
        merlon.rotation.y = t.yaw;
        wallParts.push(merlon);
      }

      // Carved stone cornice belt on towers (hidden on LOW)
      const belt = TempleGeometry.createWorldUVBox(
        `sb-${t.id}-belt`,
        t.width * 1.06,
        0.7,
        t.depth * 1.06,
        this.scene,
        { tileMeters: 3.2 }
      );
      belt.position.set(t.x, baseY + towerTotalH * 0.68, t.z);
      belt.rotation.y = t.yaw;
      trimParts.push(belt);
    }

    // 3. West & East Solid Temple-to-Perimeter Wing Walls (closes North side 100% seamlessly)
    for (const side of [-1, 1]) {
      const wx = side * m.templeWingX;
      const wingLen = m.templeRearWallZ - 22.0; // spans z = 22.0 .. 38.8
      const wingCenterZ = (22.0 + m.templeRearWallZ) * 0.5;
      const wingH = 14.5;
      const wingBaseY = -1.5;

      const wing = TempleGeometry.createWorldUVBox(
        `sb-temple-wing-${side > 0 ? "east" : "west"}`,
        3.4,
        wingH - wingBaseY,
        wingLen + 1.6,
        this.scene,
        { tileMeters: 4.0, damageAmp: 0.3, damageSeed: side > 0 ? 71 : 43 }
      );
      wing.position.set(wx, (wingH + wingBaseY) * 0.5, wingCenterZ);
      wallParts.push(wing);

      // Wing cornice & buttresses
      for (const bz of [26.5, 31.5, 36.2]) {
        const pier = TempleGeometry.createWorldUVBox(
          `sb-wing-pier-${side}-${bz}`,
          1.4,
          12.0,
          1.8,
          this.scene,
          { tileMeters: 3.2, topTaper: 0.88 }
        );
        pier.position.set(wx - side * 1.7, 5.2, bz);
        darkParts.push(pier);
      }
    }

    // Merge into 3 ultra-efficient static draw calls
    const mergedWalls = TempleGeometry.mergeStaticGroup(
      "sb-arena-perimeter-walls",
      wallParts,
      this.materials.perimeterStone,
      true
    );
    if (mergedWalls) {
      this.mainWallMesh = this.resources.trackMesh(mergedWalls);
    }

    const mergedDark = TempleGeometry.mergeStaticGroup(
      "sb-arena-perimeter-foundations",
      darkParts,
      this.materials.templeDarkStone,
      true
    );
    if (mergedDark) {
      this.darkFoundationMesh = this.resources.trackMesh(mergedDark);
    }

    const mergedTrim = TempleGeometry.mergeStaticGroup(
      "sb-arena-perimeter-trim",
      trimParts,
      this.materials.templeCarvedStone,
      true
    );
    if (mergedTrim) {
      this.trimDetailMesh = this.resources.trackMesh(mergedTrim);
    }

    Logger.info(
      "ArenaBoundary",
      `Built fully enclosed coliseum perimeter (${segments.length} curved wall segments, ${towers.length} monumental towers, 2 temple wing junctions).`
    );
  }

  public dispose(): void {
    this.mainWallMesh = null;
    this.darkFoundationMesh = null;
    this.trimDetailMesh = null;
  }
}
