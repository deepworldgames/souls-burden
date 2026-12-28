import type { AbstractMesh, MorphTarget } from "@babylonjs/core";
import type { CharacterBodyType } from "./CharacterAssetProfile";
import {
  CHARACTER_MORPH_PRESETS,
  HUMANOID_MORPH_PARAMETERS,
  MORPH_PARAMETER_BY_ID,
  type CharacterMorphPresetId,
  type HumanoidMorphTargetId,
} from "./CharacterMorphProfile";

interface BoundMorphEntry {
  readonly id: HumanoidMorphTargetId;
  readonly targets: MorphTarget[];
  readonly bodyScale: number;
  readonly min: number;
  readonly max: number;
  readonly defaultValue: number;
  currentValue: number;
}

/**
 * Real-time facial & body morph target controller driving Babylon.js native
 * `MorphTargetManager` targets across all bound character meshes (`sb_body_mesh`
 * + coordinated `sb_eyes_mesh`).
 *
 * Performance:
 * - Zero per-frame buffer rebuilds or polling; GPU morph weights update strictly
 *   on slider change with epsilon dirty-checking.
 * - Maps normalized slider `[0, 1]` (neutral `0.5`) to signed glTF morph influence
 *   `[-1, +1]` scaled by per-body anatomical bounds (`male` / `female`).
 */
export class CharacterMorphController {
  public readonly bodyType: CharacterBodyType;
  private readonly entries = new Map<HumanoidMorphTargetId, BoundMorphEntry>();
  private readonly meshes: readonly AbstractMesh[];

  constructor(bodyType: CharacterBodyType, meshes: readonly AbstractMesh[]) {
    this.bodyType = bodyType;
    this.meshes = meshes;
    this.bindMeshes(meshes);
  }

  private bindMeshes(meshes: readonly AbstractMesh[]): void {
    this.entries.clear();

    for (const spec of HUMANOID_MORPH_PARAMETERS) {
      const boundTargets: MorphTarget[] = [];
      for (const mesh of meshes) {
        const manager = mesh.morphTargetManager;
        if (!manager) continue;
        const target = manager.getTargetByName(spec.id);
        if (target) {
          target.influence = 0;
          boundTargets.push(target);
        }
      }

      this.entries.set(spec.id, {
        id: spec.id,
        targets: boundTargets,
        bodyScale: spec.bodyScale[this.bodyType],
        min: spec.min,
        max: spec.max,
        defaultValue: spec.defaultValue,
        currentValue: spec.defaultValue,
      });
    }
  }

  public getBoundMeshes(): readonly AbstractMesh[] {
    return this.meshes;
  }

  public hasTarget(id: HumanoidMorphTargetId): boolean {
    const entry = this.entries.get(id);
    return !!entry && entry.targets.length > 0;
  }

  public getBoundTargetCount(): number {
    let count = 0;
    for (const entry of this.entries.values()) {
      if (entry.targets.length > 0) count++;
    }
    return count;
  }

  public getTargetMeshBindingCount(id: HumanoidMorphTargetId): number {
    return this.entries.get(id)?.targets.length ?? 0;
  }

  public getValue(id: HumanoidMorphTargetId): number {
    return this.entries.get(id)?.currentValue ?? 0.5;
  }

  public getSignedInfluence(id: HumanoidMorphTargetId): number {
    const entry = this.entries.get(id);
    if (!entry) return 0;
    return this.sliderToSignedInfluence(entry.currentValue, entry.defaultValue, entry.bodyScale);
  }

  public setValue(id: HumanoidMorphTargetId, rawValue: number): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.targets.length === 0) return false;
    if (!Number.isFinite(rawValue)) return false;

    const clamped = Math.max(entry.min, Math.min(entry.max, rawValue));
    if (Math.abs(clamped - entry.currentValue) < 1e-5) {
      return true;
    }

    entry.currentValue = clamped;
    const influence = this.sliderToSignedInfluence(clamped, entry.defaultValue, entry.bodyScale);
    for (let i = 0; i < entry.targets.length; i++) {
      entry.targets[i].influence = influence;
    }
    return true;
  }

  public applyValues(values: Partial<Record<HumanoidMorphTargetId, number>>): void {
    for (const [key, val] of Object.entries(values)) {
      if (val === undefined) continue;
      const id = key as HumanoidMorphTargetId;
      if (MORPH_PARAMETER_BY_ID.has(id)) {
        this.setValue(id, val);
      }
    }
  }

  public applyPreset(presetId: CharacterMorphPresetId): void {
    const preset = CHARACTER_MORPH_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    this.resetAll();
    this.applyValues(preset.values);
  }

  public randomize(seedOffset = 0): void {
    let state = ((Date.now() ^ (seedOffset * 2654435761)) >>> 0) || 1;
    const nextRand = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    for (const spec of HUMANOID_MORPH_PARAMETERS) {
      // Keep random silhouettes anatomically coherent ([0.14..0.86])
      const v = 0.14 + nextRand() * 0.72;
      this.setValue(spec.id, Math.round(v * 100) / 100);
    }
  }

  public resetAll(): void {
    for (const entry of this.entries.values()) {
      entry.currentValue = entry.defaultValue;
      for (let i = 0; i < entry.targets.length; i++) {
        entry.targets[i].influence = 0;
      }
    }
  }

  public exportState(): Record<HumanoidMorphTargetId, number> {
    const out = {} as Record<HumanoidMorphTargetId, number>;
    for (const [id, entry] of this.entries.entries()) {
      out[id] = entry.currentValue;
    }
    return out;
  }

  private sliderToSignedInfluence(value: number, neutral: number, bodyScale: number): number {
    const raw = (value - neutral) * 2.0 * bodyScale;
    return Math.abs(raw) < 1e-5 ? 0 : Math.max(-1.15, Math.min(1.15, raw));
  }

  public dispose(): void {
    this.resetAll();
    this.entries.clear();
  }
}
