import { RpcError } from '../shared/errors';
import type { Params } from '../shared/protocol';

const REFERENCE = /^\$([\w-]+)\.([\w-]+)$/;

/** Replaces "$stepId.field" values with results of steps that already ran. */
export function resolveReferences(params: Params, results: Readonly<Record<string, unknown>>): Params {
  return Object.fromEntries(
    Object.entries(params).map(([name, value]) => {
      const match = typeof value === 'string' ? REFERENCE.exec(value) : null;
      if (!match) return [name, value];
      const [, stepId, field] = match;
      const source = results[stepId] as Record<string, unknown> | undefined;
      if (source === undefined || source === null || !(field in source))
        throw new RpcError('BAD_REQUEST', `"${value}" does not refer to a field of an earlier step`);
      return [name, source[field]];
    }),
  );
}
