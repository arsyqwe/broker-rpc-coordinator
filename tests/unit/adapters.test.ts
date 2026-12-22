import { describe, expect, it } from 'vitest';
import { adapters } from '../../src/broker/adapters';
import { documentsManifest } from '../../src/services/documents/documents';
import { pricingManifest } from '../../src/services/pricing/pricing';

const receipt = documentsManifest('d').methods[0];
const quote = pricingManifest('p').methods[0];

describe('JSON-RPC adapter', () => {
  const adapter = adapters['json-rpc'];

  it('encodes a JSON-RPC 2.0 request with named parameters', () => {
    expect(JSON.parse(adapter.encode(7, quote, { quantity: 2 }) as string)).toEqual({
      jsonrpc: '2.0', id: 7, method: 'quote', params: { quantity: 2 },
    });
  });

  it('turns an error object into SERVICE_ERROR', () => {
    const answer = '{"jsonrpc":"2.0","id":7,"error":{"code":-32001,"message":"nope"}}';
    expect(() => adapter.decode(7, quote, answer)).toThrow(expect.objectContaining({ code: 'SERVICE_ERROR', message: 'nope' }));
  });

  it('rejects an answer to a different request', () => {
    expect(() => adapter.decode(8, quote, '{"jsonrpc":"2.0","id":7,"result":1}')).toThrow(
      expect.objectContaining({ code: 'PROTOCOL_ERROR' }),
    );
  });
});

describe('XML-RPC adapter', () => {
  const adapter = adapters['xml-rpc'];

  it('orders parameters by the contract and escapes text', () => {
    const xml = adapter.encode(1, receipt, { currency: 'EUR', total: 1.5, quantity: 2, item: 'A & <B>', customer: 'Ada' }) as string;
    expect(xml).toContain('<methodName>receipt</methodName>');
    expect(xml).toContain('<string>A &amp; &lt;B&gt;</string>');
    expect(xml.indexOf('Ada')).toBeLessThan(xml.indexOf('EUR'));
    expect(xml).toContain('<int>2</int>');
    expect(xml).toContain('<double>1.5</double>');
  });

  it('decodes structs and arrays', () => {
    const xml =
      '<methodResponse><params><param><value><struct><member><name>top</name><value><array><data>' +
      '<value><string>a</string></value><value><int>3</int></value></data></array></value></member></struct></value></param></params></methodResponse>';
    expect(adapter.decode(1, receipt, xml)).toEqual({ top: ['a', 3] });
  });

  it('turns a fault into SERVICE_ERROR', () => {
    const xml =
      '<methodResponse><fault><value><struct><member><name>faultCode</name><value><int>10</int></value></member>' +
      '<member><name>faultString</name><value><string>bad</string></value></member></struct></value></fault></methodResponse>';
    expect(() => adapter.decode(1, receipt, xml)).toThrow(expect.objectContaining({ code: 'SERVICE_ERROR', message: 'bad' }));
  });
});

describe('Binary adapter', () => {
  const adapter = adapters.binary;

  it('writes header words and float arguments', () => {
    const frame = new DataView(adapter.encode(9, quote, { unitPrice: 2.5, quantity: 4, taxPercent: 20 }) as ArrayBuffer);
    expect([4, 8, 12].map((offset) => frame.getUint32(offset, true))).toEqual([1, 9, 3]);
    expect([16, 24, 32].map((offset) => frame.getFloat64(offset, true))).toEqual([2.5, 4, 20]);
  });

  it('rejects a truncated answer', () => {
    expect(() => adapter.decode(9, quote, new ArrayBuffer(4))).toThrow(expect.objectContaining({ code: 'PROTOCOL_ERROR' }));
  });
});
