import type { RpcErrorBody } from './errors';

export type Params = Record<string, unknown>;

export type ParamType = 'number' | 'integer' | 'string';

export interface ParamSpec {
  name: string;
  type: ParamType;
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  example: string | number;
}

export interface MethodSpec {
  name: string;
  description: string;
  params: ParamSpec[];
  /** Only idempotent methods may be retried on another instance. */
  idempotent: boolean;
  /** Numeric opcode and result layout, needed by the binary protocol only. */
  binary?: { opcode: number; returns: string[] };
}

export type ProtocolName = 'json-rpc' | 'xml-rpc' | 'binary';

export interface ServiceManifest {
  service: string;
  instanceId: string;
  language: string;
  protocol: ProtocolName;
  methods: MethodSpec[];
}

// ---- client <-> broker -------------------------------------------------------

export interface CallRequest {
  kind: 'call';
  id: string;
  service: string;
  method: string;
  params: Params;
  timeoutMs?: number;
}

export interface WorkflowStep {
  id: string;
  service: string;
  method: string;
  /** A string value "$stepId.field" is replaced with that field of an earlier step's result. */
  params: Params;
}

export interface WorkflowRequest {
  kind: 'workflow';
  id: string;
  steps: WorkflowStep[];
  timeoutMs?: number;
}

export type ClientMessage = CallRequest | WorkflowRequest;

export interface CallMeta {
  instanceId: string | null;
  attempts: number;
  durationMs: number;
}

export type Reply =
  | { kind: 'reply'; id: string; ok: true; result: unknown; meta: CallMeta }
  | { kind: 'reply'; id: string; ok: false; error: RpcErrorBody; meta: CallMeta };

// ---- service <-> broker ------------------------------------------------------

/** What actually crosses the wire to a service: JSON text, XML text or raw bytes. */
export type WirePayload = string | ArrayBuffer;

export type ServiceMessage =
  | { kind: 'register'; manifest: ServiceManifest }
  | { kind: 'heartbeat' }
  | { kind: 'rpc-response'; correlationId: number; payload: WirePayload };

export interface RpcFrame {
  kind: 'rpc-request';
  correlationId: number;
  payload: WirePayload;
}

// ---- broker -> observers (UI) ------------------------------------------------

export type InstanceStatus = 'up' | 'down';
export type CircuitState = 'closed' | 'open' | 'half-open';

export interface InstanceSnapshot {
  manifest: ServiceManifest;
  status: InstanceStatus;
  circuit: CircuitState;
  inFlight: number;
  served: number;
  failed: number;
}

export type TraceStage =
  | 'received'
  | 'validated'
  | 'routed'
  | 'wire-request'
  | 'wire-response'
  | 'retry'
  | 'failed'
  | 'replied';

export interface TraceEvent {
  callId: string;
  clientId: string;
  target: string;
  stage: TraceStage;
  atMs: number;
  text: string;
  instanceId?: string;
  wire?: string;
}

export type ObserverMessage =
  | { kind: 'registry'; instances: InstanceSnapshot[] }
  | { kind: 'trace'; event: TraceEvent };
