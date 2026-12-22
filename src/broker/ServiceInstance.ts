import { RpcError } from '../shared/errors';
import type { InstanceSnapshot, InstanceStatus, ServiceManifest, WirePayload } from '../shared/protocol';
import type { Transport } from '../shared/transport';
import type { CircuitBreaker } from './CircuitBreaker';

interface Pending {
  resolve(payload: WirePayload): void;
  reject(error: RpcError): void;
  timer: ReturnType<typeof setTimeout>;
}

/** Broker-side handle of one running service instance: its link, health and pending calls. */
export class ServiceInstance {
  status: InstanceStatus = 'up';
  lastSeen: number;
  served = 0;
  failed = 0;
  private readonly pending = new Map<number, Pending>();

  constructor(
    readonly manifest: ServiceManifest,
    private readonly transport: Transport,
    readonly circuit: CircuitBreaker,
    now: number,
  ) {
    this.lastSeen = now;
  }

  get id(): string {
    return this.manifest.instanceId;
  }

  get inFlight(): number {
    return this.pending.size;
  }

  isAvailable(): boolean {
    return this.status === 'up' && this.circuit.canAccept();
  }

  /** Sends one encoded request; the correlation id matches the answer to it. */
  exchange(correlationId: number, payload: WirePayload, timeoutMs: number): Promise<WirePayload> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(correlationId);
        reject(new RpcError('TIMEOUT', `${this.id} did not answer within ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(correlationId, { resolve, reject, timer });
      this.transport.send({ kind: 'rpc-request', correlationId, payload });
    });
  }

  /** Returns false for a late answer whose caller has already given up. */
  settle(correlationId: number, payload: WirePayload): boolean {
    const entry = this.pending.get(correlationId);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.pending.delete(correlationId);
    entry.resolve(payload);
    return true;
  }

  /** Any sign of life counts. An instance that was only silent for a while (sleeping laptop) comes back. */
  markAlive(now: number): void {
    this.lastSeen = now;
    this.status = 'up';
  }

  markDown(): void {
    this.status = 'down';
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(new RpcError('INSTANCE_LOST', `${this.id} stopped sending heartbeats`));
    }
    this.pending.clear();
  }

  snapshot(): InstanceSnapshot {
    return {
      manifest: this.manifest,
      status: this.status,
      circuit: this.circuit.state,
      inFlight: this.inFlight,
      served: this.served,
      failed: this.failed,
    };
  }
}
