import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import './style.css';
import type { ObserverMessage } from '../shared/protocol';
import { el } from './dom';
import { RequestPanel } from './requestPanel';
import { INSTANCES, System } from './System';
import { Topology } from './topology';
import { TracePanel } from './tracePanel';

const system = new System();
const web = system.connectClient('web-client');
const batch = system.connectClient('batch-client');

const topology = new Topology(system, [web.clientId, batch.clientId]);
const trace = new TracePanel();
const request = new RequestPanel(web, batch, (outcome) => trace.finish(outcome));

system.observe().onMessage((raw) => {
  const message = raw as ObserverMessage;
  if (message.kind === 'registry') {
    topology.update(message.instances);
    request.update(message.instances);
  } else {
    topology.pulse(message.event);
    trace.add(message.event);
  }
});

document.querySelector('#app')!.append(
  el(
    'header',
    {},
    el('h1', {}, 'RPC Coordinator'),
    el('p', {}, 'Clients call services by name. The broker finds an instance, speaks its protocol and returns the answer.'),
  ),
  topology.root,
  el('div', { class: 'workbench' }, request.root, trace.root),
  el('footer', {}, 'Group 6, SENG315 & SENG451 Homework III. Broker pattern. Exchange rates are fixed sample values.'),
);

for (const config of INSTANCES) system.startInstance(config);
