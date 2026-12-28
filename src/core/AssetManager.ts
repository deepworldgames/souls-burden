import "@babylonjs/loaders/glTF";
import {
  AssetContainer,
  LoadAssetContainerAsync,
  Scene,
  Texture,
} from "@babylonjs/core";
import { resolveAssetUrl } from "../utils/AssetPath";
import { Logger } from "../utils/Logger";

export interface AssetLoadRequest {
  readonly key: string;
  readonly url: string;
  readonly type: "gltf" | "texture";
}

interface ScopedContainer {
  readonly container: AssetContainer;
  readonly scene: Scene;
}

interface ScopedTexture {
  readonly texture: Texture;
  readonly scene: Scene;
  disposed: boolean;
}

export class AssetManager {
  private readonly containers = new Map<string, ScopedContainer>();
  private readonly textures = new Map<string, ScopedTexture>();
  private readonly inFlightContainers = new Map<string, Promise<AssetContainer>>();

  public async loadGLTF(key: string, url: string, scene: Scene): Promise<AssetContainer> {
    const existing = this.containers.get(key);
    if (existing && existing.scene === scene && !existing.scene.isDisposed) {
      return existing.container;
    }
    if (existing) {
      this.disposeContainerEntry(key, existing);
    }

    const inflightKey = `${scene.uid}:${key}`;
    const inflight = this.inFlightContainers.get(inflightKey);
    if (inflight) {
      return inflight;
    }

    const resolvedUrl = resolveAssetUrl(url);
    Logger.debug("AssetManager", `Loading glTF/GLB asset "${key}" from ${resolvedUrl}`);
    const loadPromise = LoadAssetContainerAsync(resolvedUrl, scene)
      .then((container) => {
        if (scene.isDisposed) {
          container.dispose();
          throw new Error(`Scene disposed before glTF asset "${key}" finished loading.`);
        }
        this.containers.set(key, { container, scene });
        return container;
      })
      .finally(() => {
        this.inFlightContainers.delete(inflightKey);
      });

    this.inFlightContainers.set(inflightKey, loadPromise);
    return loadPromise;
  }

  public loadTexture(
    key: string,
    url: string,
    scene: Scene,
    anisotropicLevel = 4
  ): Promise<Texture> {
    const existing = this.textures.get(key);
    if (
      existing &&
      existing.scene === scene &&
      !existing.scene.isDisposed &&
      !existing.disposed
    ) {
      return Promise.resolve(existing.texture);
    }
    if (existing) {
      this.disposeTextureEntry(key, existing);
    }

    const resolvedUrl = resolveAssetUrl(url);
    return new Promise<Texture>((resolve, reject) => {
      const texture = new Texture(
        resolvedUrl,
        scene,
        false,
        true,
        Texture.TRILINEAR_SAMPLINGMODE,
        () => {
          if (scene.isDisposed) {
            texture.dispose();
            reject(new Error(`Scene disposed before texture "${key}" finished loading.`));
            return;
          }
          texture.anisotropicFilteringLevel = anisotropicLevel;
          const entry: ScopedTexture = { texture, scene, disposed: false };
          texture.onDisposeObservable.addOnce(() => {
            entry.disposed = true;
          });
          this.textures.set(key, entry);
          resolve(texture);
        },
        (message, exception) => {
          texture.dispose();
          reject(
            new Error(`Failed to load texture "${key}" (${resolvedUrl}): ${message ?? String(exception)}`)
          );
        }
      );
    });
  }

  public async loadBatch(
    requests: readonly AssetLoadRequest[],
    scene: Scene,
    onProgress?: (completed: number, total: number, currentKey: string) => void
  ): Promise<void> {
    const total = requests.length;
    for (let i = 0; i < total; i++) {
      if (scene.isDisposed) {
        throw new Error("Asset batch aborted: target scene was disposed.");
      }
      const req = requests[i];
      onProgress?.(i, total, req.key);
      if (req.type === "gltf") {
        await this.loadGLTF(req.key, req.url, scene);
      } else {
        await this.loadTexture(req.key, req.url, scene);
      }
      onProgress?.(i + 1, total, req.key);
    }
  }

  public getContainer(key: string): AssetContainer | undefined {
    const entry = this.containers.get(key);
    if (!entry || entry.scene.isDisposed) {
      if (entry) this.containers.delete(key);
      return undefined;
    }
    return entry.container;
  }

  public getTexture(key: string): Texture | undefined {
    const entry = this.textures.get(key);
    if (!entry || entry.scene.isDisposed || entry.disposed) {
      if (entry) this.textures.delete(key);
      return undefined;
    }
    return entry.texture;
  }

  public disposeForScene(scene: Scene): void {
    for (const [key, entry] of Array.from(this.containers.entries())) {
      if (entry.scene === scene || entry.scene.isDisposed) {
        this.disposeContainerEntry(key, entry);
      }
    }

    for (const [key, entry] of Array.from(this.textures.entries())) {
      if (entry.scene === scene || entry.scene.isDisposed || entry.disposed) {
        this.disposeTextureEntry(key, entry);
      }
    }
  }

  public disposeAll(): void {
    for (const [key, entry] of Array.from(this.containers.entries())) {
      this.disposeContainerEntry(key, entry);
    }
    this.containers.clear();

    for (const [key, entry] of Array.from(this.textures.entries())) {
      this.disposeTextureEntry(key, entry);
    }
    this.textures.clear();
    this.inFlightContainers.clear();
  }

  private disposeContainerEntry(key: string, entry: ScopedContainer): void {
    this.containers.delete(key);
    try {
      entry.container.dispose();
    } catch (err) {
      Logger.warn("AssetManager", `Error disposing container "${key}".`, err);
    }
  }

  private disposeTextureEntry(key: string, entry: ScopedTexture): void {
    this.textures.delete(key);
    if (entry.disposed) {
      return;
    }
    entry.disposed = true;
    try {
      entry.texture.dispose();
    } catch (err) {
      Logger.warn("AssetManager", `Error disposing texture "${key}".`, err);
    }
  }
}
