import { RpcError } from '../shared/errors';
import type { CallMeta, Params, TraceEvent, WirePayload } from '../shared/protocol';
import { adapters } from './adapters';
import type { ServiceInstance } from './ServiceInstance';
import type { ServiceRegistry } from './ServiceRegistry';
import { validateParams } from './validation';

export type Tracer = (stage: TraceEvent['stage'], text: string, extra?: Pick<TraceEvent, 'instanceId' | 'wire'>) => void;

export interface DispatchCall {
  service: string;
  method: string;
  params: Params;
  timeoutMs: number;
}

const DELIVERY_FAILURES = new Set(['TIMEOUT', 'INSTANCE_LOST', 'PROTOCOL_ERROR']);

/** Renders a payload the way it looks on the wire, for the trace panel. */
export function previewWire(payload: WirePayload): string {
  if (typeof payload === 'string') return payload;
  const bytes = [...new Uint8Array(payload)].map((byte) => byte.toString(16).padStart(2, '0'));
  const rows: string[] = [];
  for (let i = 0; i < bytes.length; i += 8) rows.push(bytes.slice(i, i + 8).join(' '));
  return rows.join('\n');
}

/** Carries one remote call to a healthy instance: validate, route, translate, send, retry. */
export class Dispatcher {
  private nextCorrelationId = 1;

  constructor(
    private readonly registry: ServiceRegistry,
    private readonly maxAttempts: number,
    private readonly onChange: () => void,
  ) {}

  async dispatch(call: DispatchCall, meta: CallMeta, trace: Tracer): Promise<unknown> {
    const method = this.registry.findMethod(call.service, call.method);
    validateParams(method, call.params);
    trace('validated', `Parameters match the contract of ${call.service}.${call.method}`);

    const tried = new Set<string>();
    let lastError: RpcError | null = null;

    while (meta.attempts < this.maxAttempts) {
      const instance = this.registry.pick(call.service, tried);
      if (!instance) break;
      if (lastError) trace('retry', `Trying another instance after ${lastError.code}`, { instanceId: instance.id });
      tried.add(instance.id);
      meta.attempts += 1;
      meta.instanceId = instance.id;
      try {
        return await this.attempt(instance, method, call, trace);
      } catch (error) {
        lastError = RpcError.from(error);
        trace('failed', lastError.message, { instanceId: instance.id });
        // A fault raised by the service itself would be the same everywhere, so it is not retried.
        if (!DELIVERY_FAILURES.has(lastError.code)) throw lastError;
        if (!method.idempotent) throw lastError;
      }
    }
    throw lastError ?? new RpcError('SERVICE_UNAVAILABLE', `No healthy instance of "${call.service}" is available`);
  }

  private async attempt(
    instance: ServiceInstance,
    method: ReturnType<ServiceRegistry['findMethod']>,
    call: DispatchCall,
    trace: Tracer,
  ): Promise<unknown> {
    const { protocol, language } = instance.manifest;
    const adapter = adapters[protocol];
    const correlationId = this.nextCorrelationId++;
    const request = adapter.encode(correlationId, method, call.params);
    trace('routed', `Round-robin chose ${instance.id} (${language})`, { instanceId: instance.id });
    trace('wire-request', `Encoded as ${protocol}`, { instanceId: instance.id, wire: previewWire(request) });

    instance.circuit.onDispatch();
    const answer = instance.exchange(correlationId, request, call.timeoutMs);
    this.onChange();
    try {
      const response = await answer;
      trace('wire-response', `Answer received as ${protocol}`, { instanceId: instance.id, wire: previewWire(response) });
      const result = adapter.decode(correlationId, method, response);
      instance.served += 1;
      instance.circuit.onSuccess();
      return result;
    } catch (error) {
      const failure = RpcError.from(error);
      if (DELIVERY_FAILURES.has(failure.code)) {
        instance.failed += 1;
        instance.circuit.onFailure();
      } else {
        instance.served += 1;
        instance.circuit.onSuccess();
      }
      throw failure;
    } finally {
      this.onChange();
    }
  }
}
