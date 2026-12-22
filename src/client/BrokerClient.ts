import { RpcError } from '../shared/errors';
import type { CallMeta, ClientMessage, Params, Reply, WorkflowStep } from '../shared/protocol';
import type { Transport } from '../shared/transport';

export interface Outcome<T = unknown> {
  id: string;
  meta: CallMeta;
  result?: T;
  error?: RpcError;
}

/** Client-side proxy. It knows service names, never instances, languages or protocols. */
export class BrokerClient {
  private readonly waiting = new Map<string, (reply: Reply) => void>();
  private sequence = 0;

  constructor(
    readonly clientId: string,
    private readonly transport: Transport,
  ) {
    transport.onMessage((raw) => {
      const reply = raw as Reply;
      this.waiting.get(reply.id)?.(reply);
      this.waiting.delete(reply.id);
    });
  }

  call(service: string, method: string, params: Params, timeoutMs?: number): Promise<Outcome> {
    return this.send({ kind: 'call', id: this.nextId(), service, method, params, timeoutMs });
  }

  workflow(steps: WorkflowStep[], timeoutMs?: number): Promise<Outcome<Record<string, any>>> {
    return this.send({ kind: 'workflow', id: this.nextId(), steps, timeoutMs }) as Promise<Outcome<Record<string, any>>>;
  }

  private nextId(): string {
    this.sequence += 1;
    return `${this.clientId}-${this.sequence}`;
  }

  private send(message: ClientMessage): Promise<Outcome> {
    return new Promise((resolve) => {
      this.waiting.set(message.id, (reply) =>
        resolve(
          reply.ok
            ? { id: reply.id, meta: reply.meta, result: reply.result }
            : { id: reply.id, meta: reply.meta, error: new RpcError(reply.error.code, reply.error.message, reply.error.details) },
        ),
      );
      this.transport.send(message);
    });
  }
}
