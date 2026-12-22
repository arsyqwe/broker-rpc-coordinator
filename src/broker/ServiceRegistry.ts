import { RpcError } from '../shared/errors';
import type { InstanceSnapshot, MethodSpec } from '../shared/protocol';
import type { ServiceInstance } from './ServiceInstance';

/** Knows which services exist, which instances run them, and which are alive. */
export class ServiceRegistry {
  private readonly instances = new Map<string, ServiceInstance>();
  private readonly cursors = new Map<string, number>();

  constructor(private readonly heartbeatTimeoutMs: number) {}

  /** A restarted instance registers under its old id and replaces the dead entry. */
  register(instance: ServiceInstance): void {
    this.instances.get(instance.id)?.markDown();
    this.instances.set(instance.id, instance);
  }

  findMethod(service: string, method: string): MethodSpec {
    const candidates = this.of(service);
    if (candidates.length === 0) throw new RpcError('SERVICE_NOT_FOUND', `No service named "${service}" is registered`);
    const spec = candidates[0].manifest.methods.find((entry) => entry.name === method);
    if (!spec) throw new RpcError('METHOD_NOT_FOUND', `Service "${service}" has no method "${method}"`);
    return spec;
  }

  /** Round-robin over available instances, skipping the ones this call already tried. */
  pick(service: string, tried: ReadonlySet<string>): ServiceInstance | null {
    const candidates = this.of(service);
    const start = this.cursors.get(service) ?? 0;
    for (let offset = 0; offset < candidates.length; offset += 1) {
      const index = (start + offset) % candidates.length;
      const candidate = candidates[index];
      if (candidate.isAvailable() && !tried.has(candidate.id)) {
        this.cursors.set(service, index + 1);
        return candidate;
      }
    }
    return null;
  }

  /** Marks silent instances as down. Returns the ones that changed. */
  sweep(now: number): ServiceInstance[] {
    const lost = [...this.instances.values()].filter(
      (instance) => instance.status === 'up' && now - instance.lastSeen > this.heartbeatTimeoutMs,
    );
    for (const instance of lost) instance.markDown();
    return lost;
  }

  snapshot(): InstanceSnapshot[] {
    return this.sorted().map((instance) => instance.snapshot());
  }

  private of(service: string): ServiceInstance[] {
    return this.sorted().filter((instance) => instance.manifest.service === service);
  }

  private sorted(): ServiceInstance[] {
    return [...this.instances.values()].sort((a, b) => a.id.localeCompare(b.id));
  }
}
