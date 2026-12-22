import type { ServiceManifest, WirePayload } from '../../shared/protocol';

export const currencyManifest = (instanceId: string): ServiceManifest => ({
  service: 'currency',
  instanceId,
  language: 'TypeScript',
  protocol: 'json-rpc',
  methods: [
    {
      name: 'convert',
      description: 'Converts an amount using the fixed sample rates',
      idempotent: true,
      params: [
        { name: 'amount', type: 'number', min: 0, max: 1_000_000_000, example: 250 },
        { name: 'from', type: 'string', minLength: 3, maxLength: 3, example: 'USD' },
        { name: 'to', type: 'string', minLength: 3, maxLength: 3, example: 'EUR' },
      ],
    },
    { name: 'listRates', description: 'Lists the sample rates per 1 USD', idempotent: true, params: [] },
  ],
});

/** Fixed sample rates (units per 1 USD), not live market data. */
const RATES: Record<string, number> = { USD: 1, EUR: 0.9, GBP: 0.8, TRY: 40, JPY: 150, CHF: 0.8 };

class JsonRpcFault extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

function rateOf(currency: string): number {
  const code = currency.toUpperCase();
  if (!Object.hasOwn(RATES, code)) throw new JsonRpcFault(-32001, `Unsupported currency "${currency}"`);
  return RATES[code];
}

const methods: Record<string, (params: any) => unknown> = {
  convert: ({ amount, from, to }) => {
    const rate = rateOf(to) / rateOf(from);
    return { amount: Math.round(amount * rate * 100) / 100, currency: to.toUpperCase(), rate };
  },
  listRates: () => ({ base: 'USD', ...RATES }),
};

/** A complete JSON-RPC 2.0 server: text in, text out. */
export function handleJsonRpc(payload: WirePayload): string {
  let id: number | null = null;
  try {
    const request = JSON.parse(payload as string);
    id = request.id;
    if (!Object.hasOwn(methods, request.method)) throw new JsonRpcFault(-32601, 'Method not found');
    return JSON.stringify({ jsonrpc: '2.0', id, result: methods[request.method](request.params) });
  } catch (error) {
    const code = error instanceof JsonRpcFault ? error.code : -32603;
    return JSON.stringify({ jsonrpc: '2.0', id, error: { code, message: (error as Error).message } });
  }
}
