import { Quaternion } from "@babylonjs/core";
import { CollisionLayer, makeCollisionGroups } from "../physics/CollisionLayers";
import type { PhysicsManager } from "../physics/PhysicsManager";
import { Logger } from "../utils/Logger";
import { ArenaHeightfield } from "./ArenaHeightfield";
import { ARENA_ARCHITECTURE_METRICS, TempleLayout } from "./TempleLayout";

export interface CollisionSummary {
  readonly perimeterSegments: number;
  readonly towerColliders: number;
  readonly templeEnclosureWalls: number;
  readonly staircaseRamps: number;
  readonly platformColliders: number;
  readonly promenadeColliders: number;
  readonly parapetColliders: number;
  readonly columnColliders: number;
  readonly coverColliders: number;
  readonly statueColliders: number;
  readonly pillarColliders: number;
  readonly totalStaticBodies: number;
}

/**
 * Generates simplified, performance-friendly Rapier3D static collision geometry
 * audited and hardened in Module 02B.5:
 * - Continuous 24m-tall overlapping outer arena boundary + 6 perimeter tower plinths
 * - Sealed West/East temple wing walls, North rear sanctuary wall & outer rear pilasters
 * - Smooth inclined ramp colliders for straight & curved staircases (exact normal offset)
 * - Flush NW/NE bridge decks & properly seated under-deck abutment piers (zero +20cm snag)
 * - Solid temple terrace, balustrades, foot pylons & promenade/dais parapets (notches open)
 * - Solid column cylinders, 8 sparse covers, 6 monumental statues, 6 ruined pillars & safety sub-floor
 */
export class TempleCollisions {
  private readonly physics: PhysicsManager;
  private summary: CollisionSummary;

  constructor(physics: PhysicsManager) {
    this.physics = physics;
    this.summary = this.buildAllStaticColliders();
    Logger.info("TempleCollisions", "Built validated continuous static collision system.", this.summary);
  }

  public getSummary(): CollisionSummary {
    return this.summary;
  }

