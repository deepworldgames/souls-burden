import { FreeCamera, Scene, Vector3 } from "@babylonjs/core";
import { ARENA_TERRAIN_RADIUS } from "../environment/ArenaHeightfield";
import { ArenaNavigation } from "../environment/ArenaNavigation";
import type { InputManager } from "../input/InputManager";
import type { ResourceTracker } from "../utils/ResourceTracker";

/**
 * Cross-platform Free Exploration Camera controlled exclusively via InputManager:
 * - Desktop: WASD / Arrows movement, Space/R ascend, F descend, Shift boost,
 *   Mouse drag or Pointer Lock look, Mouse wheel FOV zoom, [ / ] speed adjust
 * - Mobile: Virtual movement joystick, right-half touch look, touch Up/Down/Fast/Reset buttons
 * - Smooth acceleration/damping + terrain surface collision clearance
 */
export class FreeCameraController {
  public readonly camera: FreeCamera;

  private readonly startPos = new Vector3(0, 7.6, -23.0);
  private readonly startYaw = 0;
  private readonly startPitch = 0.14;
  private readonly defaultFov = 0.85;

  private yaw = 0;
  private pitch = 0.14;
  private targetFov = 0.85;
  private moveSpeed = 12.0;

  private followTarget: Vector3 | null = null;
  private readonly velocity = new Vector3();
  private readonly desiredVelocity = new Vector3();
  private readonly forward = new Vector3();
  private readonly right = new Vector3();

  private readonly minSpeed = 3.0;
  private readonly maxSpeed = 36.0;
  private readonly minFov = 0.42;
  private readonly maxFov = 1.18;
  private readonly maxPitch = Math.PI * 0.46;

  constructor(scene: Scene, resources: ResourceTracker) {
    const cam = resources.trackCamera(
      new FreeCamera("sb-arena-free-camera", this.startPos.clone(), scene)
    );
    cam.minZ = 0.25;
    cam.maxZ = 520;
    cam.fov = this.defaultFov;
    scene.activeCamera = cam;

    this.camera = cam;
    this.resetView();
  }

  /** Enables third-person follow while retaining this single scene camera. */
  public setFollowTarget(target: Vector3 | null): void {
    this.followTarget = target;
    this.velocity.set(0, 0, 0);
  }

  public getYaw(): number {
    return this.yaw;
  }

  public setMoveSpeed(speed: number): void {
    this.moveSpeed = Math.max(this.minSpeed, Math.min(this.maxSpeed, speed));
  }

  public getMoveSpeed(): number {
    return this.moveSpeed;
  }

  public setViewDistance(maxZ: number): void {
    // Always keep sky dome (radius ~210m) cleanly inside far plane
    this.camera.maxZ = Math.max(maxZ, 460);
  }

  public resetView(): void {
    this.camera.position.copyFrom(this.startPos);
    this.yaw = this.startYaw;
    this.pitch = this.startPitch;
    this.targetFov = this.defaultFov;
    this.camera.fov = this.defaultFov;
    this.velocity.set(0, 0, 0);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    if (this.followTarget) {
      const cosPitch = Math.cos(this.pitch);
      const sinPitch = Math.sin(this.pitch);
      const sinYaw = Math.sin(this.yaw);
      const cosYaw = Math.cos(this.yaw);
      this.forward.set(sinYaw * cosPitch, -sinPitch, cosYaw * cosPitch).normalize();
      this.camera.position.set(
        this.followTarget.x - this.forward.x * 5.6,
        this.followTarget.y + 2.0 - this.forward.y * 5.6,
        this.followTarget.z - this.forward.z * 5.6
      );
    }
  }

