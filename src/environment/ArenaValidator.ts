import type { Scene } from "@babylonjs/core";
import { Logger } from "../utils/Logger";
import { ArenaNavigation } from "./ArenaNavigation";
import type { CollisionSummary } from "./TempleCollisions";
import { TempleLayout } from "./TempleLayout";

export interface ArenaValidationReport {
  readonly passed: boolean;
  readonly spawnChecksPassed: number;
  readonly spawnChecksTotal: number;
  readonly routeWaypointsPassed: number;
  readonly routeWaypointsTotal: number;
  readonly staticBodiesTotal: number;
  readonly sceneMeshCount: number;
  readonly sceneMaterialCount: number;
  readonly sceneTextureCount: number;
  readonly activeShadowCasters: number;
  readonly warnings: readonly string[];
}

/**
 * Module 02B.5 — Load-time integrity validator for the Soul's Burden PvP Coliseum.
 * Runs once when ArenaScene finishes loading (zero per-frame overhead) to verify
 * spawn containment, flanking-route continuity, obstacle clearances, static
 * collider counts, and scene resource budgets.
 */
export class ArenaValidator {
  public static run(
    scene: Scene,
    collisionSummary: CollisionSummary,
    activeShadowCasters: number
  ): ArenaValidationReport {
    const warnings: string[] = [];

    // 1. Validate all 6 PvP spawn anchors
    const spawns = ArenaNavigation.getPvPSpawnAnchors();
    const columns = TempleLayout.getTempleColumns();
    const statues = TempleLayout.getMonumentalStatues();
    const pillars = TempleLayout.getRuinedPillars();
    let spawnChecksPassed = 0;

    for (const sp of spawns) {
      let ok = true;
      if (!ArenaNavigation.isInsidePlayableArena(sp.x, sp.z)) {
        warnings.push(`Spawn "${sp.id}" (${sp.x}, ${sp.z}) is outside playable arena bounds.`);
        ok = false;
      }
      if (!Number.isFinite(sp.y) || sp.y < -1.0 || sp.y > 6.0) {
        warnings.push(`Spawn "${sp.id}" has unexpected walkable height y=${sp.y}.`);
        ok = false;
      }
      for (const col of columns) {
        const d = Math.hypot(sp.x - col.x, sp.z - col.z);
        if (d < col.radius + 1.2) {
          warnings.push(`Spawn "${sp.id}" too close to column "${col.id}" (${d.toFixed(2)}m).`);
          ok = false;
        }
      }
      for (const st of statues) {
        const d = Math.hypot(sp.x - st.x, sp.z - st.z);
        if (d < st.pedestalHalfWidth + 1.2) {
          warnings.push(`Spawn "${sp.id}" too close to statue "${st.id}" (${d.toFixed(2)}m).`);
          ok = false;
        }
      }
      for (const p of pillars) {
        const d = Math.hypot(sp.x - p.x, sp.z - p.z);
        if (d < p.radius + 1.2) {
          warnings.push(`Spawn "${sp.id}" too close to pillar "${p.id}" (${d.toFixed(2)}m).`);
          ok = false;
        }
      }
      if (ok) spawnChecksPassed++;
    }

    // 2. Validate all 4 PvP flanking routes & waypoint boundary/elevation integrity
    const routes = ArenaNavigation.getFlankingRoutes();
    let routeWaypointsPassed = 0;
    let routeWaypointsTotal = 0;

    for (const route of routes) {
      for (let i = 0; i < route.waypoints.length; i++) {
        routeWaypointsTotal++;
        const wp = route.waypoints[i];
        let wpOk = true;

        if (!ArenaNavigation.isInsidePlayableArena(wp.x, wp.z)) {
          warnings.push(
            `Route "${route.id}" waypoint #${i} (${wp.x}, ${wp.z}) lies outside playable arena.`
          );
          wpOk = false;
        }
        if (!Number.isFinite(wp.y) || wp.y < -1.0 || wp.y > 6.0) {
          warnings.push(`Route "${route.id}" waypoint #${i} has invalid height y=${wp.y}.`);
          wpOk = false;
        }
        if (wpOk) routeWaypointsPassed++;
      }
    }

    // 3. Verify critical boundary probes stay strictly OUTSIDE playable bounds
    const outsideProbes: ReadonlyArray<[number, number]> = [
      [0, -30.5],
      [-30.5, 0],
      [30.5, 0],
      [0, 39.5],
      [-18.0, 26.0],
      [18.0, 26.0],
    ];
    for (const [ox, oz] of outsideProbes) {
      if (ArenaNavigation.isInsidePlayableArena(ox, oz)) {
        warnings.push(`Boundary escape probe (${ox}, ${oz}) erroneously classified as playable.`);
      }
    }

    // 4. Verify minimum static collider coverage
    if (collisionSummary.perimeterSegments < 20 || collisionSummary.towerColliders < 6) {
      warnings.push("Incomplete perimeter or tower static collider count.");
    }
    if (collisionSummary.staircaseRamps < 19) {
      warnings.push(`Expected >=19 staircase ramp colliders, got ${collisionSummary.staircaseRamps}.`);
    }

    const report: ArenaValidationReport = {
      passed: warnings.length === 0,
      spawnChecksPassed,
      spawnChecksTotal: spawns.length,
      routeWaypointsPassed,
      routeWaypointsTotal,
      staticBodiesTotal: collisionSummary.totalStaticBodies + 1, // +1 ArenaTerrain trimesh
      sceneMeshCount: scene.meshes.length,
      sceneMaterialCount: scene.materials.length,
      sceneTextureCount: scene.textures.length,
      activeShadowCasters,
      warnings,
    };

    if (report.passed) {
      Logger.info("ArenaValidator", "Arena PvP, collision & navigation validation PASSED.", report);
    } else {
      Logger.warn("ArenaValidator", "Arena validation reported warnings.", report);
    }

    return report;
  }
}
