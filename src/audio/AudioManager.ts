import { GameConfig } from "../core/GameConfig";
import { resolveAssetUrl } from "../utils/AssetPath";
import { Logger } from "../utils/Logger";

export type AudioBus = "master" | "music" | "sfx" | "ambient" | "ui";

export class AudioManager {
  private context: AudioContext | null = null;
  private readonly buses = new Map<AudioBus, GainNode>();
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly busVolumes: Record<AudioBus, number> = {
    master: 0.8,
    music: 1.0,
    sfx: 1.0,
    ambient: 1.0,
    ui: 1.0,
  };
  private unlocked = false;
  private muted = false;
  private activeChimes = 0;

  private readonly boundUnlockHandler: () => void;

  constructor() {
    this.boundUnlockHandler = () => {
      void this.unlock();
    };
  }

  public initialize(): void {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioCtx) {
      Logger.warn("AudioManager", "Web Audio API unavailable in this browser.");
      return;
    }

    try {
      this.context = new AudioCtx();
      const master = this.context.createGain();
      master.gain.value = this.muted ? 0 : this.busVolumes.master;
      master.connect(this.context.destination);
      this.buses.set("master", master);

      const subBuses: Exclude<AudioBus, "master">[] = ["music", "sfx", "ambient", "ui"];
      for (const bus of subBuses) {
        const gain = this.context.createGain();
        gain.gain.value = this.busVolumes[bus];
        gain.connect(master);
        this.buses.set(bus, gain);
      }

      window.addEventListener("pointerdown", this.boundUnlockHandler, { passive: true });
      window.addEventListener("keydown", this.boundUnlockHandler, { passive: true });

      Logger.info("AudioManager", `Audio engine initialized (state: ${this.context.state}).`);
    } catch (err) {
      Logger.warn("AudioManager", "Failed to initialize Web Audio context.", err);
    }
  }

  public async unlock(): Promise<void> {
    if (!this.context || this.unlocked) return;
    try {
      if (this.context.state === "suspended") {
        await this.context.resume();
      }
      if (this.context.state === "running") {
        this.unlocked = true;
        window.removeEventListener("pointerdown", this.boundUnlockHandler);
        window.removeEventListener("keydown", this.boundUnlockHandler);
        Logger.debug("AudioManager", "AudioContext unlocked by user gesture.");
      }
    } catch (err) {
      Logger.warn("AudioManager", "AudioContext unlock attempt failed.", err);
    }
  }

  public setBusVolume(bus: AudioBus, volume: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
    this.busVolumes[bus] = clamped;
    const node = this.buses.get(bus);
    if (!node || !this.context) return;
    const effective = bus === "master" && this.muted ? 0 : clamped;
    node.gain.setValueAtTime(effective, this.context.currentTime);
  }

  public getBusVolume(bus: AudioBus): number {
    return this.busVolumes[bus];
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    const master = this.buses.get("master");
    if (master && this.context) {
      master.gain.setValueAtTime(muted ? 0 : this.busVolumes.master, this.context.currentTime);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public async loadClip(key: string, url: string): Promise<AudioBuffer | null> {
    if (!this.context) return null;
    const cached = this.buffers.get(key);
    if (cached) return cached;

    const resolvedUrl = resolveAssetUrl(url);
    const response = await fetch(resolvedUrl);
    if (!response.ok) {
      throw new Error(`Audio fetch failed (${response.status}): ${resolvedUrl}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    const decoded = await this.context.decodeAudioData(arrayBuffer);
    this.buffers.set(key, decoded);
    return decoded;
  }

  public playClip(key: string, bus: Exclude<AudioBus, "master"> = "sfx", gain = 1.0): void {
    if (!this.context || this.muted || this.context.state !== "running") return;
    const buffer = this.buffers.get(key);
    const busNode = this.buses.get(bus);
    if (!buffer || !busNode) return;

    const source = this.context.createBufferSource();
    source.buffer = buffer;

    const gainNode = this.context.createGain();
    gainNode.gain.value = Math.max(0, Math.min(2, gain));

    source.connect(gainNode);
    gainNode.connect(busNode);
    source.onended = () => {
      source.disconnect();
      gainNode.disconnect();
    };
    source.start();
  }

  public playTestChime(frequencyHz = 440): void {
    if (
      !this.context ||
      this.muted ||
      this.activeChimes >= GameConfig.stability.maxConcurrentChimes
    ) {
      return;
    }
    if (this.context.state !== "running") {
      void this.unlock().then(() => {
        if (this.context && this.context.state === "running") {
          this.playTestChime(frequencyHz);
        }
      });
      return;
    }
    const uiBus = this.buses.get("ui");
    if (!uiBus) return;

    this.activeChimes++;
    const now = this.context.currentTime;
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(frequencyHz, now);
    osc.frequency.exponentialRampToValueAtTime(frequencyHz * 1.25, now + 0.08);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(uiBus);
    osc.onended = () => {
      this.activeChimes = Math.max(0, this.activeChimes - 1);
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public suspend(): void {
    if (this.context && this.context.state === "running") {
      void this.context.suspend();
    }
  }

  public resume(): void {
    if (this.context && this.unlocked && this.context.state === "suspended") {
      void this.context.resume();
    }
  }

  public dispose(): void {
    window.removeEventListener("pointerdown", this.boundUnlockHandler);
    window.removeEventListener("keydown", this.boundUnlockHandler);
    this.buffers.clear();
    for (const node of this.buses.values()) {
      node.disconnect();
    }
    this.buses.clear();
    this.activeChimes = 0;
    if (this.context && this.context.state !== "closed") {
      void this.context.close();
    }
    this.context = null;
  }
}
