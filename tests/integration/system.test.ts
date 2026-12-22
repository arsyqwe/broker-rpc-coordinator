import { loadPyodide } from 'pyodide';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Broker } from '../../src/broker/Broker';
import type { BrokerClient } from '../../src/client/BrokerClient';
import type { TraceEvent } from '../../src/shared/protocol';
import { currencyManifest, handleJsonRpc } from '../../src/services/currency/currency';
import { createDocumentsHandler, documentsManifest, type PythonRuntime } from '../../src/services/documents/documents';
import { createPricingHandler, pricingManifest } from '../../src/services/pricing/pricing';
import type { ServiceHost, WireHandler } from '../../src/services/ServiceHost';
import { collectTrace, connectClient, documentsSource, pricingWasm, settle, startService } from '../helpers';

/** Real broker, real message channels, real Python and WebAssembly services. */
describe('Broker with its three services', () => {
  let documents: WireHandler;
  let pricing: WireHandler;
  let broker: Broker;
  let client: BrokerClient;
  let trace: TraceEvent[];
  let hosts: Record<string, ServiceHost>;

  beforeAll(async () => {
    documents = createDocumentsHandler((await loadPyodide()) as unknown as PythonRuntime, documentsSource());
    pricing = await createPricingHandler(pricingWasm());
  }, 60_000);

  beforeEach(async () => {
    broker = new Broker({ heartbeatTimeoutMs: 200, defaultTimeoutMs: 100, circuit: { failureThreshold: 2, cooldownMs: 300 } });
    trace = collectTrace(broker);
    hosts = {
      'currency-1': startService(broker, currencyManifest('currency-1'), handleJsonRpc),
      'currency-2': startService(broker, currencyManifest('currency-2'), handleJsonRpc),
      'pricing-1': startService(broker, pricingManifest('pricing-1'), pricing),
      'pricing-2': startService(broker, pricingManifest('pricing-2'), pricing),
      'documents-1': startService(broker, documentsManifest('documents-1'), documents),
    };
    client = connectClient(broker);
    await settle();
  });

  afterEach(() => Object.values(hosts).forEach((host) => host.stop()));

  const convert = { amount: 100, from: 'USD', to: 'EUR' };

  it('calls the TypeScript service over JSON-RPC', async () => {
    const { result } = await client.call('currency', 'convert', convert);
    expect(result).toEqual({ amount: 90, currency: 'EUR', rate: 0.9 });
  });

  it('converts to and from Swiss francs', async () => {
    const toFrancs = await client.call('currency', 'convert', { ...convert, to: 'CHF' });
    expect(toFrancs.result).toEqual({ amount: 80, currency: 'CHF', rate: 0.8 });
    const toDollars = await client.call('currency', 'convert', { amount: 80, from: 'CHF', to: 'USD' });
    expect(toDollars.result).toEqual({ amount: 100, currency: 'USD', rate: 1.25 });
  });

  it('calls the WebAssembly service over binary frames', async () => {
    const { result } = await client.call('pricing', 'quote', { unitPrice: 49.9, quantity: 6, taxPercent: 20 });
    expect(result).toEqual({ subtotal: 299.4, discount: 14.97, tax: 56.89, total: 341.32 });
  });

  it('calls the Python service over XML-RPC and keeps special characters', async () => {
    const { result } = await client.call('documents', 'receipt', {
      customer: 'Çağrı & <Co>', item: 'Kitap', quantity: 1, total: 12.5, currency: 'TRY',
    });
    expect((result as { text: string }).text).toContain('Customer : Çağrı & <Co>');
  });

  it('runs a workflow across all three services', async () => {
    const { result, meta } = await client.workflow([
      { id: 'quote', service: 'pricing', method: 'quote', params: { unitPrice: 49.9, quantity: 6, taxPercent: 20 } },
      { id: 'converted', service: 'currency', method: 'convert', params: { amount: '$quote.total', from: 'USD', to: 'EUR' } },
      { id: 'receipt', service: 'documents', method: 'receipt', params: { customer: 'Ada', item: 'Keyboard', quantity: 6, total: '$converted.amount', currency: '$converted.currency' } },
    ]);
    expect(meta.attempts).toBe(3);
    expect(result!.converted.amount).toBe(307.19);
    expect(result!.receipt.text).toContain('307.19 EUR');
  });

  it('stops a workflow at the failing step', async () => {
    const { error } = await client.workflow([
      { id: 'converted', service: 'currency', method: 'convert', params: { amount: 1, from: 'USD', to: 'XXX' } },
      { id: 'receipt', service: 'documents', method: 'receipt', params: {} },
    ]);
    expect(error).toMatchObject({ code: 'SERVICE_ERROR' });
    expect(error!.message).toContain('Step "converted"');
    expect(trace.some((event) => event.target === 'documents.receipt')).toBe(false);
  });

  it('rejects invalid parameters without calling any service', async () => {
    const { error, meta } = await client.call('pricing', 'quote', { unitPrice: 5, quantity: -1, taxPercent: 20 });
    expect(error).toMatchObject({ code: 'INVALID_PARAMS', details: ['"quantity" must be at least 1'] });
    expect(meta.attempts).toBe(0);
  });

  it('reports unknown services and methods', async () => {
    expect((await client.call('weather', 'today', {})).error?.code).toBe('SERVICE_NOT_FOUND');
    expect((await client.call('currency', 'guess', {})).error?.code).toBe('METHOD_NOT_FOUND');
  });

  it('passes on a fault raised by the service and does not retry it', async () => {
    const { error, meta } = await client.call('currency', 'convert', { ...convert, to: 'XXX' });
    expect(error).toMatchObject({ code: 'SERVICE_ERROR', message: 'Unsupported currency "XXX"' });
    expect(meta.attempts).toBe(1);
  });

  it('balances calls between instances', async () => {
    const outcomes = await Promise.all(Array.from({ length: 10 }, () => client.call('currency', 'convert', convert)));
    const onFirst = outcomes.filter((outcome) => outcome.meta.instanceId === 'currency-1');
    expect(onFirst).toHaveLength(5);
  });

  it('fails over to another instance after a timeout', async () => {
    hosts['currency-1'].delayMs = 1000;
    const { result, meta } = await client.call('currency', 'convert', convert);
    expect(result).toBeDefined();
    expect(meta).toMatchObject({ attempts: 2, instanceId: 'currency-2' });
    expect(trace.some((event) => event.stage === 'retry')).toBe(true);
  });

  it('never retries a method that is not idempotent', async () => {
    hosts['documents-1'].delayMs = 1000;
    const { error, meta } = await client.call('documents', 'receipt', { customer: 'A', item: 'B', quantity: 1, total: 1, currency: 'EUR' });
    expect(error?.code).toBe('TIMEOUT');
    expect(meta.attempts).toBe(1);
  });

  it('stops using an instance whose circuit is open', async () => {
    hosts['currency-1'].delayMs = 1000;
    for (let i = 0; i < 4; i += 1) await client.call('currency', 'convert', convert);
    const { meta } = await client.call('currency', 'convert', convert);
    expect(meta).toMatchObject({ attempts: 1, instanceId: 'currency-2' });
  });

  it('reports SERVICE_UNAVAILABLE when heartbeats stop, and recovers after a restart', async () => {
    hosts['documents-1'].stop();
    await settle(250);
    broker.checkHealth();
    const text = { text: 'One. Two.' };
    expect((await client.call('documents', 'analyze', text)).error?.code).toBe('SERVICE_UNAVAILABLE');

    hosts['documents-1'] = startService(broker, documentsManifest('documents-1'), documents);
    await settle();
    expect((await client.call('documents', 'analyze', text)).result).toMatchObject({ words: 2, sentences: 2 });
  });
});
