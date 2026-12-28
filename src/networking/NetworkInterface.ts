/**
 * Future multiplayer compatibility boundaries.
 * Module 01 intentionally runs 100% offline using LocalOfflineNetworkService.
 * Gameplay & entity systems target these interfaces so future PvP / co-op
 * replication plugs in without refactoring the core engine.
 */

export type PlayerId = string;
export type NetworkEntityId = string;
export type ConnectionState = "offline" | "connecting" | "connected" | "reconnecting" | "disconnected";

export interface NetworkIdentity {
  readonly playerId: PlayerId;
  readonly displayName: string;
  readonly isLocal: boolean;
  readonly authority: "local" | "server";
}

export interface Vector3State {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface QuaternionState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface EntitySyncState {
  readonly entityId: NetworkEntityId;
  readonly ownerId: PlayerId;
  readonly tick: number;
  readonly position: Vector3State;
  readonly rotation: QuaternionState;
  readonly velocity?: Vector3State;
  readonly stateFlags: number;
}

export interface WorldStateSnapshot {
  readonly serverTick: number;
  readonly timestampMs: number;
  readonly entities: readonly EntitySyncState[];
}

export interface NetworkEvent<TPayload = unknown> {
  readonly type: string;
  readonly senderId: PlayerId;
  readonly timestampMs: number;
  readonly reliable: boolean;
  readonly payload: TPayload;
}

export type NetworkEventListener<TPayload = unknown> = (event: NetworkEvent<TPayload>) => void;

export interface IStateReplicator {
  registerEntity(entityId: NetworkEntityId, initialState: EntitySyncState): void;
  unregisterEntity(entityId: NetworkEntityId): void;
  captureSnapshot(tick: number): WorldStateSnapshot;
  applySnapshot(snapshot: WorldStateSnapshot): void;
}

export interface INetworkService {
  readonly mode: "offline" | "online";
  getConnectionState(): ConnectionState;
  getLocalPlayer(): NetworkIdentity;
  getReplicator(): IStateReplicator;
  sendEvent<TPayload>(type: string, payload: TPayload, reliable?: boolean): void;
  onEvent<TPayload>(type: string, listener: NetworkEventListener<TPayload>): () => void;
  tick(deltaSec: number): void;
  dispose(): void;
}

class OfflineStateReplicator implements IStateReplicator {
  private readonly entities = new Map<NetworkEntityId, EntitySyncState>();

  public registerEntity(entityId: NetworkEntityId, initialState: EntitySyncState): void {
    this.entities.set(entityId, initialState);
  }

  public unregisterEntity(entityId: NetworkEntityId): void {
    this.entities.delete(entityId);
  }

  public captureSnapshot(tick: number): WorldStateSnapshot {
    return {
      serverTick: tick,
      timestampMs: performance.now(),
      entities: Array.from(this.entities.values()),
    };
  }

  public applySnapshot(snapshot: WorldStateSnapshot): void {
    for (const entity of snapshot.entities) {
      this.entities.set(entity.entityId, entity);
    }
  }
}

export class LocalOfflineNetworkService implements INetworkService {
  public readonly mode = "offline" as const;
  private readonly localIdentity: NetworkIdentity;
  private readonly replicator = new OfflineStateReplicator();
  private readonly listeners = new Map<string, Set<NetworkEventListener<unknown>>>();

  constructor(playerId = "local-player-01", displayName = "Local Developer") {
    this.localIdentity = {
      playerId,
      displayName,
      isLocal: true,
      authority: "local",
    };
  }

  public getConnectionState(): ConnectionState {
    return "offline";
  }

  public getLocalPlayer(): NetworkIdentity {
    return this.localIdentity;
  }

  public getReplicator(): IStateReplicator {
    return this.replicator;
  }

  public sendEvent<TPayload>(type: string, payload: TPayload, reliable = true): void {
    const event: NetworkEvent<TPayload> = {
      type,
      senderId: this.localIdentity.playerId,
      timestampMs: performance.now(),
      reliable,
      payload,
    };

    const set = this.listeners.get(type);
    if (!set) return;
    for (const listener of set) {
      listener(event);
    }
  }

  public onEvent<TPayload>(
    type: string,
    listener: NetworkEventListener<TPayload>
  ): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    const wrapped = listener as NetworkEventListener<unknown>;
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  }

  public tick(_deltaSec: number): void {
    // No network transport active in offline single-player mode.
  }

  public dispose(): void {
    this.listeners.clear();
  }
}
