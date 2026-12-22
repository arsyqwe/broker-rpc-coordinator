import type { AttachMessage } from '../broker/broker.worker';
import { BrokerClient } from '../client/BrokerClient';
import { portTransport, type Transport } from '../shared/transport';
import type { WorkerCommand } from '../services/runWorker';

export interface InstanceConfig {
  instanceId: string;
  language: string;
  createWorker(): Worker;
}

const currencyWorker = () =>
  new Worker(new URL('../services/currency/currency.worker.ts', import.meta.url), { type: 'module' });
const pricingWorker = () =>
  new Worker(new URL('../services/pricing/pricing.worker.ts', import.meta.url), { type: 'module' });
const documentsWorker = () =>
  new Worker(new URL('../services/documents/documents.worker.ts', import.meta.url), { type: 'module' });

export const INSTANCES: InstanceConfig[] = [
  { instanceId: 'currency-1', language: 'TypeScript', createWorker: currencyWorker },
  { instanceId: 'currency-2', language: 'TypeScript', createWorker: currencyWorker },
  { instanceId: 'documents-1', language: 'Python', createWorker: documentsWorker },
  { instanceId: 'pricing-1', language: 'WebAssembly', createWorker: pricingWorker },
  { instanceId: 'pricing-2', language: 'WebAssembly', createWorker: pricingWorker },
];

/**
 * Starts every component in its own thread and hands out the links between them.
 * It is deployment code only: no call ever passes through here.
 */
export class System {
  private readonly broker = new Worker(new URL('../broker/broker.worker.ts', import.meta.url), { type: 'module' });
  private readonly workers = new Map<string, Worker>();

  startInstance(config: InstanceConfig): void {
    this.stopInstance(config.instanceId);
    const worker = config.createWorker();
    this.workers.set(config.instanceId, worker);
    const command: WorkerCommand = {
      kind: 'start',
      instanceId: config.instanceId,
      port: this.link((port) => ({ role: 'service', port })),
      assetBase: document.baseURI,
    };
    worker.postMessage(command, [command.port]);
  }

  /** Kills the thread without telling the broker, like a crash. Only missing heartbeats reveal it. */
  stopInstance(instanceId: string): void {
    this.workers.get(instanceId)?.terminate();
    this.workers.delete(instanceId);
  }

  setDelay(instanceId: string, delayMs: number): void {
    const command: WorkerCommand = { kind: 'delay', delayMs };
    this.workers.get(instanceId)?.postMessage(command);
  }

  connectClient(clientId: string): BrokerClient {
    return new BrokerClient(clientId, portTransport(this.link((port) => ({ role: 'client', clientId, port }))));
  }

  observe(): Transport {
    return portTransport(this.link((port) => ({ role: 'observer', port })));
  }

  /** Creates a two-way link, gives one end to the broker and returns the other. */
  private link(describe: (port: MessagePort) => AttachMessage): MessagePort {
    const { port1, port2 } = new MessageChannel();
    this.broker.postMessage(describe(port1), [port1]);
    return port2;
  }
}
