/** The only thing components know about each other: a two-way message pipe. */
export interface Transport {
  send(message: unknown, transfer?: Transferable[]): void;
  onMessage(handler: (message: unknown) => void): void;
}

/** Wraps a MessagePort (browser or Node) as a Transport. */
export function portTransport(port: MessagePort): Transport {
  return {
    send: (message, transfer = []) => port.postMessage(message, transfer),
    onMessage: (handler) => {
      port.onmessage = (event: MessageEvent) => handler(event.data);
    },
  };
}
