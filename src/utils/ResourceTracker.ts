import type {
  AbstractMesh,
  BaseTexture,
  Camera,
  Light,
  Material,
} from "@babylonjs/core";
import { Logger } from "./Logger";

export interface DisposableResource {
  dispose(): void;
}

export interface ResourceCounts {
  readonly meshes: number;
  readonly materials: number;
  readonly textures: number;
  readonly lights: number;
  readonly cameras: number;
  readonly customDisposables: number;
}

/**
 * Deterministic resource ownership registry for scenes and subsystems.
 * Guarantees explicit disposal of meshes, materials, textures, lights, cameras,
 * and auxiliary disposables (e.g., ShadowGenerator, event unsubscribers) without
 * double-disposing shared materials or leaking GPU memory across scene reloads.
 */
export class ResourceTracker {
  private readonly ownerName: string;
  private readonly meshes = new Set<AbstractMesh>();
  private readonly materials = new Set<Material>();
  private readonly textures = new Set<BaseTexture>();
  private readonly lights = new Set<Light>();
  private readonly cameras = new Set<Camera>();
  private readonly disposables = new Set<DisposableResource>();
  private readonly cleanups = new Set<() => void>();

  constructor(ownerName: string) {
    this.ownerName = ownerName;
  }

  public trackMesh<T extends AbstractMesh>(mesh: T): T {
    this.meshes.add(mesh);
    return mesh;
  }

  public untrackAndDisposeMesh(mesh: AbstractMesh, disposeMaterial = false): void {
    this.meshes.delete(mesh);
    if (!mesh.isDisposed()) {
      mesh.dispose(false, disposeMaterial);
    }
  }

  public trackMaterial<T extends Material>(material: T): T {
    this.materials.add(material);
    return material;
  }

  public untrackAndDisposeMaterial(material: Material, disposeTextures = false): void {
    this.materials.delete(material);
    try {
      material.dispose(true, disposeTextures);
    } catch (err) {
      Logger.warn("ResourceTracker", `[${this.ownerName}] Failed to dispose material "${material.name}".`, err);
    }
  }

  public trackTexture<T extends BaseTexture>(texture: T): T {
    this.textures.add(texture);
    return texture;
  }

  public trackLight<T extends Light>(light: T): T {
    this.lights.add(light);
    return light;
  }

  public trackCamera<T extends Camera>(camera: T): T {
    this.cameras.add(camera);
    return camera;
  }

  public trackDisposable<T extends DisposableResource>(item: T): T {
    this.disposables.add(item);
    return item;
  }

  public trackCleanup(fn: () => void): () => void {
    this.cleanups.add(fn);
    return fn;
  }

  public getCounts(): ResourceCounts {
    return {
      meshes: this.meshes.size,
      materials: this.materials.size,
      textures: this.textures.size,
      lights: this.lights.size,
      cameras: this.cameras.size,
      customDisposables: this.disposables.size + this.cleanups.size,
    };
  }

  public disposeAll(): void {
    for (const fn of this.cleanups) {
      try {
        fn();
      } catch (err) {
        Logger.warn("ResourceTracker", `[${this.ownerName}] Cleanup callback failed.`, err);
      }
    }
    this.cleanups.clear();

    for (const item of this.disposables) {
      try {
        item.dispose();
      } catch (err) {
        Logger.warn("ResourceTracker", `[${this.ownerName}] Custom disposable failed.`, err);
      }
    }
    this.disposables.clear();

    // Dispose meshes without destroying shared materials (materials are disposed explicitly below)
    for (const mesh of this.meshes) {
      try {
        if (!mesh.isDisposed()) {
          mesh.dispose(false, false);
        }
      } catch (err) {
        Logger.warn("ResourceTracker", `[${this.ownerName}] Mesh dispose failed: ${mesh.name}`, err);
      }
    }
    this.meshes.clear();

    // Dispose tracked materials with forceDisposeEffect = true
    for (const material of this.materials) {
      try {
        material.dispose(true, false);
      } catch (err) {
        Logger.warn("ResourceTracker", `[${this.ownerName}] Material dispose failed: ${material.name}`, err);
      }
    }
    this.materials.clear();

    for (const texture of this.textures) {
      try {
        texture.dispose();
      } catch (err) {
        Logger.warn("ResourceTracker", `[${this.ownerName}] Texture dispose failed: ${texture.name}`, err);
      }
    }
    this.textures.clear();

    for (const light of this.lights) {
      try {
        light.dispose();
      } catch (err) {
        Logger.warn("ResourceTracker", `[${this.ownerName}] Light dispose failed: ${light.name}`, err);
      }
    }
    this.lights.clear();

    for (const camera of this.cameras) {
      try {
        camera.dispose();
      } catch (err) {
        Logger.warn("ResourceTracker", `[${this.ownerName}] Camera dispose failed: ${camera.name}`, err);
      }
    }
    this.cameras.clear();
  }
}
