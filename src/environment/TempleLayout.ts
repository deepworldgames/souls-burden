import {
  ARENA_PLAYABLE_RADIUS,
  ArenaHeightfield,
} from "./ArenaHeightfield";

export interface PerimeterSegmentSpec {
  readonly index: number;
  readonly angleRad: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly yaw: number;
  readonly width: number;
  readonly thickness: number;
  readonly baseHeight: number;
  readonly wallHeight: number;
  readonly hasButtress: boolean;
  readonly hasBlindArch: boolean;
  readonly damageSeed: number;
}

export interface TowerSpec {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly brokenTopBias: number;
}

export interface TempleColumnSpec {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  readonly intact: boolean;
  readonly baseY: number;
}

export interface TempleArchSpanSpec {
  readonly id: string;
  readonly x1: number;
  readonly z1: number;
  readonly x2: number;
  readonly z2: number;
  readonly springY: number;
  readonly archHeight: number;
  readonly broken: boolean;
  readonly breakRatio: number;
}

export interface StaircaseSpec {
  readonly id: string;
  readonly centerX: number;
  readonly startZ: number;
  readonly endZ: number;
  readonly width: number;
  readonly startY: number;
  readonly endY: number;
  readonly stepCount: number;
  readonly hasBalustrades: boolean;
}

export interface ElevatedPromenadeSpec {
  readonly id: string;
  readonly startDeg: number;
  readonly endDeg: number;
  readonly innerRadius: number;
  readonly outerRadius: number;
  readonly topY: number;
  readonly hasParapet: boolean;
  readonly hasArchUndercroft: boolean;
}

export interface ConnectorBridgeSpec {
  readonly id: string;
  readonly startX: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endZ: number;
  readonly width: number;
  readonly startY: number;
  readonly endY: number;
}

export interface CurvedStairSpec {
  readonly id: string;
  readonly lowDeg: number;
  readonly highDeg: number;
  readonly innerRadius: number;
  readonly outerRadius: number;
  readonly lowY: number;
  readonly highY: number;
  readonly stepCount: number;
}

export type MonumentalStatueKind =
  | "guardianBrokenArm"
  | "guardianHeadless"
  | "warriorHeadlessChampion"
  | "warriorBrokenKneeling"
  | "sanctumSentinelHeadless"
  | "sanctumSentinelShattered";

export interface MonumentalStatueSpec {
  readonly id: string;
  readonly kind: MonumentalStatueKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly onTerrace: boolean;
  readonly pedestalHalfWidth: number;
  readonly pedestalHeight: number;
}

export type RuinedPillarKind =
  | "leaningPillar"
  | "halfBrokenColumn"
  | "fallenSplitColumn"
  | "weatheredStump";

export interface RuinedPillarSpec {
  readonly id: string;
  readonly kind: RuinedPillarKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly radius: number;
  readonly standingHeight: number;
  readonly hasFallenDrum: boolean;
  readonly fallenOffsetAngle: number;
}

export type SparseCoverKind =
  | "fallenColumn"
  | "ruinedWall"
  | "brokenPillarPair"
  | "fallenMonolith"
  | "ruinedArchway"
  | "fallenStatue"
  | "breachedBarrier"
  | "tiltedEntablature";

export interface SparseCoverSpec {
  readonly id: string;
  readonly kind: SparseCoverKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
}

/**
 * Master spatial constants derived directly from Module 02A's ArenaHeightfield
 * (`ARENA_PLAYABLE_RADIUS = 28.0m`, diameter = 56.0m).
 *
 * The colossal ruined temple anchors the North (+Z) side (`z = +14.5..+42.0m`),
 * leaving the entire central 56m fighting bowl open while creating a fully
 * enclosed, inescapable coliseum perimeter.
 */
export const ARENA_ARCHITECTURE_METRICS = {
  playableRadius: ARENA_PLAYABLE_RADIUS, // 28.0 m
  wallInnerRadius: ARENA_PLAYABLE_RADIUS - 0.4, // 27.6 m
  wallCenterRadius: ARENA_PLAYABLE_RADIUS + 1.4, // 29.4 m
  wallThickness: 3.6,
  collisionBarrierHeight: 24.0,
  collisionBarrierBottomY: -2.0,

  // Circular perimeter arc spans from 130 deg (NW temple join) around W/S/E to 410 deg (50 deg NE temple join)
  perimeterStartDeg: 130,
  perimeterEndDeg: 410,
  perimeterSegmentCount: 20,

  // Monumental North (+Z) Ruined Temple Terrace
  templePlatformMinX: -17.5,
  templePlatformMaxX: 17.5,
  templePlatformFrontZ: 24.5,
  templePlatformBackZ: 37.5,
  templePlatformTopY: 4.2,
  templeRearWallZ: 38.8,
  templeWingX: 18.9,
} as const;

