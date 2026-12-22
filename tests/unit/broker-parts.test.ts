import { describe, expect, it } from 'vitest';
import { CircuitBreaker } from '../../src/broker/CircuitBreaker';
import { ServiceInstance } from '../../src/broker/ServiceInstance';
import { ServiceRegistry } from '../../src/broker/ServiceRegistry';
import { parseClientMessage, validateParams } from '../../src/broker/validation';
import { resolveReferences } from '../../src/broker/workflow';
import { currencyManifest } from '../../src/services/currency/currency';
import { pricingManifest } from '../../src/services/pricing/pricing';

const quote = pricingManifest('p').methods[0];
const NONE = new Set<string>();

function instance(id: string, now = 0): ServiceInstance {
  const circuit = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 100 }, () => now);
  return new ServiceInstance(currencyManifest(id), { send() {}, onMessage() {} }, circuit, now);
}

describe('Parameter validation', () => {
  it('accepts valid parameters', () => {
    expect(() => validateParams(quote, { unitPrice: 10, quantity: 1, taxPercent: 0 })).not.toThrow();
  });

  it('reports every problem at once', () => {
    expect(() => validateParams(quote, { unitPrice: 'ten', quantity: 1.5, extra: 1 })).toThrow(
      expect.objectContaining({
        code: 'INVALID_PARAMS',
        details: [
          '"unitPrice" must be a number',
          '"quantity" must be a whole number',
          '"taxPercent" is required',
          '"extra" is not a known parameter',
        ],
      }),
    );
  });

  it.each([null, 'text', {}, { id: 'x', kind: 'call' }, { id: 'x', kind: 'workflow', steps: [] }])(
    'rejects malformed message %j',
    (message) => {
      expect(() => parseClientMessage(message)).toThrow(expect.objectContaining({ code: 'BAD_REQUEST' }));
    },
  );
});

describe('Circuit breaker', () => {
  it('opens after repeated failures, probes once, and closes on success', () => {
    let now = 0;
    const circuit = new CircuitBreaker({ failureThreshold: 2, cooldownMs: 100 }, () => now);
    circuit.onFailure();
    expect(circuit.canAccept()).toBe(true);
    circuit.onFailure();
    expect(circuit.state).toBe('open');
    expect(circuit.canAccept()).toBe(false);

    now = 100;
    expect(circuit.state).toBe('half-open');
    circuit.onDispatch();
    expect(circuit.canAccept()).toBe(false);
    circuit.onSuccess();
    expect(circuit.state).toBe('closed');
  });

  it('opens again when the probe fails', () => {
    let now = 0;
    const circuit = new CircuitBreaker({ failureThreshold: 1, cooldownMs: 100 }, () => now);
    circuit.onFailure();
    now = 100;
    circuit.onDispatch();
    circuit.onFailure();
    expect(circuit.state).toBe('open');
  });
});

describe('Service registry', () => {
  it('rotates between instances and skips tried ones', () => {
    const registry = new ServiceRegistry(1000);
    registry.register(instance('currency-1'));
    registry.register(instance('currency-2'));
    const picks = [1, 2, 3].map(() => registry.pick('currency', NONE)?.id);
    expect(picks).toEqual(['currency-1', 'currency-2', 'currency-1']);
    expect(registry.pick('currency', new Set(['currency-1', 'currency-2']))).toBeNull();
  });

  it('marks silent instances as down and revives them on a sign of life', () => {
    const registry = new ServiceRegistry(1000);
    const silent = instance('currency-1');
    registry.register(silent);
    expect(registry.sweep(1000)).toEqual([]);
    expect(registry.sweep(1001)).toEqual([silent]);
    expect(registry.pick('currency', NONE)).toBeNull();
    silent.markAlive(1100);
    expect(registry.pick('currency', NONE)).toBe(silent);
  });
});

describe('Workflow references', () => {
  it('replaces references and keeps other values', () => {
    expect(resolveReferences({ a: '$q.total', b: 'text', c: 3 }, { q: { total: 12 } })).toEqual({ a: 12, b: 'text', c: 3 });
  });

  it('rejects a reference to an unknown field', () => {
    expect(() => resolveReferences({ a: '$q.missing' }, { q: { total: 12 } })).toThrow(expect.objectContaining({ code: 'BAD_REQUEST' }));
  });
});
