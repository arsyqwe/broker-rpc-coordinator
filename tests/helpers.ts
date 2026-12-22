import { readFileSync } from 'node:fs';
import type { Broker } from '../src/broker/Broker';
import { BrokerClient } from '../src/client/BrokerClient';
import type { ObserverMessage, ServiceManifest, TraceEvent } from '../src/shared/protocol';
import { portTransport } from '../src/shared/transport';
import { ServiceHost, type WireHandler } from '../src/services/ServiceHost';

export function connectClient(broker: Broker, clientId = 'test-client'): BrokerClient {
  const { port1, port2 } = new MessageChannel();
  broker.attachClient(clientId, portTransport(port1));
  return new BrokerClient(clientId, portTransport(port2));
}

export function startService(broker: Broker, manifest: ServiceManifest, handler: WireHandler): ServiceHost {
  const { port1, port2 } = new MessageChannel();
  broker.attachService(portTransport(port1));
  return new ServiceHost(port2, manifest, handler);
}

export function collectTrace(broker: Broker): TraceEvent[] {
  const events: TraceEvent[] = [];
  broker.attachObserver({
    send: (message) => {
      const update = message as ObserverMessage;
      if (update.kind === 'trace') events.push(update.event);
    },
    onMessage: () => {},
  });
  return events;
}

export const settle = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export const pricingWasm = () => readFileSync('src/services/pricing/pricing.wasm');
export const documentsSource = () => readFileSync('src/services/documents/documents.py', 'utf8');
