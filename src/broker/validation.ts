import { RpcError } from '../shared/errors';
import type { ClientMessage, MethodSpec, Params, ParamSpec } from '../shared/protocol';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function checkParam(spec: ParamSpec, value: unknown): string | null {
  if (value === undefined || value === null || value === '') return `"${spec.name}" is required`;

  if (spec.type === 'string') {
    if (typeof value !== 'string') return `"${spec.name}" must be a string`;
    if (spec.minLength !== undefined && value.trim().length < spec.minLength)
      return `"${spec.name}" must have at least ${spec.minLength} character(s)`;
    if (spec.maxLength !== undefined && value.length > spec.maxLength)
      return `"${spec.name}" must have at most ${spec.maxLength} characters`;
    return null;
  }

  if (typeof value !== 'number' || !Number.isFinite(value)) return `"${spec.name}" must be a number`;
  if (spec.type === 'integer' && !Number.isInteger(value)) return `"${spec.name}" must be a whole number`;
  if (spec.min !== undefined && value < spec.min) return `"${spec.name}" must be at least ${spec.min}`;
  if (spec.max !== undefined && value > spec.max) return `"${spec.name}" must be at most ${spec.max}`;
  return null;
}

/** Checks params against the contract the service registered. Reports every problem at once. */
export function validateParams(method: MethodSpec, params: Params): void {
  const problems = method.params
    .map((spec) => checkParam(spec, params[spec.name]))
    .filter((problem): problem is string => problem !== null);
  const known = new Set(method.params.map((spec) => spec.name));
  for (const name of Object.keys(params)) if (!known.has(name)) problems.push(`"${name}" is not a known parameter`);
  if (problems.length > 0) throw new RpcError('INVALID_PARAMS', `Invalid parameters for ${method.name}`, problems);
}

const isCallShape = (value: unknown): boolean =>
  isRecord(value) && typeof value.service === 'string' && typeof value.method === 'string' && isRecord(value.params);

/** Client messages come from outside the broker, so their shape is never trusted. */
export function parseClientMessage(message: unknown): ClientMessage {
  if (!isRecord(message) || typeof message.id !== 'string')
    throw new RpcError('BAD_REQUEST', 'A request needs a string "id"');
  if (message.timeoutMs !== undefined && (typeof message.timeoutMs !== 'number' || !(message.timeoutMs > 0)))
    throw new RpcError('BAD_REQUEST', '"timeoutMs" must be a positive number');

  if (message.kind === 'call' && isCallShape(message)) return message as unknown as ClientMessage;
  if (message.kind === 'workflow' && Array.isArray(message.steps)) {
    const { steps } = message;
    if (steps.length < 1 || steps.length > 10) throw new RpcError('BAD_REQUEST', 'A workflow needs 1 to 10 steps');
    if (!steps.every((step) => isCallShape(step) && typeof step.id === 'string'))
      throw new RpcError('BAD_REQUEST', 'Every workflow step needs id, service, method and params');
    if (new Set(steps.map((step) => step.id)).size !== steps.length)
      throw new RpcError('BAD_REQUEST', 'Workflow step ids must be unique');
    return message as unknown as ClientMessage;
  }
  throw new RpcError('BAD_REQUEST', 'Expected a "call" with service, method and params, or a "workflow" with steps');
}