  private buildAllStaticColliders(): CollisionSummary {
    const worldGroup = makeCollisionGroups(CollisionLayer.WORLD, CollisionLayer.ALL);
    const m = ARENA_ARCHITECTURE_METRICS;
    const barrierCenterY = m.collisionBarrierBottomY + m.collisionBarrierHeight * 0.5;
    const barrierHalfH = m.collisionBarrierHeight * 0.5;

    let perimeterSegments = 0;
    let towerColliders = 0;
    let templeEnclosureWalls = 0;
    let staircaseRamps = 0;
    let platformColliders = 0;
    let promenadeColliders = 0;
    let parapetColliders = 0;
    let columnColliders = 0;
    let coverColliders = 0;
    let statueColliders = 0;
    let pillarColliders = 0;

    // -----------------------------------------------------------------------
    // 1. CONTINUOUS CIRCULAR PERIMETER CONTAINMENT SHELL (20 overlapping tall walls)
    // -----------------------------------------------------------------------
    const segments = TempleLayout.getPerimeterSegments();
    for (const seg of segments) {
      const rot = Quaternion.RotationYawPitchRoll(seg.yaw, 0, 0);
      this.physics.addStaticOrientedBox(
        { x: seg.centerX, y: barrierCenterY, z: seg.centerZ },
        {
          x: (seg.width + 1.4) * 0.5,
          y: barrierHalfH,
          z: (seg.thickness + 0.6) * 0.5,
        },
        rot,
        worldGroup
      );
      perimeterSegments++;
    }

    // -----------------------------------------------------------------------
    // 1B. SIX MONUMENTAL PERIMETER TOWERS (prevents walking into inward-protruding plinths)
    //     NW & NE join towers are recessed radially to preserve >=2.8m NW/NE bridge walkways.
    // -----------------------------------------------------------------------
    for (const tower of TempleLayout.getPerimeterTowers()) {
      const isJoinTower = tower.id === "tower-nw-join" || tower.id === "tower-ne-join";
      const rot = Quaternion.RotationYawPitchRoll(tower.yaw, 0, 0);

      if (isJoinTower) {
        const radialScale = 30.8 / Math.hypot(tower.x, tower.z);
        this.physics.addStaticOrientedBox(
          { x: tower.x * radialScale, y: barrierCenterY, z: tower.z * radialScale },
          { x: 3.0, y: barrierHalfH, z: 2.4 },
          rot,
          worldGroup
        );
      } else {
        const plinthHalfW = (tower.width * 1.18) * 0.5;
        const plinthHalfD = (tower.depth * 1.18) * 0.5;
        this.physics.addStaticOrientedBox(
          { x: tower.x, y: barrierCenterY, z: tower.z },
          { x: plinthHalfW, y: barrierHalfH, z: plinthHalfD },
          rot,
          worldGroup
        );
      }
      towerColliders++;
    }

    // -----------------------------------------------------------------------
    // 2. SEALED NORTH TEMPLE ENCLOSURE (West wing, East wing, Rear Sanctuary wall & Pilasters)
    // -----------------------------------------------------------------------
    const wingLen = m.templeRearWallZ - 21.0;
    const wingCenterZ = (21.0 + m.templeRearWallZ) * 0.5;
    for (const side of [-1, 1]) {
      this.physics.addStaticBox(
        { x: side * m.templeWingX, y: barrierCenterY, z: wingCenterZ },
        { x: 2.0, y: barrierHalfH, z: wingLen * 0.5 + 1.0 },
        worldGroup
      );
      templeEnclosureWalls++;
    }

    // Rear North sanctuary wall sealing x = -21..+21 at z = 38.8m
    this.physics.addStaticBox(
      { x: 0, y: barrierCenterY, z: m.templeRearWallZ },
      { x: m.templeWingX + 2.5, y: barrierHalfH, z: 2.2 },
      worldGroup
    );
    templeEnclosureWalls++;

    // Outer rear sanctuary pilasters protruding 0.6m in front of rear wall (inner pair covered by sanctum statues)
    for (const bx of [-12.2, 12.2]) {
      this.physics.addStaticBox(
        { x: bx, y: m.templePlatformTopY + 7.5, z: m.templeRearWallZ - 1.7 },
        { x: 1.05, y: 8.0, z: 1.1 },
        worldGroup
      );
      templeEnclosureWalls++;
    }

    // -----------------------------------------------------------------------
    // 3. ELEVATED TEMPLE COMBAT PLATFORM & PARAPET COLLIDERS
    // -----------------------------------------------------------------------
    const platW = m.templePlatformMaxX - m.templePlatformMinX;
    const platD = m.templePlatformBackZ - m.templePlatformFrontZ;
    const platCenterZ = (m.templePlatformFrontZ + m.templePlatformBackZ) * 0.5;
    const slabH = m.templePlatformTopY + 1.5;
    this.physics.addStaticBox(
      { x: 0, y: -1.5 + slabH * 0.5, z: platCenterZ },
      { x: platW * 0.5 + 0.4, y: slabH * 0.5, z: platD * 0.5 + 0.4 },
      worldGroup
    );
    platformColliders++;

    // Front terrace parapet colliders (leaves center stair & flanking stairs completely open)
    for (const [x0, x1] of [
      [-11.8, -6.5],
      [6.5, 11.8],
    ] as const) {
      this.physics.addStaticBox(
        { x: (x0 + x1) * 0.5, y: m.templePlatformTopY + 0.55, z: m.templePlatformFrontZ + 0.36 },
        { x: (x1 - x0) * 0.5, y: 0.6, z: 0.45 },
        worldGroup
      );
      parapetColliders++;
    }

    // -----------------------------------------------------------------------
    // 4. TRAVERSABLE SMOOTH INCLINED RAMP COLLIDERS FOR ALL 3 TEMPLE STAIRCASES
    // -----------------------------------------------------------------------
    for (const stair of TempleLayout.getStaircases()) {
      const run = stair.endZ - stair.startZ;
      const rise = stair.endY - stair.startY;
      const slopeLen = Math.hypot(run, rise);
      const pitchAngle = -Math.atan2(rise, run);
      const rampThickness = 0.9;

      const cosP = Math.cos(Math.abs(pitchAngle));
      const sinP = Math.sin(Math.abs(pitchAngle));
      const midZ = (stair.startZ + stair.endZ) * 0.5 + sinP * (rampThickness * 0.5);
      const midY = (stair.startY + stair.endY) * 0.5 - cosP * (rampThickness * 0.5);

      const rot = Quaternion.RotationYawPitchRoll(0, pitchAngle, 0);
      this.physics.addStaticOrientedBox(
        { x: stair.centerX, y: midY, z: midZ },
        { x: stair.width * 0.5, y: rampThickness * 0.5, z: slopeLen * 0.5 + 0.25 },
        rot,
        worldGroup
      );
      staircaseRamps++;

      // Solid balustrades + foot pylons flanking the grand central staircase
      if (stair.hasBalustrades) {
        for (const side of [-1, 1]) {
          const bx = stair.centerX + side * (stair.width * 0.5 + 0.85);
          this.physics.addStaticBox(
            { x: bx, y: (stair.startY + stair.endY) * 0.5 + 0.5, z: (stair.startZ + stair.endZ) * 0.5 },
            { x: 0.9, y: 3.2, z: run * 0.5 + 0.6 },
            worldGroup
          );
          platformColliders++;

          // Foot entrance pylon collider (eliminates 1.25m uncollided front overhang)
          this.physics.addStaticBox(
            { x: bx, y: stair.startY + 1.1, z: stair.startZ - 0.7 },
            { x: 1.15, y: 1.65, z: 1.15 },
            worldGroup
          );
          platformColliders++;
        }
      }
    }

    // -----------------------------------------------------------------------
    // 5. SOLID TEMPLE COLUMNS (SIMPLIFIED CYLINDER COLLIDERS)
    // -----------------------------------------------------------------------
    for (const col of TempleLayout.getTempleColumns()) {
      const halfH = col.height * 0.5;
      this.physics.addStaticCylinder(
        { x: col.x, y: col.baseY + halfH, z: col.z },
        halfH,
        col.radius * 1.12,
        worldGroup
      );
      columnColliders++;
    }

    // -----------------------------------------------------------------------
    // 6. SIMPLIFIED COLLIDERS FOR THE 8 SPARSE INTERNAL COVER LANDMARKS
    // -----------------------------------------------------------------------
    for (const item of TempleLayout.getSparseInternalCover()) {
      const groundY = ArenaHeightfield.sampleHeight(item.x, item.z);
      const s = item.scale;
      const rot = Quaternion.RotationYawPitchRoll(item.yaw, 0, 0);
      const cosY = Math.cos(item.yaw);
      const sinY = Math.sin(item.yaw);

      const addLocalBox = (
        lx: number,
        ly: number,
        lz: number,
        hx: number,
        hy: number,
        hz: number
      ) => {
        this.physics.addStaticOrientedBox(
          {
            x: item.x + lx * cosY + lz * sinY,
            y: groundY + ly,
            z: item.z - lx * sinY + lz * cosY,
          },
          { x: hx, y: hy, z: hz },
          rot,
          worldGroup
        );
        coverColliders++;
      };

      switch (item.kind) {
        case "fallenColumn":
          addLocalBox(0, 0.7 * s, 0, 2.85 * s, 0.95 * s, 0.95 * s);
          addLocalBox(-3.4 * s, 1.1 * s, -0.8 * s, 1.05 * s, 1.4 * s, 1.05 * s);
          break;
        case "ruinedWall":
          addLocalBox(0.1 * s, 1.05 * s, 0.1 * s, 3.0 * s, 1.35 * s, 0.85 * s);
          break;
        case "brokenPillarPair":
          this.physics.addStaticCylinder(
            { x: item.x, y: groundY + 3.4 * s, z: item.z },
            3.6 * s,
            1.2 * s,
            worldGroup
          );
          coverColliders++;
          addLocalBox(2.5 * s, 0.6 * s, 1.1 * s, 1.25 * s, 0.75 * s, 1.15 * s);
          break;
        case "fallenMonolith":
          addLocalBox(0.4 * s, 1.05 * s, 0.2 * s, 2.4 * s, 1.35 * s, 1.35 * s);
          break;
        case "ruinedArchway":
          // Only collide the twin piers -> center 4.4m opening remains fully traversable
          addLocalBox(-2.4 * s, 2.1 * s, 0, 0.82 * s, 2.4 * s, 0.85 * s);
          addLocalBox(2.4 * s, 2.1 * s, 0, 0.82 * s, 2.4 * s, 0.85 * s);
          break;
        case "fallenStatue":
          addLocalBox(-2.2 * s, 0.75 * s, -0.6 * s, 1.35 * s, 0.95 * s, 1.25 * s);
          addLocalBox(1.1 * s, 0.85 * s, 0.25 * s, 2.1 * s, 1.05 * s, 1.2 * s);
          break;
        case "breachedBarrier":
          // Twin low barrier wings with wide 4.4m clear central walkway
          addLocalBox(-4.2 * s, 0.95 * s, 0, 2.15 * s, 1.15 * s, 0.75 * s);
          addLocalBox(4.2 * s, 0.95 * s, 0, 2.15 * s, 1.15 * s, 0.75 * s);
          break;
        case "tiltedEntablature":
          addLocalBox(0, 0.65 * s, 0, 1.8 * s, 0.85 * s, 1.0 * s);
          break;
      }
    }

    // -----------------------------------------------------------------------
    // 6B. MODULE 02B.2 CURVED PROMENADES, PARAPET BAYS, CONNECTOR BRIDGES & CURVED STAIRS
    // -----------------------------------------------------------------------
    for (const prom of TempleLayout.getElevatedPromenades()) {
      const segCount = prom.id === "dais-south-overlook" ? 4 : 8;
      const startRad = (prom.startDeg * Math.PI) / 180;
      const endRad = (prom.endDeg * Math.PI) / 180;
      const stepRad = (endRad - startRad) / segCount;
      const midR = (prom.innerRadius + prom.outerRadius) * 0.5;
      const radialDepth = prom.outerRadius - prom.innerRadius + 0.4;
      const chord = 2 * midR * Math.sin(stepRad * 0.5) + 0.65;
      const slabBottom = -1.2;
      const slabH = prom.topY - slabBottom;

      for (let i = 0; i < segCount; i++) {
        const a = startRad + (i + 0.5) * stepRad;
        const cx = Math.cos(a) * midR;
        const cz = Math.sin(a) * midR;
        const yaw = Math.atan2(cx, cz);
        const rot = Quaternion.RotationYawPitchRoll(yaw, 0, 0);
        this.physics.addStaticOrientedBox(
          { x: cx, y: slabBottom + slabH * 0.5, z: cz },
          { x: chord * 0.5, y: slabH * 0.5, z: radialDepth * 0.5 },
          rot,
          worldGroup
        );
        promenadeColliders++;
      }

      // Simplified colliders for solid broken knee-wall parapet bays (drop-down notches stay open!)
      if (prom.hasParapet) {
        const arcSpanDeg = prom.endDeg - prom.startDeg;
        const bayCount = prom.id === "dais-south-overlook" ? 3 : 5;
        const degPerBay = arcSpanDeg / bayCount;
        const parapetR = prom.innerRadius + 0.32;

        for (let b = 0; b < bayCount; b++) {
          if (prom.id === "dais-south-overlook" && b === 1) continue;
          if (prom.id !== "dais-south-overlook" && b === 2) continue;

          const pStartRad = ((prom.startDeg + b * degPerBay + 1.8) * Math.PI) / 180;
          const pEndRad = ((prom.startDeg + (b + 1) * degPerBay - 1.8) * Math.PI) / 180;
          if (pEndRad <= pStartRad) continue;

          const pMidRad = (pStartRad + pEndRad) * 0.5;
          const pChord = 2 * parapetR * Math.sin((pEndRad - pStartRad) * 0.5);
          const wallH = b % 2 === 0 ? 0.92 : 0.64;
          const px = Math.cos(pMidRad) * parapetR;
          const pz = Math.sin(pMidRad) * parapetR;
          const pyaw = Math.atan2(px, pz);
          const prot = Quaternion.RotationYawPitchRoll(pyaw, 0, 0);

          this.physics.addStaticOrientedBox(
            { x: px, y: prom.topY + wallH * 0.5, z: pz },
            { x: pChord * 0.5, y: wallH * 0.5, z: 0.3 },
            prot,
            worldGroup
          );
          parapetColliders++;
        }
      }
    }

    // NW & NE Temple Connector Bridges (solid deck + cleanly seated under-deck abutment piers)
    for (const br of TempleLayout.getTempleConnectorBridges()) {
      const dx = br.endX - br.startX;
      const dz = br.endZ - br.startZ;
      const length = Math.hypot(dx, dz);
      const midX = (br.startX + br.endX) * 0.5;
      const midZ = (br.startZ + br.endZ) * 0.5;
      const midY = (br.startY + br.endY) * 0.5;
      const yaw = Math.atan2(dx, dz);
      const rot = Quaternion.RotationYawPitchRoll(yaw, 0, 0);

      const deckThickness = 0.52;
      this.physics.addStaticOrientedBox(
        { x: midX, y: midY - deckThickness * 0.5, z: midZ },
        { x: br.width * 0.5, y: deckThickness * 0.5, z: (length + 1.2) * 0.5 },
        rot,
        worldGroup
      );
      promenadeColliders++;

      // Fixed in Module 02B.5: pierTop terminates strictly at deck underside (midY - deckThickness)
      // so piers never protrude above the bridge walkway surface!
      const pierBottomY = -1.2;
      const pierTopY = midY - deckThickness;
      const pierH = Math.max(0.4, pierTopY - pierBottomY);

      for (const endFrac of [0.08, 0.92]) {
        const px = br.startX + dx * endFrac;
        const pz = br.startZ + dz * endFrac;
        this.physics.addStaticOrientedBox(
          { x: px, y: pierBottomY + pierH * 0.5, z: pz },
          { x: br.width * 0.48, y: pierH * 0.5, z: 0.9 },
          rot,
          worldGroup
        );
        promenadeColliders++;
      }
    }

    // Curved Access Staircases (exact normal-offset smooth tangential ramp boxes — 0.00cm lip error!)
    for (const cs of TempleLayout.getCurvedStaircases()) {
      const rampSubSegs = 4;
      const degSpan = cs.highDeg - cs.lowDeg;
      const subDeg = degSpan / rampSubSegs;
      const midR = (cs.innerRadius + cs.outerRadius) * 0.5;
      const radialW = cs.outerRadius - cs.innerRadius + 0.25;
      const risePerSeg = (cs.highY - cs.lowY) / rampSubSegs;

      for (let i = 0; i < rampSubSegs; i++) {
        const d0 = cs.lowDeg + i * subDeg;
        const d1 = cs.lowDeg + (i + 1) * subDeg;
        const r0 = (d0 * Math.PI) / 180;
        const r1 = (d1 * Math.PI) / 180;
        const x0 = Math.cos(r0) * midR;
        const z0 = Math.sin(r0) * midR;
        const x1 = Math.cos(r1) * midR;
        const z1 = Math.sin(r1) * midR;

        const runDx = x1 - x0;
        const runDz = z1 - z0;
        const runLen = Math.hypot(runDx, runDz);
        const dirX = runDx / Math.max(runLen, 1e-5);
        const dirZ = runDz / Math.max(runLen, 1e-5);
        const slopeLen = Math.hypot(runLen, risePerSeg);
        const yaw = Math.atan2(runDx, runDz);
        const pitch = -Math.atan2(risePerSeg, runLen);

        const y0 = cs.lowY + i * risePerSeg;
        const y1 = cs.lowY + (i + 1) * risePerSeg;
        const rampThick = 0.85;
        const halfT = rampThick * 0.5;
        const cosP = Math.cos(Math.abs(pitch));
        const sinP = Math.sin(Math.abs(pitch));

        const rot = Quaternion.RotationYawPitchRoll(yaw, pitch, 0);
        // Shift center along -localUpWorld = (+dirX*sinP, -cosP, +dirZ*sinP) so top plane
        // passes precisely through (x0, y0, z0) -> (x1, y1, z1) with zero vertical overshoot.
        this.physics.addStaticOrientedBox(
          {
            x: (x0 + x1) * 0.5 + dirX * sinP * halfT,
            y: (y0 + y1) * 0.5 - cosP * halfT,
            z: (z0 + z1) * 0.5 + dirZ * sinP * halfT,
          },
          { x: radialW * 0.5, y: halfT, z: slopeLen * 0.5 + 0.18 },
          rot,
          worldGroup
        );
        staircaseRamps++;
      }
    }

    // -----------------------------------------------------------------------
    // 6C. MODULE 02B.3 MONUMENTAL STATUES & DESTROYED PILLARS (SIMPLIFIED COLLIDERS)
    //     Small rubble blocks, polish debris & scrub tufts intentionally have NO colliders.
    // -----------------------------------------------------------------------
    for (const st of TempleLayout.getMonumentalStatues()) {
      const baseY = st.onTerrace
        ? m.templePlatformTopY
        : ArenaHeightfield.sampleHeight(st.x, st.z);
      const totalH = st.pedestalHeight + 3.4 * st.scale;
      const rot = Quaternion.RotationYawPitchRoll(st.yaw, 0, 0);

      this.physics.addStaticOrientedBox(
        { x: st.x, y: baseY + totalH * 0.5 - 0.25, z: st.z },
        {
          x: st.pedestalHalfWidth * 1.08,
          y: totalH * 0.5 + 0.25,
          z: st.pedestalHalfWidth * 1.08,
        },
        rot,
        worldGroup
      );
      statueColliders++;
    }

    for (const p of TempleLayout.getRuinedPillars()) {
      const gy = ArenaHeightfield.sampleHeight(p.x, p.z);
      const totalH = p.standingHeight + 1.1;

      this.physics.addStaticCylinder(
        { x: p.x, y: gy + totalH * 0.5 - 0.2, z: p.z },
        totalH * 0.5 + 0.2,
        p.radius * 1.24,
        worldGroup
      );
      pillarColliders++;

      if (p.hasFallenDrum) {
        const dist = p.radius * 2.55;
        const fx = p.x + Math.cos(p.fallenOffsetAngle) * dist;
        const fz = p.z + Math.sin(p.fallenOffsetAngle) * dist;
        const fgy = ArenaHeightfield.sampleHeight(fx, fz);
        const drumLen = p.kind === "fallenSplitColumn" ? 3.2 : 2.15;
        const rot = Quaternion.RotationYawPitchRoll(p.fallenOffsetAngle + 0.4, 0, 0);

        this.physics.addStaticOrientedBox(
          { x: fx, y: fgy + p.radius * 0.5, z: fz },
          { x: drumLen * 0.5, y: p.radius * 0.85, z: p.radius * 0.95 },
          rot,
          worldGroup
        );
        pillarColliders++;
      }
    }

    // -----------------------------------------------------------------------
    // 7. SAFETY SUB-FLOOR UNDER ENTIRE ENCLOSED ARENA + TEMPLE
    // -----------------------------------------------------------------------
    this.physics.addStaticBox(
      { x: 0, y: -1.8, z: 6.0 },
      { x: m.wallCenterRadius + 8, y: 0.6, z: m.wallCenterRadius + 16 },
      worldGroup
    );
    platformColliders++;

    const totalStaticBodies =
      perimeterSegments +
      towerColliders +
      templeEnclosureWalls +
      staircaseRamps +
      platformColliders +
      promenadeColliders +
      parapetColliders +
      columnColliders +
      coverColliders +
      statueColliders +
      pillarColliders;

    return {
      perimeterSegments,
      towerColliders,
      templeEnclosureWalls,
      staircaseRamps,
      platformColliders,
      promenadeColliders,
      parapetColliders,
      columnColliders,
      coverColliders,
      statueColliders,
      pillarColliders,
      totalStaticBodies,
    };
  }
}
