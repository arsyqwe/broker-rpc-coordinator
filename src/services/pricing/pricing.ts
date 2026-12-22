import type { ServiceManifest, WirePayload } from '../../shared/protocol';
import type { WireHandler } from '../ServiceHost';

export const pricingManifest = (instanceId: string): ServiceManifest => ({
  service: 'pricing',
  instanceId,
  language: 'WebAssembly',
  protocol: 'binary',
  methods: [
    {
      name: 'quote',
      description: 'Prices an order: 5% off from 5 units, 10% off from 10',
      idempotent: true,
      binary: { opcode: 1, returns: ['subtotal', 'discount', 'tax', 'total'] },
      params: [
        { name: 'unitPrice', type: 'number', min: 0.01, max: 1_000_000, example: 49.9 },
        { name: 'quantity', type: 'integer', min: 1, max: 1000, example: 6 },
        { name: 'taxPercent', type: 'number', min: 0, max: 100, example: 20 },
      ],
    },
    {
      name: 'installments',
      description: 'Splits a total into equal monthly payments',
      idempotent: true,
      binary: { opcode: 2, returns: ['monthlyPayment', 'totalPaid', 'interest'] },
      params: [
        { name: 'total', type: 'number', min: 0.01, max: 1_000_000_000, example: 1200 },
        { name: 'months', type: 'integer', min: 1, max: 60, example: 12 },
        { name: 'monthlyRatePercent', type: 'number', min: 0, max: 20, example: 1.5 },
      ],
    },
  ],
});

interface PricingExports {
  memory: WebAssembly.Memory;
  inputPointer(): number;
  outputPointer(): number;
  handle(): number;
}

const INPUT_CAPACITY = 256;

/** Copies frames in and out of the module's memory. All parsing happens inside the WebAssembly code. */
export async function createPricingHandler(wasm: BufferSource): Promise<WireHandler> {
  const { instance } = await WebAssembly.instantiate(wasm, {
    env: { abort: () => { throw new Error('pricing.wasm aborted'); } },
  });
  const pricing = instance.exports as unknown as PricingExports;
  return (payload: WirePayload) => {
    if (typeof payload === 'string' || payload.byteLength > INPUT_CAPACITY) throw new Error('Expected a small binary frame');
    new Uint8Array(pricing.memory.buffer).set(new Uint8Array(payload), pricing.inputPointer());
    const length = pricing.handle();
    const start = pricing.outputPointer();
    return pricing.memory.buffer.slice(start, start + length);
  };
}
