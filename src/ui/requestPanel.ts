import type { BrokerClient, Outcome } from '../client/BrokerClient';
import type { InstanceSnapshot, MethodSpec, Params, ParamSpec } from '../shared/protocol';
import { button, el, field } from './dom';

const TABS = { call: 'Single call', order: 'Order workflow', burst: 'Burst' } as const;
type Tab = keyof typeof TABS;

const BURST_SIZE = 20;

function limitsOf(spec: ParamSpec): string {
  if (spec.type === 'string') return spec.minLength === spec.maxLength ? `${spec.minLength} letters` : `up to ${spec.maxLength} characters`;
  const kind = spec.type === 'integer' ? 'whole number' : 'number';
  return `${kind}, ${spec.min?.toLocaleString('en')} to ${spec.max?.toLocaleString('en')}`;
}

/** Sends what was typed. Numbers that do not parse stay text, so the broker reports them. */
function readValue(spec: ParamSpec, raw: string): unknown {
  if (spec.type === 'string' || raw.trim() === '') return raw;
  const number = Number(raw);
  return Number.isNaN(number) ? raw : number;
}

/** Forms for the three ways of using the broker. The single-call form is built from registered contracts. */
export class RequestPanel {
  readonly root = el('section', { class: 'panel request', 'aria-label': 'Send a request' });
  private readonly contracts = new Map<string, MethodSpec[]>();
  private readonly service = el('select', { name: 'service' });
  private readonly method = el('select', { name: 'method' });
  private readonly description = el('p', { class: 'muted' });
  private readonly paramFields = el('div', { class: 'fields' });
  private readonly inputs = new Map<string, HTMLInputElement>();
  private readonly timeout = el('input', { name: 'timeout', inputmode: 'numeric', value: '1500' });
  private readonly bodies: Record<Tab, HTMLElement>;
  private readonly tabs = new Map<Tab, HTMLButtonElement>();

  constructor(
    private readonly web: BrokerClient,
    private readonly batch: BrokerClient,
    private readonly onOutcome: (outcome: Outcome) => void,
  ) {
    this.bodies = { call: this.buildCallForm(), order: this.buildOrderForm(), burst: this.buildBurstForm() };
    const bar = el('div', { class: 'tabs', role: 'tablist' });
    for (const [id, label] of Object.entries(TABS) as [Tab, string][]) {
      const tab = button(label, 'tab', () => this.show(id));
      tab.setAttribute('role', 'tab');
      this.tabs.set(id, tab);
      bar.append(tab);
    }
    this.root.append(el('h2', {}, 'Send a request'), bar, ...Object.values(this.bodies));
    this.show('call');
  }

  /** Adds services to the form as soon as they register with the broker. */
  update(instances: InstanceSnapshot[]): void {
    for (const { manifest } of instances) {
      if (this.contracts.has(manifest.service)) continue;
      this.contracts.set(manifest.service, manifest.methods);
      this.service.append(el('option', { value: manifest.service }, manifest.service));
      if (this.contracts.size === 1) this.showMethods();
    }
  }

  private show(active: Tab): void {
    for (const [id, body] of Object.entries(this.bodies)) body.hidden = id !== active;
    for (const [id, tab] of this.tabs) tab.setAttribute('aria-selected', String(id === active));
  }

  private currentMethod(): MethodSpec | undefined {
    return this.contracts.get(this.service.value)?.find((entry) => entry.name === this.method.value);
  }

  private showMethods(): void {
    const methods = this.contracts.get(this.service.value) ?? [];
    this.method.replaceChildren(...methods.map((entry) => el('option', { value: entry.name }, entry.name)));
    this.showParams();
  }

  private showParams(): void {
    const spec = this.currentMethod();
    if (!spec) return;
    this.description.textContent = spec.description;
    this.inputs.clear();
    this.paramFields.replaceChildren(
      ...spec.params.map((param) => {
        const input = el('input', { name: param.name, value: String(param.example), autocomplete: 'off' });
        this.inputs.set(param.name, input);
        return field(param.name, input, limitsOf(param));
      }),
    );
  }