  public update(deltaSec: number, input: InputManager): void {
    // 1. Camera look (mouse drag / pointer lock / gamepad right stick / mobile touch drag)
    const look = input.getLookDelta();
    if (look.x !== 0 || look.y !== 0) {
      this.yaw += look.x * 1.15;
      this.pitch = Math.max(-this.maxPitch, Math.min(this.maxPitch, this.pitch + look.y * 1.05));
    }
    this.camera.rotation.set(this.pitch, this.yaw, 0);

    // 2. Zoom controls (smooth FOV zoom via mouse wheel or zoom axis)
    const zoom = input.getAxis("zoom");
    if (zoom !== 0) {
      this.targetFov = Math.max(this.minFov, Math.min(this.maxFov, this.targetFov + zoom * 0.065));
    }
    const fovBlend = 1 - Math.exp(-deltaSec * 12);
    this.camera.fov += (this.targetFov - this.camera.fov) * fovBlend;

    // 3. Speed adjustment hotkeys
    if (input.isActionJustPressed("speedUp")) {
      this.setMoveSpeed(this.moveSpeed + 3.0);
    }
    if (input.isActionJustPressed("speedDown")) {
      this.setMoveSpeed(this.moveSpeed - 3.0);
    }

    // 4. Reset camera view
    if (input.isActionJustPressed("resetCamera")) {
      this.resetView();
      return;
    }

    // 5. Third-person follow mode reuses the existing camera and its input path.
    if (this.followTarget) {
      const cosPitch = Math.cos(this.pitch);
      const sinPitch = Math.sin(this.pitch);
      const sinYaw = Math.sin(this.yaw);
      const cosYaw = Math.cos(this.yaw);
      this.forward.set(sinYaw * cosPitch, -sinPitch, cosYaw * cosPitch).normalize();

      const desiredX = this.followTarget.x - this.forward.x * 5.6;
      const desiredY = this.followTarget.y + 2.0 - this.forward.y * 5.6;
      const desiredZ = this.followTarget.z - this.forward.z * 5.6;
      const followBlend = 1 - Math.exp(-deltaSec * 8.5);
      this.camera.position.x += (desiredX - this.camera.position.x) * followBlend;
      this.camera.position.y += (desiredY - this.camera.position.y) * followBlend;
      this.camera.position.z += (desiredZ - this.camera.position.z) * followBlend;
      return;
    }

    // 6. Directional free-flight movement (forward includes camera pitch for smooth inspection)
    const move = input.getMoveVector();
    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);
    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);

    this.forward.set(sinYaw * cosPitch, -sinPitch, cosYaw * cosPitch).normalize();
    this.right.set(cosYaw, 0, -sinYaw).normalize();

    let vertical = 0;
    if (input.isActionDown("ascend")) vertical += 1;
    if (input.isActionDown("descend")) vertical -= 1;

    const speedMult = input.isActionDown("sprint") ? 2.4 : 1.0;
    const effectiveSpeed = this.moveSpeed * speedMult;

    this.desiredVelocity.set(
      (this.forward.x * move.y + this.right.x * move.x) * effectiveSpeed,
      (this.forward.y * move.y + vertical) * effectiveSpeed,
      (this.forward.z * move.y + this.right.z * move.x) * effectiveSpeed
    );

    const damping = 1 - Math.exp(-deltaSec * 10.5);
    Vector3.LerpToRef(this.velocity, this.desiredVelocity, damping, this.velocity);

    this.camera.position.addInPlaceFromFloats(
      this.velocity.x * deltaSec,
      this.velocity.y * deltaSec,
      this.velocity.z * deltaSec
    );

    // 6. Keep camera inside exploration radius and safely above terrain surface
    const maxExploreR = ARENA_TERRAIN_RADIUS - 35;
    const distSq =
      this.camera.position.x * this.camera.position.x +
      this.camera.position.z * this.camera.position.z;
    if (distSq > maxExploreR * maxExploreR) {
      const dist = Math.sqrt(distSq);
      const scale = maxExploreR / dist;
      this.camera.position.x *= scale;
      this.camera.position.z *= scale;
    }

    const walkableY = ArenaNavigation.sampleWalkableHeight(
      this.camera.position.x,
      this.camera.position.z
    );
    const minY = walkableY + 0.65;
    if (this.camera.position.y < minY) {
      this.camera.position.y = minY;
      if (this.velocity.y < 0) this.velocity.y = 0;
    } else if (this.camera.position.y > 72) {
      this.camera.position.y = 72;
      if (this.velocity.y > 0) this.velocity.y = 0;
    }
  }
}
