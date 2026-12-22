export type ErrorCode =
  | 'BAD_REQUEST'
  | 'SERVICE_NOT_FOUND'
  | 'METHOD_NOT_FOUND'
  | 'INVALID_PARAMS'
  | 'SERVICE_UNAVAILABLE'
  | 'SERVICE_ERROR'
  | 'PROTOCOL_ERROR'
  | 'TIMEOUT'
  | 'INSTANCE_LOST';

export interface RpcErrorBody {
  code: ErrorCode;
  message: string;
  details?: string[];
}

export class RpcError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: string[],
  ) {
    super(message);
    this.name = 'RpcError';
  }

  static from(error: unknown): RpcError {
    if (error instanceof RpcError) return error;
    return new RpcError('PROTOCOL_ERROR', error instanceof Error ? error.message : String(error));
  }

  toBody(): RpcErrorBody {
    return { code: this.code, message: this.message, ...(this.details && { details: this.details }) };
  }
}
