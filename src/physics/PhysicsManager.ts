import RAPIER from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3, type AbstractMesh } from "@babylonjs/core";
import { GameConfig } from "../core/GameConfig";
import { Logger } from "../utils/Logger";
import { CollisionLayer, makeCollisionGroups } from "./CollisionLayers";

export interface KinematicCharacterHandle {
  readonly body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  readonly controller: RAPIER.KinematicCharacterController;
  halfHeight: number;
  radius: number;
}

export interface SyncedRigidBody {
  readonly id: string;
  readonly handle: number;
  readonly body: RAPIER.RigidBody;
  readonly mesh: AbstractMesh;
  readonly prevPos: Vector3;
  readonly currPos: Vector3;
  readonly prevRot: Quaternion;
  readonly currRot: Quaternion;
}

export class PhysicsManager {
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private world: RAPIER.World | null = null;
  private readonly syncedBodies = new Map<string, SyncedRigidBody>();
  private readonly staticHandles = new Set<number>();
  private readonly deadBodyIds: string[] = [];
  private readonly nextKinematicTranslation = { x: 0, y: 0, z: 0 };
  private nextBodySeq = 1;

  public async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = RAPIER.init()
      .then(() => {
        this.initialized = true;
        this.createWorld();
        Logger.info("PhysicsManager", "Rapier3D WASM physics engine initialized.");
      })
      .catch((err) => {
        this.initPromise = null;
        Logger.error("PhysicsManager", "Failed to initialize Rapier3D WASM module.", err);
        throw err;
      });

