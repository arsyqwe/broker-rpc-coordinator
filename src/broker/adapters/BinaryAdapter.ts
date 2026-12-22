import { RpcError } from '../../shared/errors';
import type { MethodSpec, Params, WirePayload } from '../../shared/protocol';
import type { ProtocolAdapter } from './ProtocolAdapter';

/**
 * Little-endian frames of 32-bit words followed by 64-bit floats.
 *   request:  magic | opcode | correlation id | argument count | f64 arguments...
 *   response: magic | status | correlation id | value count    | f64 values...
 */
export const MAGIC = 0x42525043; // "BRPC"
const HEADER_BYTES = 16;

const FAULTS: Record<number, string> = {
  1: 'Unknown opcode',
  2: 'Wrong number of arguments',
  3: 'Argument out of range',
};

export class BinaryAdapter implements ProtocolAdapter {
  readonly protocol = 'binary';

  encode(correlationId: number, method: MethodSpec, params: Params): ArrayBuffer {
    if (!method.binary) throw new RpcError('PROTOCOL_ERROR', `${method.name} has no opcode`);
    const frame = new DataView(new ArrayBuffer(HEADER_BYTES + method.params.length * 8));
    [MAGIC, method.binary.opcode, correlationId, method.params.length].forEach((word, i) =>
      frame.setUint32(i * 4, word, true),
    );
    method.params.forEach((spec, i) => frame.setFloat64(HEADER_BYTES + i * 8, params[spec.name] as number, true));
    return frame.buffer;
  }

  decode(correlationId: number, method: MethodSpec, payload: WirePayload): unknown {
    if (typeof payload === 'string' || payload.byteLength < HEADER_BYTES)
      throw new RpcError('PROTOCOL_ERROR', 'Binary answer is too short');
    const frame = new DataView(payload);
    if (frame.getUint32(0, true) !== MAGIC || frame.getUint32(8, true) !== correlationId)
      throw new RpcError('PROTOCOL_ERROR', 'Not a matching binary answer');
    const status = frame.getUint32(4, true);
    if (status !== 0) throw new RpcError('SERVICE_ERROR', FAULTS[status] ?? 'Unknown fault', [`Binary status ${status}`]);

    const fields = method.binary?.returns ?? [];
    if (frame.getUint32(12, true) !== fields.length || payload.byteLength !== HEADER_BYTES + fields.length * 8)
      throw new RpcError('PROTOCOL_ERROR', 'Binary answer has an unexpected size');
    return Object.fromEntries(fields.map((name, i) => [name, frame.getFloat64(HEADER_BYTES + i * 8, true)]));
  }
}
