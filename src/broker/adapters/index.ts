import type { ProtocolName } from '../../shared/protocol';
import { BinaryAdapter } from './BinaryAdapter';
import { JsonRpcAdapter } from './JsonRpcAdapter';
import type { ProtocolAdapter } from './ProtocolAdapter';
import { XmlRpcAdapter } from './XmlRpcAdapter';

/** Supporting a new protocol means adding one adapter here. The rest of the broker stays the same. */
export const adapters: Record<ProtocolName, ProtocolAdapter> = {
  'json-rpc': new JsonRpcAdapter(),
  'xml-rpc': new XmlRpcAdapter(),
  binary: new BinaryAdapter(),
};