    return this.initPromise;
  }

  public createWorld(gravity = { x: 0, y: -9.81, z: 0 }): void {
    if (!this.initialized) {
      throw new Error("PhysicsManager.createWorld() called before initialize().");
    }
    this.clearWorld();
    this.world = new RAPIER.World(gravity);
  }

  public clearWorld(): void {
    this.syncedBodies.clear();
    this.staticHandles.clear();
    if (this.world) {
      try {
        this.world.free();
      } catch (err) {
        Logger.warn("PhysicsManager", "Error freeing Rapier world.", err);
      }
      this.world = null;
    }
  }

  public step(fixedDeltaSec: number): void {
    if (!this.world) return;

    // Zero-allocation fast path when only static world geometry exists
    if (this.syncedBodies.size === 0) {
      this.world.timestep = fixedDeltaSec;
      this.world.step();
      return;
    }

    for (const record of this.syncedBodies.values()) {
      record.prevPos.copyFrom(record.currPos);
      record.prevRot.copyFrom(record.currRot);
    }

    this.world.timestep = fixedDeltaSec;
    this.world.step();

    const killFloorY = GameConfig.physics.killFloorY;
    this.deadBodyIds.length = 0;

    for (const [id, record] of this.syncedBodies.entries()) {
      if (record.mesh.isDisposed() || !this.world.bodies.contains(record.handle)) {
        this.deadBodyIds.push(id);
        continue;
      }

      const t = record.body.translation();
      const r = record.body.rotation();

      if (
        !Number.isFinite(t.x) ||
        !Number.isFinite(t.y) ||
        !Number.isFinite(t.z) ||
        !Number.isFinite(r.x) ||
        !Number.isFinite(r.y) ||
        !Number.isFinite(r.z) ||
        !Number.isFinite(r.w)
      ) {
        Logger.warn("PhysicsManager", `Non-finite transform on body ${id}; resetting body.`);
        record.body.setTranslation({ x: 0, y: 6, z: 0 }, true);
        record.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        record.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        record.currPos.set(0, 6, 0);
        record.prevPos.copyFrom(record.currPos);
        record.currRot.set(0, 0, 0, 1);
        record.prevRot.copyFrom(record.currRot);
        continue;
      }

      if (t.y < killFloorY) {
        record.body.setTranslation({ x: 0, y: 6.5, z: 0 }, true);
        record.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        record.currPos.set(0, 6.5, 0);
        record.prevPos.copyFrom(record.currPos);
        continue;
      }

      record.currPos.set(t.x, t.y, t.z);
      record.currRot.set(r.x, r.y, r.z, r.w);
    }

    for (let i = 0; i < this.deadBodyIds.length; i++) {
      this.removeBody(this.deadBodyIds[i]);
    }
    this.deadBodyIds.length = 0;
  }

  public interpolateVisuals(alpha: number): void {
    const t = Math.max(0, Math.min(1, alpha));
    for (const record of this.syncedBodies.values()) {
      if (record.mesh.isDisposed()) continue;

      Vector3.LerpToRef(record.prevPos, record.currPos, t, record.mesh.position);
      if (!record.mesh.rotationQuaternion) {
        record.mesh.rotationQuaternion = Quaternion.Identity();
      }
      Quaternion.SlerpToRef(record.prevRot, record.currRot, t, record.mesh.rotationQuaternion);
    }
  }

  /**
   * Creates a Rapier kinematic capsule with a slope-aware character controller.
   * The caller owns the returned handle and must dispose it before clearWorld().
   */
  public createKinematicCharacter(
    position: { x: number; y: number; z: number },
    halfHeight: number,
    radius: number
  ): KinematicCharacterHandle {
    const world = this.requireWorld();
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
        position.x,
        position.y,
        position.z
      )
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, radius)
        .setFriction(0.0)
        .setRestitution(0.0)
        .setCollisionGroups(makeCollisionGroups(CollisionLayer.PLAYER, CollisionLayer.WORLD)),
      body
    );
    const controller = world.createCharacterController(0.04);
    controller.setSlideEnabled(true);
    controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    controller.setMinSlopeSlideAngle((58 * Math.PI) / 180);
    controller.enableAutostep(0.32, 0.22, true);
    controller.enableSnapToGround(0.18);
    return { body, collider, controller, halfHeight, radius };
  }

  /** Resolves requested displacement against Rapier and queues the next kinematic pose. */
  public moveKinematicCharacter(
    character: KinematicCharacterHandle,
    desired: { x: number; y: number; z: number }
  ): boolean {
    character.controller.computeColliderMovement(character.collider, desired);
    const movement = character.controller.computedMovement();
    const current = character.body.translation();
    this.nextKinematicTranslation.x = current.x + movement.x;
    this.nextKinematicTranslation.y = current.y + movement.y;
    this.nextKinematicTranslation.z = current.z + movement.z;
    character.body.setNextKinematicTranslation(this.nextKinematicTranslation);
    return character.controller.computedGrounded();
  }

  /**
   * Copies the kinematic body's authoritative world translation into `out`
   * without allocating a new position object in the movement hot path.
   */
  public getKinematicCharacterPositionToRef(
    character: KinematicCharacterHandle,
    out: { x: number; y: number; z: number }
  ): void {
    const p = character.body.translation();
    out.x = p.x;
    out.y = p.y;
    out.z = p.z;
  }

  public getKinematicCharacterPosition(character: KinematicCharacterHandle): {
    x: number;
    y: number;
    z: number;
  } {
    const p = character.body.translation();
    return { x: p.x, y: p.y, z: p.z };
  }

  /**
   * Checks whether the kinematic capsule has enough vertical clearance above it
   * to safely expand by `requiredClearanceMeters` (e.g. standing up from crouch).
   */
  public checkKinematicHeadroom(
    character: KinematicCharacterHandle,
    requiredClearanceMeters: number
  ): boolean {
    if (!this.world || requiredClearanceMeters <= 0.01) return true;
    character.controller.computeColliderMovement(character.collider, {
      x: 0,
      y: requiredClearanceMeters,
      z: 0,
    });
    const allowed = character.controller.computedMovement();
    return allowed.y >= requiredClearanceMeters - 0.04;
  }

  /**
   * Safely resizes a Rapier kinematic character capsule while keeping its bottom
   * ground-contact plane anchored at the same world elevation.
   */
  public resizeKinematicCharacter(
    character: KinematicCharacterHandle,
    nextHalfHeight: number,
    nextRadius = character.radius
  ): boolean {
    if (!this.world || !this.world.bodies.contains(character.body.handle)) return false;
    const deltaBottomToCenter =
      nextHalfHeight + nextRadius - (character.halfHeight + character.radius);

    if (deltaBottomToCenter > 0.01) {
      if (!this.checkKinematicHeadroom(character, deltaBottomToCenter * 2)) {
        return false;
      }
    }

    const prevCollider = character.collider;
    const nextCollider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(nextHalfHeight, nextRadius)
        .setFriction(0.0)
        .setRestitution(0.0)
        .setCollisionGroups(makeCollisionGroups(CollisionLayer.PLAYER, CollisionLayer.WORLD)),
      character.body
    );
    this.world.removeCollider(prevCollider, false);
    character.collider = nextCollider;
    character.halfHeight = nextHalfHeight;
    character.radius = nextRadius;

    const pos = character.body.translation();
    character.body.setTranslation(
      { x: pos.x, y: pos.y + deltaBottomToCenter, z: pos.z },
      true
    );
    return true;
  }

  public disposeKinematicCharacter(character: KinematicCharacterHandle): void {
    character.controller.free();
    if (this.world && this.world.bodies.contains(character.body.handle)) {
      this.world.removeRigidBody(character.body);
    }
  }

  public addStaticBox(
    position: { x: number; y: number; z: number },
    halfExtents: { x: number; y: number; z: number },
    collisionGroups = makeCollisionGroups(CollisionLayer.WORLD, CollisionLayer.ALL)
  ): RAPIER.RigidBody {
    const world = this.requireWorld();
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(
      position.x,
      position.y,
      position.z
    );
    const body = world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      halfExtents.x,
      halfExtents.y,
      halfExtents.z
    )
      .setFriction(0.8)
      .setRestitution(0.15)
      .setCollisionGroups(collisionGroups);
    world.createCollider(colliderDesc, body);
    this.staticHandles.add(body.handle);
    return body;
  }

  public addStaticOrientedBox(
    position: { x: number; y: number; z: number },
    halfExtents: { x: number; y: number; z: number },
    rotation: { x: number; y: number; z: number; w: number },
    collisionGroups = makeCollisionGroups(CollisionLayer.WORLD, CollisionLayer.ALL)
  ): RAPIER.RigidBody {
    const world = this.requireWorld();
    const bodyDesc = RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z)
      .setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w });
    const body = world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      halfExtents.x,
      halfExtents.y,
      halfExtents.z
    )
      .setFriction(0.85)
      .setRestitution(0.1)
      .setCollisionGroups(collisionGroups);
    world.createCollider(colliderDesc, body);
    this.staticHandles.add(body.handle);
    return body;
  }

  public addStaticCylinder(
    position: { x: number; y: number; z: number },
    halfHeight: number,
    radius: number,
    collisionGroups = makeCollisionGroups(CollisionLayer.WORLD, CollisionLayer.ALL)
  ): RAPIER.RigidBody {
    const world = this.requireWorld();
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(
      position.x,
      position.y,
      position.z
    );
    const body = world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.cylinder(halfHeight, radius)
      .setFriction(0.85)
      .setRestitution(0.1)
      .setCollisionGroups(collisionGroups);
    world.createCollider(colliderDesc, body);
    this.staticHandles.add(body.handle);
    return body;
  }

  public addStaticTrimesh(
    vertices: Float32Array,
    indices: Uint32Array,
    collisionGroups = makeCollisionGroups(CollisionLayer.WORLD, CollisionLayer.ALL)
  ): RAPIER.RigidBody {
    const world = this.requireWorld();
    const bodyDesc = RAPIER.RigidBodyDesc.fixed();
    const body = world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.trimesh(vertices, indices)
      .setFriction(0.85)
      .setRestitution(0.1)
      .setCollisionGroups(collisionGroups);
    world.createCollider(colliderDesc, body);
    this.staticHandles.add(body.handle);
    return body;
  }

  public addDynamicBox(
    mesh: AbstractMesh,
    halfExtents: { x: number; y: number; z: number },
    options?: {
      mass?: number;
      restitution?: number;
      friction?: number;
      collisionGroups?: number;
    }
  ): SyncedRigidBody {
    const world = this.requireWorld();
    const pos = mesh.position;
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setLinearDamping(0.08)
      .setAngularDamping(0.12)
      .setCcdEnabled(true);

    const body = world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      halfExtents.x,
      halfExtents.y,
      halfExtents.z
    )
      .setMass(options?.mass ?? 1.5)
      .setFriction(options?.friction ?? 0.65)
      .setRestitution(options?.restitution ?? 0.25)
      .setCollisionGroups(
        options?.collisionGroups ?? makeCollisionGroups(CollisionLayer.DEBRIS, CollisionLayer.ALL)
      );

    world.createCollider(colliderDesc, body);

    if (!mesh.rotationQuaternion) {
      mesh.rotationQuaternion = Quaternion.Identity();
    }

    const id = `rb_${this.nextBodySeq++}`;
    const record: SyncedRigidBody = {
      id,
      handle: body.handle,
      body,
      mesh,
      prevPos: pos.clone(),
      currPos: pos.clone(),
      prevRot: mesh.rotationQuaternion.clone(),
      currRot: mesh.rotationQuaternion.clone(),
    };
    this.syncedBodies.set(id, record);
    return record;
  }

  public removeBody(id: string): void {
    const record = this.syncedBodies.get(id);
    if (!record) return;
    this.syncedBodies.delete(id);

    if (this.world && this.world.bodies.contains(record.handle)) {
      this.world.removeRigidBody(record.body);
    }
  }

  public getBodyCount(): number {
    return this.world ? this.world.bodies.len() : 0;
  }

  public getDynamicBodyCount(): number {
    return this.syncedBodies.size;
  }

  public isReady(): boolean {
    return this.initialized && this.world !== null;
  }

  private requireWorld(): RAPIER.World {
    if (!this.world) {
      throw new Error("PhysicsManager world is not active. Call createWorld() first.");
    }
    return this.world;
  }

  public dispose(): void {
    this.clearWorld();
  }
}
