import type { InstanceSnapshot, TraceEvent } from '../shared/protocol';
import { button, el } from './dom';
import { INSTANCES, type InstanceConfig, type System } from './System';

const SVG = 'http://www.w3.org/2000/svg';
const SLOW_MS = 4000;
const PULSE_MS = 900;

interface Card {
  root: HTMLElement;
  state: HTMLElement;
  protocol: HTMLElement;
  counters: HTMLElement;
  power: HTMLButtonElement;
  slow: HTMLButtonElement;
  phase: 'starting' | 'running' | 'stopped';
  delayed: boolean;
}

/** Live map of clients, broker and service instances, with controls for causing failures. */
export class Topology {
  readonly root = el('section', { class: 'topology', 'aria-label': 'System map' });
  private readonly svg = document.createElementNS(SVG, 'svg');
  private readonly brokerNode = el('div', { class: 'node broker' }, el('strong', {}, 'Broker'));
  private readonly brokerStats = el('span', { class: 'muted' }, 'Waiting for services');
  private readonly clients = new Map<string, HTMLElement>();
  private readonly cards = new Map<string, Card>();
  private readonly links = new Map<string, SVGPathElement>();

  constructor(
    private readonly system: System,
    clientIds: string[],
  ) {
    this.brokerNode.append(
      this.brokerStats,
      el('ul', {}, ...['Registry', 'Validation', 'Routing', 'Translation', 'Failover'].map((name) => el('li', {}, name))),
    );
    const clientColumn = el('div', { class: 'column' }, el('h2', {}, 'Clients'));
    for (const id of clientIds) {
      const node = el('div', { class: 'node client' }, el('strong', {}, id), el('span', { class: 'muted' }, 'JavaScript objects'));
      this.clients.set(id, node);
      clientColumn.append(node);
    }
    const serviceColumn = el('div', { class: 'column' }, el('h2', {}, 'Service instances'));
    for (const config of INSTANCES) serviceColumn.append(this.createCard(config));
    this.root.append(this.svg, clientColumn, el('div', { class: 'column middle' }, this.brokerNode), serviceColumn);

    for (const id of [...this.clients.keys(), ...this.cards.keys()]) {
      const path = document.createElementNS(SVG, 'path');
      this.links.set(id, path);
      this.svg.append(path);
    }
    new ResizeObserver(() => this.drawLinks()).observe(this.root);
  }

  update(instances: InstanceSnapshot[]): void {
    for (const instance of instances) {
      const card = this.cards.get(instance.manifest.instanceId);
      if (!card) continue;
      if (instance.status === 'up' && card.phase === 'starting') card.phase = 'running';
      card.protocol.textContent = instance.manifest.protocol;
      card.counters.textContent = `${instance.served} served, ${instance.failed} failed`;
      const [state, label] = this.describe(card, instance);
      card.root.dataset.state = state;
      card.state.textContent = label;
      this.links.get(instance.manifest.instanceId)!.dataset.state = state;
    }
    const up = instances.filter((instance) => instance.status === 'up').length;
    this.brokerStats.textContent = `${up} of ${INSTANCES.length} instances up`;
  }

  pulse(event: TraceEvent): void {
    if (event.stage === 'received' || event.stage === 'replied') this.flash(event.clientId);
    if (event.stage === 'wire-request' || event.stage === 'wire-response') this.flash(event.instanceId!);
  }

  private describe(card: Card, instance: InstanceSnapshot): [string, string] {
    if (instance.status === 'down') return card.phase === 'starting' ? ['starting', 'Starting'] : ['down', 'Down'];
    if (instance.circuit === 'open') return ['open', 'Circuit open'];
    if (instance.circuit === 'half-open') return ['open', 'Circuit half-open'];
    return ['up', 'Up'];
  }

  private flash(id: string): void {
    const link = this.links.get(id);
    if (!link) return;
    link.classList.add('active');
    setTimeout(() => link.classList.remove('active'), PULSE_MS);
  }

  private createCard(config: InstanceConfig): HTMLElement {
    const card: Card = {
      root: el('div', { class: 'node service', 'data-state': 'starting', 'data-instance': config.instanceId }),
      state: el('span', { class: 'state' }, 'Starting'),
      protocol: el('span', { class: 'protocol' }),
      counters: el('span', { class: 'muted counters' }),
      power: button('Stop', 'small', () => this.togglePower(config, card)),
      slow: button('Slow down', 'small', () => this.toggleDelay(config, card)),
      phase: 'starting',
      delayed: false,
    };
    card.root.append(
      el('div', { class: 'title' }, el('strong', {}, config.instanceId), card.state),
      el('div', { class: 'facts' }, el('span', {}, config.language), card.protocol, card.counters),
      el('div', { class: 'actions' }, card.slow, card.power),
    );
    this.cards.set(config.instanceId, card);
    return card.root;
  }

  private togglePower(config: InstanceConfig, card: Card): void {
    if (card.phase === 'stopped') {
      this.system.startInstance(config);
      card.phase = 'starting';
      card.root.dataset.state = 'starting';
      card.state.textContent = 'Starting';
    } else {
      this.system.stopInstance(config.instanceId);
      card.phase = 'stopped';
    }
    this.setDelayed(card, false);
    card.power.textContent = card.phase === 'stopped' ? 'Start' : 'Stop';
    card.slow.disabled = card.phase === 'stopped';
  }

  private toggleDelay(config: InstanceConfig, card: Card): void {
    this.setDelayed(card, !card.delayed);
    this.system.setDelay(config.instanceId, card.delayed ? SLOW_MS : 0);
  }

  private setDelayed(card: Card, delayed: boolean): void {
    card.delayed = delayed;
    card.slow.textContent = delayed ? 'Normal speed' : 'Slow down';
    card.slow.setAttribute('aria-pressed', String(delayed));
  }

  private drawLinks(): void {
    const origin = this.root.getBoundingClientRect();
    const broker = this.brokerNode.getBoundingClientRect();
    const stacked = getComputedStyle(this.svg).display === 'none';
    if (stacked) return;
    this.svg.setAttribute('viewBox', `0 0 ${origin.width} ${origin.height}`);
    const connect = (id: string, node: HTMLElement, side: 'left' | 'right') => {
      const box = node.getBoundingClientRect();
      const x1 = (side === 'left' ? box.right : broker.right) - origin.left;
      const x2 = (side === 'left' ? broker.left : box.left) - origin.left;
      const nodeY = box.top + box.height / 2 - origin.top;
      const spread = Math.max(broker.top + 14, Math.min(broker.bottom - 14, box.top + box.height / 2)) - origin.top;
      const [y1, y2] = side === 'left' ? [nodeY, spread] : [spread, nodeY];
      const bend = (x2 - x1) / 2;
      this.links.get(id)!.setAttribute('d', `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`);
    };
    for (const [id, node] of this.clients) connect(id, node, 'left');
    for (const [id, card] of this.cards) connect(id, card.root, 'right');
  }
}
