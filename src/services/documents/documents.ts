import type { ServiceManifest } from '../../shared/protocol';
import type { WireHandler } from '../ServiceHost';

export const documentsManifest = (instanceId: string): ServiceManifest => ({
  service: 'documents',
  instanceId,
  language: 'Python',
  protocol: 'xml-rpc',
  methods: [
    {
      name: 'receipt',
      description: 'Issues a numbered receipt (never retried, because each call uses a number)',
      idempotent: false,
      params: [
        { name: 'customer', type: 'string', minLength: 1, maxLength: 60, example: 'Ada Lovelace' },
        { name: 'item', type: 'string', minLength: 1, maxLength: 60, example: 'Mechanical keyboard' },
        { name: 'quantity', type: 'integer', min: 1, max: 1000, example: 6 },
        { name: 'total', type: 'number', min: 0, max: 1_000_000_000, example: 307.58 },
        { name: 'currency', type: 'string', minLength: 3, maxLength: 3, example: 'EUR' },
      ],
    },
    {
      name: 'analyze',
      description: 'Counts words and sentences in a text',
      idempotent: true,
      params: [
        {
          name: 'text',
          type: 'string',
          minLength: 1,
          maxLength: 2000,
          example: 'The broker routes the call. The service answers the broker.',
        },
      ],
    },
    {
      name: 'slugify',
      description: 'Turns a text into the form used in web addresses',
      idempotent: true,
      params: [{ name: 'text', type: 'string', minLength: 1, maxLength: 200, example: 'Hello World' }],
    },
  ],
});

export interface PythonRuntime {
  runPython(code: string): unknown;
  globals: { get(name: string): (request: string) => string };
}

/** Loads the Python module once, then passes raw XML to its handle() function. */
export function createDocumentsHandler(python: PythonRuntime, source: string): WireHandler {
  python.runPython(source);
  const handle = python.globals.get('handle');
  return (payload) => handle(payload as string);
}
