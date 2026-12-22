import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Broker } from '../../src/broker/Broker';
import type { BrokerClient } from '../../src/client/BrokerClient';
import { currencyManifest, handleJsonRpc } from '../../src/services/currency/currency';
import type { ServiceHost } from '../../src/services/ServiceHost';
import { connectClient, settle, startService } from '../helpers';

describe('Bad requests', () => {
  let client: BrokerClient;
  let host: ServiceHost;

  beforeEach(async () => {
    const broker = new Broker();
    host = startService(broker, currencyManifest('currency-1'), handleJsonRpc);
    client = connectClient(broker);
    await settle();
  });

  afterEach(() => host.stop());

  it('rejects a negative timeout before calling a service', async () => {
    const { error, meta } = await client.call('currency', 'listRates', {}, -1);
    expect(error?.code).toBe('BAD_REQUEST');
    expect(meta.attempts).toBe(0);
  });

  it('accepts a workflow with 10 steps and rejects one with 11', async () => {
    const steps = Array.from({ length: 11 }, (_, i) => ({
      id: `step${i}`,
      service: 'currency',
      method: 'listRates',
      params: {},
    }));
    expect((await client.workflow(steps.slice(0, 10))).error).toBeUndefined();
    const { error, meta } = await client.workflow(steps);
    expect(error?.code).toBe('BAD_REQUEST');
    expect(meta.attempts).toBe(0);
  });
});
