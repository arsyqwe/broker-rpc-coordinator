import { loadPyodide } from 'pyodide';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Broker } from '../../src/broker/Broker';
import type { BrokerClient } from '../../src/client/BrokerClient';
import { createDocumentsHandler, documentsManifest, type PythonRuntime } from '../../src/services/documents/documents';
import type { ServiceHost } from '../../src/services/ServiceHost';
import { connectClient, documentsSource, settle, startService } from '../helpers';

describe('documents.slugify', () => {
  let client: BrokerClient;
  let host: ServiceHost;

  beforeAll(async () => {
    const python = (await loadPyodide()) as unknown as PythonRuntime;
    const broker = new Broker();
    host = startService(broker, documentsManifest('documents-1'), createDocumentsHandler(python, documentsSource()));
    client = connectClient(broker);
    await settle();
  }, 60_000);

  afterAll(() => host.stop());

  it.each([
    ['Hello World', 'hello-world'],
    ['  Broker, RPC & Python!  ', 'broker-rpc-python'],
    ['Çağrı ve İstanbul', 'cagri-ve-istanbul'],
  ])('turns %j into %j', async (text, slug) => {
    const { result } = await client.call('documents', 'slugify', { text });
    expect(result).toEqual({ slug });
  });

  it('reports a text without words as a service error', async () => {
    const { error } = await client.call('documents', 'slugify', { text: '!!!' });
    expect(error).toMatchObject({ code: 'SERVICE_ERROR', message: 'Text contains no words' });
  });
});
