import type { RpcFrame, ServiceManifest, WirePayload } from '../shared/protocol';
import { portTransport } from '../shared/transport';

export type WireHandler = (payload: WirePayload) => WirePayload | Promise<WirePayload>;

const HEARTBEAT_MS = 1000;

/**
 * Server-side proxy shared by all services: registers the contract, sends heartbeats and hands
 * raw payloads to the service. It never looks inside them, since each service parses its own protocol.
 */
export class ServiceHost {
  /** Artificial latency, set from the UI to demonstrate timeouts. */
  delayMs = 0;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(port: MessagePort, manifest: ServiceManifest, handle: WireHandler) {
    const transport = portTransport(port);
    transport.onMessage(async (raw) => {
      const { correlationId, payload } = raw as RpcFrame;
      if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
      transport.send({ kind: 'rpc-response', correlationId, payload: await handle(payload) });
    });
    transport.send({ kind: 'register', manifest });
    this.timer = setInterval(() => transport.send({ kind: 'heartbeat' }), HEARTBEAT_MS);
  }

  stop(): void {
    clearInterval(this.timer);
  }
}
