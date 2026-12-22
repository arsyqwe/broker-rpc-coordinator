import { XMLParser } from 'fast-xml-parser';
import { RpcError } from '../../shared/errors';
import type { MethodSpec, Params, WirePayload } from '../../shared/protocol';
import type { ProtocolAdapter } from './ProtocolAdapter';

const parser = new XMLParser({ parseTagValue: false, trimValues: false, ignoreDeclaration: true });

const escapeXml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function encodeValue(value: unknown): string {
  if (typeof value === 'string') return `<value><string>${escapeXml(value)}</string></value>`;
  if (typeof value === 'number')
    return Number.isInteger(value) && Math.abs(value) < 2 ** 31
      ? `<value><int>${value}</int></value>`
      : `<value><double>${value}</double></value>`;
  throw new RpcError('PROTOCOL_ERROR', `XML-RPC adapter cannot encode a ${typeof value}`);
}

type XmlNode = Record<string, unknown>;
const list = (node: unknown): XmlNode[] => (node === undefined ? [] : Array.isArray(node) ? node : [node as XmlNode]);

function decodeValue(node: unknown): unknown {
  if (typeof node === 'string') return node;
  const value = node as XmlNode;
  if ('string' in value) return String(value.string);
  if ('int' in value || 'i4' in value) return Number(value.int ?? value.i4);
  if ('double' in value) return Number(value.double);
  if ('boolean' in value) return value.boolean === '1';
  if ('array' in value) return list(((value.array as XmlNode).data as XmlNode)?.value).map(decodeValue);
  if ('struct' in value)
    return Object.fromEntries(
      list((value.struct as XmlNode).member).map((member) => [String(member.name), decodeValue(member.value)]),
    );
  throw new RpcError('PROTOCOL_ERROR', 'Unknown XML-RPC value type');
}

/** XML-RPC. It only has positional parameters, so the registered contract defines their order. */
export class XmlRpcAdapter implements ProtocolAdapter {
  readonly protocol = 'xml-rpc';

  encode(_correlationId: number, method: MethodSpec, params: Params): string {
    const body = method.params.map((spec) => `<param>${encodeValue(params[spec.name])}</param>`).join('');
    return `<?xml version="1.0"?><methodCall><methodName>${method.name}</methodName><params>${body}</params></methodCall>`;
  }

  decode(_correlationId: number, _method: MethodSpec, payload: WirePayload): unknown {
    if (typeof payload !== 'string') throw new RpcError('PROTOCOL_ERROR', 'XML-RPC answer is not text');
    const response = parser.parse(payload)?.methodResponse;
    if (response?.fault) {
      const fault = decodeValue(response.fault.value) as { faultCode: number; faultString: string };
      throw new RpcError('SERVICE_ERROR', fault.faultString, [`XML-RPC fault ${fault.faultCode}`]);
    }
    if (!response?.params?.param) throw new RpcError('PROTOCOL_ERROR', 'Not an XML-RPC answer');
    return decodeValue(response.params.param.value);
  }
}
