import { portTransport } from '../shared/transport';
import { Broker } from './Broker';

/** Links handed to the broker thread by the page that starts the system. */
export type AttachMessage =
  | { role: 'client'; clientId: string; port: MessagePort }
  | { role: 'service'; port: MessagePort }
  | { role: 'observer'; port: MessagePort };

const broker = new Broker({ now: () => performance.now() });

self.onmessage = ({ data }: MessageEvent<AttachMessage>) => {
  const transport = portTransport(data.port);
  if (data.role === 'client') broker.attachClient(data.clientId, transport);
  else if (data.role === 'service') broker.attachService(transport);
  else broker.attachObserver(transport);
};

setInterval(() => broker.checkHealth(), 500);
