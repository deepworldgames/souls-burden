import { ArenaHeightfield } from "./ArenaHeightfield";
import { ARENA_ARCHITECTURE_METRICS, TempleLayout } from "./TempleLayout";

export interface PvPSpawnAnchor {
  readonly id: string;
  readonly team: "north" | "south" | "west" | "east";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly facingYaw: number;
}

export interface PvPRouteWaypoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly elevationTag: "floor" | "south-dais" | "promenade" | "temple-terrace";
}

export interface PvPFlankingRoute {
  readonly id: string;
  readonly label: string;
  readonly waypoints: readonly PvPRouteWaypoint[];
}

/**
 * Spatial navigation & PvP flanking route metadata for the Soul's Burden
 * Coliseum (Module 02B.2). Provides unified ground + architectural height
 * sampling and balanced spawn/circulation anchors ready for future character
 * locomotion and multiplayer PvP modules.
 */
export class ArenaNavigation {
  private static cachedSpawns: readonly PvPSpawnAnchor[] | null = null;
  private static cachedRoutes: readonly PvPFlankingRoute[] | null = null;
  /**
   * Returns exact walkable surface elevation (terrain OR elevated temple,
   * promenade, bridge, curved stair, or South overlook dais) at world (x, z).
   */
  public static sampleWalkableHeight(x: number, z: number): number {
    const terrainY = ArenaHeightfield.sampleHeight(x, z);
    const structureY = TempleLayout.sampleStructureHeight(x, z);
    return Math.max(terrainY, structureY);
  }

  /**
   * Verifies whether (x, z) lies strictly inside the enclosed playable coliseum.
   */
  public static isInsidePlayableArena(x: number, z: number): boolean {
    const m = ARENA_ARCHITECTURE_METRICS;
    // Inside North Temple elevated combat terrace & sealed wing approach corridor
    // (matches Rapier wing inner face at |x| = 16.9m and rear sanctuary wall at z = 36.6m)
    if (
      x >= -16.8 &&
      x <= 16.8 &&
      z >= 21.5 &&
      z <= 36.5
    ) {
      return true;
    }
    // Inside circular coliseum inner wall radius (matches Rapier inner face at r = 27.3m)
    return Math.hypot(x, z) <= m.wallInnerRadius - 0.3;
  }

  /**
   * Balanced initial PvP spawn anchors across the VERY LARGE arena
   * (symmetrical North vs South long-sightline duel + West/East flank spawns).
   */
  public static getPvPSpawnAnchors(): readonly PvPSpawnAnchor[] {
    if (ArenaNavigation.cachedSpawns) return ArenaNavigation.cachedSpawns;
    const mk = (
      id: string,
      team: PvPSpawnAnchor["team"],
      x: number,
      z: number,
      facingYaw: number
    ): PvPSpawnAnchor => ({
      id,
      team,
      x,
      y: ArenaNavigation.sampleWalkableHeight(x, z),
      z,
      facingYaw,
    });

    ArenaNavigation.cachedSpawns = [
      mk("spawn-north-temple", "north", 0.0, 29.5, Math.PI),
      mk("spawn-south-overlook", "south", 0.0, -25.6, 0.0),
      mk("spawn-west-promenade", "west", -25.2, 0.0, Math.PI * 0.5),
      mk("spawn-east-promenade", "east", 25.2, 0.0, -Math.PI * 0.5),
      mk("spawn-duel-north-floor", "north", 0.0, 10.5, Math.PI),
      mk("spawn-duel-south-floor", "south", 0.0, -10.5, 0.0),
    ];
    return ArenaNavigation.cachedSpawns;
  }

  /**
   * Primary tactical circulation & flanking routes connecting all 4 height tiers:
   * Arena Floor (0m), South Overlook (+1.55m), West/East Promenades (+2.65m), North Temple (+4.20m).
   */
  public static getFlankingRoutes(): readonly PvPFlankingRoute[] {
    if (ArenaNavigation.cachedRoutes) return ArenaNavigation.cachedRoutes;
    const wp = (
      x: number,
      z: number,
      elevationTag: PvPRouteWaypoint["elevationTag"]
    ): PvPRouteWaypoint => ({
      x,
      y: ArenaNavigation.sampleWalkableHeight(x, z),
      z,
      elevationTag,
    });

    ArenaNavigation.cachedRoutes = [
      {
        id: "route-central-push",
        label: "South Overlook -> Center Bowl -> Grand Temple Staircase",
        waypoints: [
          wp(0, -25.6, "south-dais"),
          wp(0, -14.0, "floor"),
          wp(0, 0, "floor"),
          wp(0, 14.5, "floor"),
          wp(0, 26.0, "temple-terrace"),
        ],
      },
      {
        id: "route-west-high-flank",
        label: "SW Floor -> SW Stair -> West Promenade -> NW Bridge -> Temple Terrace",
        waypoints: [
          wp(-19.2, -16.1, "floor"),
          wp(-23.4, -9.8, "promenade"),
          wp(-25.4, 1.5, "promenade"),
          wp(-21.1, 14.2, "promenade"),
          wp(-15.6, 21.7, "promenade"),
          wp(-14.2, 26.2, "temple-terrace"),
        ],
      },
      {
        id: "route-east-high-flank",
        label: "SE Floor -> SE Stair -> East Promenade -> NE Bridge -> Temple Terrace",
        waypoints: [
          wp(19.2, -16.1, "floor"),
          wp(23.4, -9.8, "promenade"),
          wp(25.4, 1.5, "promenade"),
          wp(21.1, 14.2, "promenade"),
          wp(15.6, 21.7, "promenade"),
          wp(14.2, 26.2, "temple-terrace"),
        ],
      },
      {
        id: "route-south-dais-rotation",
        label: "SW Archway -> South Overlook Dais -> SE Statue Flank",
        waypoints: [
          wp(-12.4, -14.4, "floor"),
          wp(-10.5, -23.0, "floor"),
          wp(0.0, -25.6, "south-dais"),
          wp(10.5, -23.0, "floor"),
          wp(12.6, -13.6, "floor"),
        ],
      },
    ];
    return ArenaNavigation.cachedRoutes;
  }
}
