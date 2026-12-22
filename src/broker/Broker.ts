import { RpcError } from '../shared/errors';
import type {
  CallMeta,
  CallRequest,
  ObserverMessage,
  Reply,
  ServiceMessage,
  WorkflowRequest,
} from '../shared/protocol';
import type { Transport } from '../shared/transport';
import { CircuitBreaker, type CircuitOptions } from './CircuitBreaker';
import { Dispatcher, type Tracer } from './Dispatcher';
import { ServiceInstance } from './ServiceInstance';
import { ServiceRegistry } from './ServiceRegistry';
import { parseClientMessage } from './validation';
import { resolveReferences } from './workflow';

export interface BrokerOptions {
  heartbeatTimeoutMs: number;
  defaultTimeoutMs: number;
  maxTimeoutMs: number;
  maxAttempts: number;
  circuit: CircuitOptions;
  now: () => number;
}

export const DEFAULT_OPTIONS: BrokerOptions = {
  heartbeatTimeoutMs: 3000,
  defaultTimeoutMs: 1500,
  maxTimeoutMs: 10_000,
  maxAttempts: 3,
  circuit: { failureThreshold: 3, cooldownMs: 8000 },
  now: () => Date.now(),
};

/**
 * The intermediary. Clients and services each hold a link to the broker and never to each other:
 * a client names a service, and the broker finds, calls and answers for it.
 */
export class Broker {
  private readonly options: BrokerOptions;
  private readonly registry: ServiceRegistry;
  private readonly dispatcher: Dispatcher;
  private readonly observers: Transport[] = [];

  constructor(options: Partial<BrokerOptions> = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.registry = new ServiceRegistry(this.options.heartbeatTimeoutMs);
    this.dispatcher = new Dispatcher(this.registry, this.options.maxAttempts, () => this.publishRegistry());
  }

  attachClient(clientId: string, transport: Transport): void {
    transport.onMessage(async (message) => transport.send(await this.handleClientMessage(clientId, message)));
  }

  attachService(transport: Transport): void {
    let instance: ServiceInstance | null = null;
    transport.onMessage((raw) => {
      const message = raw as ServiceMessage;
      if (message.kind === 'register') {
        const circuit = new CircuitBreaker(this.options.circuit, this.options.now);
        instance = new ServiceInstance(message.manifest, transport, circuit, this.options.now());
        this.registry.register(instance);
        this.publishRegistry();
      } else if (instance) {
        instance.markAlive(this.options.now());
        if (message.kind === 'rpc-response') instance.settle(message.correlationId, message.payload);
      }
    });
  }

  attachObserver(transport: Transport): void {
    this.observers.push(transport);
    this.publishRegistry();
  }

  /** Called periodically. Finds instances whose heartbeats stopped and refreshes observers. */
  checkHealth(): void {
    this.registry.sweep(this.options.now());
    this.publishRegistry();
  }

  private async handleClientMessage(clientId: string, raw: unknown): Promise<Reply> {
    const startedAt = this.options.now();
    const id = typeof (raw as { id?: unknown })?.id === 'string' ? (raw as { id: string }).id : '';
    const meta: CallMeta = { instanceId: null, attempts: 0, durationMs: 0 };
    let trace: Tracer = () => {};
    try {
      const message = parseClientMessage(raw);
      const target = message.kind === 'call' ? `${message.service}.${message.method}` : 'workflow';
      trace = this.tracer(message.id, clientId, target, startedAt);
      trace('received', `${clientId} asked for ${target}`);
      const result =
        message.kind === 'call'
          ? await this.runCall(message, meta, trace)
          : await this.runWorkflow(message, clientId, meta, startedAt);
      meta.durationMs = this.options.now() - startedAt;
      trace('replied', `Result returned to ${clientId}`);
      return { kind: 'reply', id, ok: true, result, meta };
    } catch (error) {
      const failure = RpcError.from(error);
      meta.durationMs = this.options.now() - startedAt;
      trace('replied', `${failure.code} returned to ${clientId}`);
      return { kind: 'reply', id, ok: false, error: failure.toBody(), meta };
    }
  }

  private runCall(call: Omit<CallRequest, 'kind' | 'id'>, meta: CallMeta, trace: Tracer): Promise<unknown> {
    const timeoutMs = Math.min(call.timeoutMs ?? this.options.defaultTimeoutMs, this.options.maxTimeoutMs);
    return this.dispatcher.dispatch({ ...call, timeoutMs }, meta, trace);
  }

  /** Runs dependent calls in order and feeds earlier results into later ones. Stops at the first failure. */
  private async runWorkflow(
    workflow: WorkflowRequest,
    clientId: string,
    meta: CallMeta,
    startedAt: number,
  ): Promise<unknown> {
    const results: Record<string, unknown> = {};
    for (const step of workflow.steps) {
      const target = `${step.service}.${step.method}`;
      const trace = this.tracer(`${workflow.id}/${step.id}`, clientId, target, startedAt);
      const stepMeta: CallMeta = { instanceId: null, attempts: 0, durationMs: 0 };
      trace('received', `Workflow step "${step.id}"`);
      try {
        const params = resolveReferences(step.params, results);
        results[step.id] = await this.runCall({ ...step, params, timeoutMs: workflow.timeoutMs }, stepMeta, trace);
        trace('replied', 'Result kept for the next steps');
      } catch (error) {
        const failure = RpcError.from(error);
        trace('replied', `${failure.code} stopped the workflow`);
        throw new RpcError(failure.code, `Step "${step.id}" (${target}) failed: ${failure.message}`, failure.details);
      } finally {
        meta.attempts += stepMeta.attempts;
        meta.instanceId = stepMeta.instanceId;
      }
    }
    return results;
  }

  private tracer(callId: string, clientId: string, target: string, startedAt: number): Tracer {
    return (stage, text, extra) =>
      this.publish({
        kind: 'trace',
        event: { callId, clientId, target, stage, text, atMs: this.options.now() - startedAt, ...extra },
      });
  }

  private publishRegistry(): void {
    this.publish({ kind: 'registry', instances: this.registry.snapshot() });
  }

  private publish(message: ObserverMessage): void {
    for (const observer of this.observers) observer.send(message);
  }
}