  private buildCallForm(): HTMLElement {
    this.service.addEventListener('change', () => this.showMethods());
    this.method.addEventListener('change', () => this.showParams());
    const form = el(
      'form',
      { novalidate: '' },
      el('div', { class: 'fields' }, field('Service', this.service), field('Method', this.method)),
      this.description,
      this.paramFields,
      field('Timeout per attempt (ms)', this.timeout),
      el('button', { type: 'submit', class: 'primary' }, 'Call through broker'),
    );
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const spec = this.currentMethod();
      if (!spec) return;
      const params: Params = Object.fromEntries(
        spec.params.map((param) => [param.name, readValue(param, this.inputs.get(param.name)!.value)]),
      );
      this.onOutcome(await this.web.call(this.service.value, spec.name, params, Number(this.timeout.value)));
    });
    return form;
  }

  private buildOrderForm(): HTMLElement {
    const inputs = {
      customer: el('input', { name: 'order-customer', value: 'Ada Lovelace' }),
      item: el('input', { name: 'order-item', value: 'Mechanical keyboard' }),
      unitPrice: el('input', { name: 'order-price', value: '49.90', inputmode: 'decimal' }),
      quantity: el('input', { name: 'order-quantity', value: '6', inputmode: 'numeric' }),
      currency: el('input', { name: 'order-currency', value: 'EUR' }),
    };
    const receipt = el('pre', { class: 'receipt', 'aria-live': 'polite' });
    receipt.hidden = true;
    const form = el(
      'form',
      { novalidate: '' },
      el('p', { class: 'muted' }, 'One request, three dependent calls: WebAssembly prices the order, TypeScript converts the total, Python issues the receipt.'),
      el(
        'div',
        { class: 'fields' },
        field('Customer', inputs.customer),
        field('Item', inputs.item),
        field('Unit price (USD)', inputs.unitPrice),
        field('Quantity', inputs.quantity),
        field('Pay in', inputs.currency, 'USD, EUR, GBP, TRY, JPY or CHF'),
      ),
      el('button', { type: 'submit', class: 'primary' }, 'Place order'),
      receipt,
    );
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      receipt.hidden = true;
      const quantity = Number(inputs.quantity.value);
      const outcome = await this.web.workflow([
        { id: 'quote', service: 'pricing', method: 'quote', params: { unitPrice: Number(inputs.unitPrice.value), quantity, taxPercent: 20 } },
        { id: 'converted', service: 'currency', method: 'convert', params: { amount: '$quote.total', from: 'USD', to: inputs.currency.value } },
        {
          id: 'receipt',
          service: 'documents',
          method: 'receipt',
          params: { customer: inputs.customer.value, item: inputs.item.value, quantity, total: '$converted.amount', currency: '$converted.currency' },
        },
      ]);
      this.onOutcome(outcome);
      if (outcome.result) {
        receipt.textContent = outcome.result.receipt.text;
        receipt.hidden = false;
      }
    });
    return form;
  }

  private buildBurstForm(): HTMLElement {
    const table = el('div', { class: 'burst', 'aria-live': 'polite' });
    const start = button(`Send ${BURST_SIZE} calls at once`, 'primary', async () => {
      start.disabled = true;
      table.replaceChildren(el('p', { class: 'muted' }, 'Waiting for all answers'));
      const outcomes = await Promise.all(
        Array.from({ length: BURST_SIZE }, (_, i) =>
          i % 2 === 0
            ? this.batch.call('pricing', 'quote', { unitPrice: 10 + i, quantity: 1 + i, taxPercent: 20 })
            : this.batch.call('currency', 'convert', { amount: 100 + i, from: 'USD', to: 'TRY' }),
        ),
      );
      outcomes.forEach((outcome) => this.onOutcome(outcome));
      table.replaceChildren(...this.summarize(outcomes));
      start.disabled = false;
    });
    return el(
      'div',
      {},
      el('p', { class: 'muted' }, 'A second client sends mixed pricing and currency calls in parallel. The broker spreads them over the instances. Stop or slow one down first to see failover.'),
      start,
      table,
    );
  }

  private summarize(outcomes: Outcome[]): HTMLElement[] {
    const succeeded = outcomes.filter((outcome) => !outcome.error);
    const retried = outcomes.filter((outcome) => outcome.meta.attempts > 1).length;
    const perInstance = new Map<string, number>();
    for (const { meta } of succeeded) perInstance.set(meta.instanceId!, (perInstance.get(meta.instanceId!) ?? 0) + 1);
    const rows = [...perInstance].sort().map(([id, count]) => el('tr', {}, el('td', {}, id), el('td', {}, String(count))));
    return [
      el('p', {}, el('strong', {}, `${succeeded.length} of ${outcomes.length} succeeded`), `, ${retried} after failover`),
      el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Answered by'), el('th', {}, 'Calls'))), el('tbody', {}, ...rows)),
    ];
  }
}
