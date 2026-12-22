import type { MethodSpec, Params, ProtocolName, WirePayload } from '../../shared/protocol';

/**
 * Translates between the broker's neutral call format and one wire protocol.
 * decode() throws RpcError('SERVICE_ERROR') when the service answered with a fault.
 */
export interface ProtocolAdapter {
  readonly protocol: ProtocolName;
  encode(correlationId: number, method: MethodSpec, params: Params): WirePayload;
  decode(correlationId: number, method: MethodSpec, payload: WirePayload): unknown;
}
