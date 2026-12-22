import type { ServiceManifest } from '../shared/protocol';
import { ServiceHost, type WireHandler } from './ServiceHost';

export type WorkerCommand =
  | { kind: 'start'; instanceId: string; port: MessagePort; assetBase: string }
  | { kind: 'delay'; delayMs: number };

/** Common entry point of the service threads. */
export function runWorker(
  manifest: (instanceId: string) => ServiceManifest,
  createHandler: (assetBase: string) => WireHandler | Promise<WireHandler>,
): void {
  let host: ServiceHost | null = null;
  self.onmessage = async ({ data }: MessageEvent<WorkerCommand>) => {
    if (data.kind === 'delay') {
      if (host) host.delayMs = data.delayMs;
      return;
    }
    const handler = await createHandler(data.assetBase);
    host = new ServiceHost(data.port, manifest(data.instanceId), handler);
  };
}
