import { RpcError } from '../../shared/errors';
import type { MethodSpec, Params, WirePayload } from '../../shared/protocol';
import type { ProtocolAdapter } from './ProtocolAdapter';

/** JSON-RPC 2.0 with named parameters. */
export class JsonRpcAdapter implements ProtocolAdapter {
  readonly protocol = 'json-rpc';

  encode(correlationId: number, method: MethodSpec, params: Params): string {
    return JSON.stringify({ jsonrpc: '2.0', id: correlationId, method: method.name, params });
  }

  decode(correlationId: number, _method: MethodSpec, payload: WirePayload): unknown {
    if (typeof payload !== 'string') throw new RpcError('PROTOCOL_ERROR', 'JSON-RPC answer is not text');
    const message = JSON.parse(payload);
    if (message?.jsonrpc !== '2.0' || message.id !== correlationId)
      throw new RpcError('PROTOCOL_ERROR', 'Not a matching JSON-RPC 2.0 answer');
    if (message.error) throw new RpcError('SERVICE_ERROR', message.error.message, [`JSON-RPC code ${message.error.code}`]);
    return message.result;
  }
}