function seededValue(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export class TempleLayout {
  private static cachedPerimeterSegments: PerimeterSegmentSpec[] | null = null;
  private static cachedTowers: TowerSpec[] | null = null;
  private static cachedStaircases: StaircaseSpec[] | null = null;
  private static cachedColumns: TempleColumnSpec[] | null = null;
  private static cachedArches: TempleArchSpanSpec[] | null = null;
  private static cachedSparseCover: SparseCoverSpec[] | null = null;
  private static cachedPromenades: ElevatedPromenadeSpec[] | null = null;
  private static cachedBridges: ConnectorBridgeSpec[] | null = null;
  private static cachedCurvedStairs: CurvedStairSpec[] | null = null;
  private static cachedStatues: MonumentalStatueSpec[] | null = null;
  private static cachedPillars: RuinedPillarSpec[] | null = null;

  public static getPerimeterSegments(): PerimeterSegmentSpec[] {
    if (TempleLayout.cachedPerimeterSegments) return TempleLayout.cachedPerimeterSegments;
    const m = ARENA_ARCHITECTURE_METRICS;
    const startRad = (m.perimeterStartDeg * Math.PI) / 180;
    const endRad = (m.perimeterEndDeg * Math.PI) / 180;
    const stepRad = (endRad - startRad) / m.perimeterSegmentCount;
    const chord = 2 * m.wallCenterRadius * Math.sin(stepRad * 0.5);
    // Overlap adjacent blocks visually & physically so curved wall is seamless
    const segWidth = chord + 1.15;

    const segments: PerimeterSegmentSpec[] = [];
    for (let i = 0; i < m.perimeterSegmentCount; i++) {
      const angleRad = startRad + (i + 0.5) * stepRad;
      const cx = Math.cos(angleRad) * m.wallCenterRadius;
      const cz = Math.sin(angleRad) * m.wallCenterRadius;
      // Local +Z points radially outward from arena center; local X is tangent along wall
      const yaw = Math.atan2(cx, cz);
      const groundY = ArenaHeightfield.sampleHeight(cx, cz);
      const r1 = seededValue(100 + i * 7.3);
      const r2 = seededValue(300 + i * 13.1);

      // Dramatic ruined upper silhouette: intact tall sections (10-13.5m) alternating with weathered lower breaches (7.2-9.5m)
      // Lower masonry ALWAYS remains >= 7.0m tall visually & 24m tall in physics collision
      const wave = Math.sin(i * 0.85 + 0.4) * 0.5 + 0.5;
      const wallHeight = 7.4 + wave * 3.8 + r1 * 2.2;

      segments.push({
        index: i,
        angleRad,
        centerX: cx,
        centerZ: cz,
        yaw,
        width: segWidth,
        thickness: m.wallThickness,
        baseHeight: Math.min(groundY - 1.8, -1.0),
        wallHeight,
        hasButtress: i % 2 === 0,
        hasBlindArch: i % 2 === 1 && r2 > 0.2,
        damageSeed: i * 19 + 5,
      });
    }
    TempleLayout.cachedPerimeterSegments = segments;
    return TempleLayout.cachedPerimeterSegments;
  }

  public static getPerimeterTowers(): TowerSpec[] {
    if (TempleLayout.cachedTowers) return TempleLayout.cachedTowers;
    const m = ARENA_ARCHITECTURE_METRICS;
    const r = m.wallCenterRadius + 0.4;
    // 6 monumental ruined towers framing the arena skyline (including NW & NE temple-wall join bastions)
    const specs: Array<{ id: string; deg: number; w: number; d: number; h: number; bias: number }> = [
      { id: "tower-nw-join", deg: 130, w: 6.4, d: 6.4, h: 19.5, bias: 0.7 },
      { id: "tower-ne-join", deg: 50, w: 6.4, d: 6.4, h: 20.5, bias: -0.6 },
      { id: "tower-west", deg: 182, w: 5.8, d: 5.8, h: 16.5, bias: 0.5 },
      { id: "tower-east", deg: 358, w: 5.8, d: 5.8, h: 17.8, bias: -0.8 },
      { id: "tower-sw", deg: 234, w: 5.6, d: 5.6, h: 15.2, bias: 0.4 },
      { id: "tower-se", deg: 306, w: 5.6, d: 5.6, h: 18.4, bias: -0.5 },
    ];

    TempleLayout.cachedTowers = specs.map((s) => {
      const rad = (s.deg * Math.PI) / 180;
      const x = Math.cos(rad) * r;
      const z = Math.sin(rad) * r;
      const yaw = Math.atan2(x, z);
      return {
        id: s.id,
        x,
        z,
        yaw,
        width: s.w,
        depth: s.d,
        height: s.h,
        brokenTopBias: s.bias,
      };
    });
    return TempleLayout.cachedTowers;
  }

  public static getStaircases(): StaircaseSpec[] {
    if (TempleLayout.cachedStaircases) return TempleLayout.cachedStaircases;
    const m = ARENA_ARCHITECTURE_METRICS;
    const centerStartY = ArenaHeightfield.sampleHeight(0, 14.5) - 0.12;
    const westStartY = ArenaHeightfield.sampleHeight(-14.2, 16.6) - 0.12;
    const eastStartY = ArenaHeightfield.sampleHeight(14.2, 16.6) - 0.12;

    TempleLayout.cachedStaircases = [
      // 1. Grand Monumental Central Staircase (11m wide, gentle 22.8 deg slope)
      {
        id: "stair-grand-center",
        centerX: 0,
        startZ: 14.5,
        endZ: m.templePlatformFrontZ,
        width: 11.0,
        startY: centerStartY,
        endY: m.templePlatformTopY,
        stepCount: 16,
        hasBalustrades: true,
      },
      // 2. West Flanking Approach Staircase (contests high-ground control)
      {
        id: "stair-flank-west",
        centerX: -14.2,
        startZ: 16.6,
        endZ: m.templePlatformFrontZ + 0.2,
        width: 3.6,
        startY: westStartY,
        endY: m.templePlatformTopY,
        stepCount: 14,
        hasBalustrades: false,
      },
      // 3. East Flanking Approach Staircase
      {
        id: "stair-flank-east",
        centerX: 14.2,
        startZ: 16.6,
        endZ: m.templePlatformFrontZ + 0.2,
        width: 3.6,
        startY: eastStartY,
        endY: m.templePlatformTopY,
        stepCount: 14,
        hasBalustrades: false,
      },
    ];
    return TempleLayout.cachedStaircases;
  }

  public static getTempleColumns(): TempleColumnSpec[] {
    if (TempleLayout.cachedColumns) return TempleLayout.cachedColumns;
    const topY = ARENA_ARCHITECTURE_METRICS.templePlatformTopY;
    // Front monumental colonnade (z = 27.0) + inner sanctuary colonnade (z = 34.4)
    // Varied intact & sheared/broken heights for dramatic ruined temple silhouette
    TempleLayout.cachedColumns = [
      // Front colonnade (6 massive columns flanking the central grand entrance)
      { id: "col-f-w3", x: -15.4, z: 27.2, radius: 1.12, height: 11.8, intact: true, baseY: topY },
      { id: "col-f-w2", x: -10.2, z: 27.2, radius: 1.18, height: 12.2, intact: true, baseY: topY },
      { id: "col-f-w1", x: -5.2, z: 27.2, radius: 1.24, height: 12.6, intact: true, baseY: topY },
      { id: "col-f-e1", x: 5.2, z: 27.2, radius: 1.24, height: 9.4, intact: false, baseY: topY },
      { id: "col-f-e2", x: 10.2, z: 27.2, radius: 1.18, height: 12.2, intact: true, baseY: topY },
      { id: "col-f-e3", x: 15.4, z: 27.2, radius: 1.12, height: 6.8, intact: false, baseY: topY },

      // Inner nave colonnade (4 massive columns near sanctuary backdrop)
      { id: "col-r-w2", x: -13.0, z: 34.2, radius: 1.1, height: 12.4, intact: true, baseY: topY },
      { id: "col-r-w1", x: -6.4, z: 34.2, radius: 1.18, height: 12.8, intact: true, baseY: topY },
      { id: "col-r-e1", x: 6.4, z: 34.2, radius: 1.18, height: 12.8, intact: true, baseY: topY },
      { id: "col-r-e2", x: 13.0, z: 34.2, radius: 1.1, height: 8.1, intact: false, baseY: topY },
    ];
    return TempleLayout.cachedColumns;
  }

  public static getTempleArches(): TempleArchSpanSpec[] {
    if (TempleLayout.cachedArches) return TempleLayout.cachedArches;
    const topY = ARENA_ARCHITECTURE_METRICS.templePlatformTopY;
    TempleLayout.cachedArches = [
      // Intact West front monumental arch
      {
        id: "arch-front-w",
        x1: -15.4,
        z1: 27.2,
        x2: -10.2,
        z2: 27.2,
        springY: topY + 9.2,
        archHeight: 3.0,
        broken: false,
        breakRatio: 1.0,
      },
      // Intact West-Center front arch
      {
        id: "arch-front-wc",
        x1: -10.2,
        z1: 27.2,
        x2: -5.2,
        z2: 27.2,
        springY: topY + 9.4,
        archHeight: 3.1,
        broken: false,
        breakRatio: 1.0,
      },
      // Colossal BROKEN central sanctuary triumphal arch spanning the grand entrance!
      {
        id: "arch-front-center",
        x1: -5.2,
        z1: 27.2,
        x2: 5.2,
        z2: 27.2,
        springY: topY + 9.8,
        archHeight: 5.2,
        broken: true,
        breakRatio: 0.42,
      },
      // Broken East front arch
      {
        id: "arch-front-e",
        x1: 5.2,
        z1: 27.2,
        x2: 10.2,
        z2: 27.2,
        springY: topY + 9.4,
        archHeight: 3.1,
        broken: true,
        breakRatio: 0.36,
      },
      // Inner sanctuary grand intact triumphal arch framing the dark altar backdrop
      {
        id: "arch-nave-center",
        x1: -6.4,
        z1: 34.2,
        x2: 6.4,
        z2: 34.2,
        springY: topY + 9.6,
        archHeight: 5.4,
        broken: false,
        breakRatio: 1.0,
      },
    ];
    return TempleLayout.cachedArches;
  }

  /**
   * Sparse, intentional internal cover landmarks across the 56m open arena.
   * Central fighting circle (r < 9.5m) remains completely clear.
   */
  public static getSparseInternalCover(): SparseCoverSpec[] {
    if (TempleLayout.cachedSparseCover) return TempleLayout.cachedSparseCover;
    TempleLayout.cachedSparseCover = [
      { id: "cover-nw-fallen-col", kind: "fallenColumn", x: -12.6, z: 7.4, yaw: 0.58, scale: 1.0 },
      { id: "cover-ne-ruined-wall", kind: "ruinedWall", x: 13.8, z: 6.6, yaw: -0.46, scale: 1.0 },
      { id: "cover-w-pillar-pair", kind: "brokenPillarPair", x: -18.4, z: -2.6, yaw: 0.25, scale: 1.0 },
      { id: "cover-e-monolith", kind: "fallenMonolith", x: 17.4, z: -4.2, yaw: -0.72, scale: 1.0 },
      { id: "cover-sw-archway", kind: "ruinedArchway", x: -12.4, z: -14.4, yaw: 0.68, scale: 1.0 },
      { id: "cover-se-statue", kind: "fallenStatue", x: 12.6, z: -13.6, yaw: -0.95, scale: 1.0 },
      { id: "cover-s-barrier", kind: "breachedBarrier", x: 0.0, z: -18.8, yaw: 0.0, scale: 1.0 },
      { id: "cover-mw-entablature", kind: "tiltedEntablature", x: -8.6, z: -7.2, yaw: 1.15, scale: 0.92 },
    ];
    return TempleLayout.cachedSparseCover;
  }

  /**
   * Module 02B.2 — West & East Curved Flanking Promenades (+2.65m) and South Overlook Dais (+1.55m).
   * Hugs the inner coliseum perimeter (`r = 23.4..27.6m`) so the 47m+ central fighting bowl stays wide open.
   */
  public static getElevatedPromenades(): ElevatedPromenadeSpec[] {
    if (TempleLayout.cachedPromenades) return TempleLayout.cachedPromenades;
    TempleLayout.cachedPromenades = [
      {
        id: "promenade-west",
        startDeg: 146,
        endDeg: 202,
        innerRadius: 23.4,
        outerRadius: 27.6,
        topY: 2.65,
        hasParapet: true,
        hasArchUndercroft: true,
      },
      {
        id: "promenade-east",
        startDeg: 338,
        endDeg: 394, // 338 deg -> 34 deg across 0 deg seam
        innerRadius: 23.4,
        outerRadius: 27.6,
        topY: 2.65,
        hasParapet: true,
        hasArchUndercroft: true,
      },
      {
        id: "dais-south-overlook",
        startDeg: 256,
        endDeg: 284,
        innerRadius: 23.6,
        outerRadius: 27.6,
        topY: 1.55,
        hasParapet: true,
        hasArchUndercroft: false,
      },
    ];
    return TempleLayout.cachedPromenades;
  }

  /**
   * Module 02B.2 — NW & NE Arched Stone Connector Bridges tying the West & East
   * Promenades (`y = +2.65m`) seamlessly into the mid-landings of the existing
   * West & East Temple Flanking Staircases (zero stair duplication!).
   */
  public static getTempleConnectorBridges(): ConnectorBridgeSpec[] {
    if (TempleLayout.cachedBridges) return TempleLayout.cachedBridges;
    const rMid = 25.4;
    const nwRad = (146 * Math.PI) / 180;
    const neRad = (34 * Math.PI) / 180;

    TempleLayout.cachedBridges = [
      {
        id: "bridge-nw-temple",
        startX: Math.cos(nwRad) * rMid,
        startZ: Math.sin(nwRad) * rMid,
        endX: -15.6,
        endZ: 21.7,
        width: 3.4,
        startY: 2.65,
        endY: 2.65,
      },
      {
        id: "bridge-ne-temple",
        startX: Math.cos(neRad) * rMid,
        startZ: Math.sin(neRad) * rMid,
        endX: 15.6,
        endZ: 21.7,
        width: 3.4,
        startY: 2.65,
        endY: 2.65,
      },
    ];
    return TempleLayout.cachedBridges;
  }

  /**
   * Module 02B.2 — Curved Perimeter Access Staircases serving the West/East
   * Promenades (`18.6 deg` slope) and the South Overlook Dais (`17.9 deg` slope).
   */
  public static getCurvedStaircases(): CurvedStairSpec[] {
    if (TempleLayout.cachedCurvedStairs) return TempleLayout.cachedCurvedStairs;
    const sampleFloor = (deg: number, r: number): number => {
      const rad = (deg * Math.PI) / 180;
      return ArenaHeightfield.sampleHeight(Math.cos(rad) * r, Math.sin(rad) * r) - 0.1;
    };

    TempleLayout.cachedCurvedStairs = [
      // West Promenade South Access Stair (climbs from 220 deg floor -> 202 deg promenade at +2.65m)
      {
        id: "stair-sw-promenade",
        lowDeg: 220,
        highDeg: 202,
        innerRadius: 23.4,
        outerRadius: 27.4,
        lowY: sampleFloor(220, 25.2),
        highY: 2.65,
        stepCount: 12,
      },
      // East Promenade South Access Stair (climbs from 320 deg floor -> 338 deg promenade at +2.65m)
      {
        id: "stair-se-promenade",
        lowDeg: 320,
        highDeg: 338,
        innerRadius: 23.4,
        outerRadius: 27.4,
        lowY: sampleFloor(320, 25.2),
        highY: 2.65,
        stepCount: 12,
      },
      // South Overlook Dais West Access Stair (climbs from 245 deg floor -> 256 deg dais at +1.55m)
      {
        id: "stair-south-dais-west",
        lowDeg: 245,
        highDeg: 256,
        innerRadius: 23.6,
        outerRadius: 27.4,
        lowY: sampleFloor(245, 25.4),
        highY: 1.55,
        stepCount: 7,
      },
      // South Overlook Dais East Access Stair (climbs from 295 deg floor -> 284 deg dais at +1.55m)
      {
        id: "stair-south-dais-east",
        lowDeg: 295,
        highDeg: 284,
        innerRadius: 23.6,
        outerRadius: 27.4,
        lowY: sampleFloor(295, 25.4),
        highY: 1.55,
        stepCount: 7,
      },
    ];
    return TempleLayout.cachedCurvedStairs;
  }

  /**
   * Module 02B.3 — Six monumental damaged dark-fantasy statues:
   * - 2 colossal Temple Guardians flanking the Grand Central Staircase plaza
   * - 2 Ancient Coliseum Warriors anchoring the SW & SE perimeter towers
   * - 2 Sanctum Guardians framing the inner North Temple altar alcove
   * All positioned clear of the open central bowl, stairs, and PvP flanking routes.
   */
  public static getMonumentalStatues(): MonumentalStatueSpec[] {
    if (TempleLayout.cachedStatues) return TempleLayout.cachedStatues;
    const swRad = (234 * Math.PI) / 180;
    const seRad = (306 * Math.PI) / 180;
    const swX = Math.cos(swRad) * 24.4;
    const swZ = Math.sin(swRad) * 24.4;
    const seX = Math.cos(seRad) * 24.4;
    const seZ = Math.sin(seRad) * 24.4;

    TempleLayout.cachedStatues = [
      {
        id: "statue-guardian-nw",
        kind: "guardianBrokenArm",
        x: -9.2,
        z: 18.6,
        yaw: Math.PI - 0.22, // Faces South-East across the grand staircase approach
        scale: 1.05,
        onTerrace: false,
        pedestalHalfWidth: 1.55,
        pedestalHeight: 1.75,
      },
      {
        id: "statue-guardian-ne",
        kind: "guardianHeadless",
        x: 9.2,
        z: 18.6,
        yaw: Math.PI + 0.22, // Faces South-West across the grand staircase approach
        scale: 1.05,
        onTerrace: false,
        pedestalHalfWidth: 1.55,
        pedestalHeight: 1.75,
      },
      {
        id: "statue-warrior-sw",
        kind: "warriorHeadlessChampion",
        x: swX,
        z: swZ,
        yaw: Math.atan2(-swX, -swZ), // Faces inward toward arena center
        scale: 0.98,
        onTerrace: false,
        pedestalHalfWidth: 1.45,
        pedestalHeight: 1.6,
      },
      {
        id: "statue-warrior-se",
        kind: "warriorBrokenKneeling",
        x: seX,
        z: seZ,
        yaw: Math.atan2(-seX, -seZ), // Faces inward toward arena center
        scale: 0.98,
        onTerrace: false,
        pedestalHalfWidth: 1.45,
        pedestalHeight: 1.5,
      },
      {
        id: "statue-sanctum-w",
        kind: "sanctumSentinelHeadless",
        x: -4.9,
        z: 35.8,
        yaw: Math.PI - 0.14,
        scale: 0.88,
        onTerrace: true,
        pedestalHalfWidth: 1.15,
        pedestalHeight: 1.3,
      },
      {
        id: "statue-sanctum-e",
        kind: "sanctumSentinelShattered",
        x: 4.9,
        z: 35.8,
        yaw: Math.PI + 0.14,
        scale: 0.88,
        onTerrace: true,
        pedestalHalfWidth: 1.15,
        pedestalHeight: 1.3,
      },
    ];
    return TempleLayout.cachedStatues;
  }

  /**
   * Module 02B.3 — Six destroyed ancient stone pillars & broken columns
   * framing the outer flanks and mid-ring without crowding the open center
   * or obstructing any PvP circulation route.
   */
  public static getRuinedPillars(): RuinedPillarSpec[] {
    if (TempleLayout.cachedPillars) return TempleLayout.cachedPillars;
    TempleLayout.cachedPillars = [
      {
        id: "pillar-nw-leaning",
        kind: "leaningPillar",
        x: -18.8,
        z: 10.2,
        yaw: 0.48,
        radius: 0.92,
        standingHeight: 6.4,
        hasFallenDrum: true,
        fallenOffsetAngle: -0.65,
      },
      {
        id: "pillar-ne-broken",
        kind: "halfBrokenColumn",
        x: 18.8,
        z: 9.8,
        yaw: -0.52,
        radius: 0.96,
        standingHeight: 5.2,
        hasFallenDrum: true,
        fallenOffsetAngle: 2.35,
      },
      {
        id: "pillar-w-fallen",
        kind: "fallenSplitColumn",
        x: -19.2,
        z: -9.6,
        yaw: 1.15,
        radius: 0.88,
        standingHeight: 2.8,
        hasFallenDrum: true,
        fallenOffsetAngle: 0.35,
      },
      {
        id: "pillar-e-broken",
        kind: "halfBrokenColumn",
        x: 19.2,
        z: -9.4,
        yaw: -1.1,
        radius: 0.94,
        standingHeight: 5.8,
        hasFallenDrum: true,
        fallenOffsetAngle: -2.15,
      },
      {
        id: "pillar-me-stump",
        kind: "weatheredStump",
        x: 10.4,
        z: -5.8,
        yaw: 0.85,
        radius: 0.86,
        standingHeight: 2.6,
        hasFallenDrum: true,
        fallenOffsetAngle: 1.9,
      },
      {
        id: "pillar-n-flank-w",
        kind: "weatheredStump",
        x: -7.4,
        z: 11.4,
        yaw: -0.74,
        radius: 0.84,
        standingHeight: 3.1,
        hasFallenDrum: true,
        fallenOffsetAngle: -1.3,
      },
    ];
    return TempleLayout.cachedPillars;
  }

  private static angleInArcDeg(angleDeg: number, minDeg: number, maxDeg: number): boolean {
    let a = ((angleDeg % 360) + 360) % 360;
    if (maxDeg > 360 && a < minDeg) {
      a += 360;
    }
    return a >= minDeg && a <= maxDeg;
  }

  /**
   * Samples elevated architectural walkable surfaces across Module 02B.1 & 02B.2
   * (North temple terrace & stairs, West/East promenades & bridges, curved access stairs, South dais).
   */
  public static sampleStructureHeight(x: number, z: number): number {
    const m = ARENA_ARCHITECTURE_METRICS;
    let bestY = Number.NEGATIVE_INFINITY;

    // 1. North elevated temple combat terrace
    if (
      x >= m.templePlatformMinX - 0.5 &&
      x <= m.templePlatformMaxX + 0.5 &&
      z >= m.templePlatformFrontZ - 0.2 &&
      z <= m.templePlatformBackZ + 0.8
    ) {
      bestY = Math.max(bestY, m.templePlatformTopY);
    }

    // 2. North Temple staircases (Grand Center + West/East Flanks)
    for (const st of TempleLayout.getStaircases()) {
      const halfW = st.width * 0.5 + 0.35;
      if (
        x >= st.centerX - halfW &&
        x <= st.centerX + halfW &&
        z >= st.startZ - 0.3 &&
        z <= st.endZ + 0.3
      ) {
        const t = Math.max(0, Math.min(1, (z - st.startZ) / (st.endZ - st.startZ)));
        bestY = Math.max(bestY, st.startY + (st.endY - st.startY) * t);
      }
    }

    // 3. Curved West/East Promenades & South Overlook Dais
    const r = Math.hypot(x, z);
    const deg = ((Math.atan2(z, x) * 180) / Math.PI + 360) % 360;

    for (const p of TempleLayout.getElevatedPromenades()) {
      if (
        r >= p.innerRadius - 0.25 &&
        r <= p.outerRadius + 0.5 &&
        TempleLayout.angleInArcDeg(deg, p.startDeg - 0.5, p.endDeg + 0.5)
      ) {
        bestY = Math.max(bestY, p.topY);
      }
    }

    // 4. Curved Access Staircases (SW/SE Promenades + South Dais Twin Stairs)
    for (const cs of TempleLayout.getCurvedStaircases()) {
      const minD = Math.min(cs.lowDeg, cs.highDeg);
      const maxD = Math.max(cs.lowDeg, cs.highDeg);
      if (
        r >= cs.innerRadius - 0.25 &&
        r <= cs.outerRadius + 0.5 &&
        TempleLayout.angleInArcDeg(deg, minD - 0.5, maxD + 0.5)
      ) {
        let a = deg;
        if (maxD > 360 && a < minD) a += 360;
        const t = Math.max(0, Math.min(1, (a - cs.lowDeg) / (cs.highDeg - cs.lowDeg)));
        bestY = Math.max(bestY, cs.lowY + (cs.highY - cs.lowY) * t);
      }
    }

    // 5. NW & NE Temple Connector Bridges
    for (const br of TempleLayout.getTempleConnectorBridges()) {
      const dx = br.endX - br.startX;
      const dz = br.endZ - br.startZ;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-4) continue;
      const t = ((x - br.startX) * dx + (z - br.startZ) * dz) / lenSq;
      if (t >= -0.05 && t <= 1.05) {
        const px = br.startX + dx * t;
        const pz = br.startZ + dz * t;
        const perpDist = Math.hypot(x - px, z - pz);
        if (perpDist <= br.width * 0.5 + 0.35) {
          const ct = Math.max(0, Math.min(1, t));
          bestY = Math.max(bestY, br.startY + (br.endY - br.startY) * ct);
        }
      }
    }

    return bestY;
  }
}
