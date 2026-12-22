import type { Outcome } from '../client/BrokerClient';
import type { TraceEvent } from '../shared/protocol';
import { button, el } from './dom';

/** Enough to keep every call of one burst. */
const MAX_CALLS = 24;

const STAGE_LABELS: Record<TraceEvent['stage'], string> = {
  received: 'Received',
  validated: 'Validated',
  routed: 'Routed',
  'wire-request': 'Sent',
  'wire-response': 'Answered',
  retry: 'Failover',
  failed: 'Failed',
  replied: 'Replied',
};

interface CallRecord {
  id: string;
  target: string;
  events: TraceEvent[];
  outcome: Outcome | null;
}

/** Shows what the broker did for a call, step by step, with the exact bytes it exchanged. */
export class TracePanel {
  readonly root = el('section', { class: 'panel trace', 'aria-label': 'Call trace' });
  private readonly history = el('div', { class: 'history' });
  private readonly errorsOnly = el('input', { type: 'checkbox', name: 'errors-only' });
  private readonly summary = el('div', { class: 'summary', 'aria-live': 'polite' });
  private readonly timeline = el('ol', { class: 'timeline' });
  private readonly calls: CallRecord[] = [];
  private selected: CallRecord | null = null;

  constructor() {
    this.summary.append(el('p', { class: 'muted' }, 'Send a request to see how the broker handles it.'));
    this.errorsOnly.addEventListener('change', () => this.renderHistory());
    const filter = el('label', { class: 'filter' }, this.errorsOnly, 'Errors only');
    this.root.append(el('h2', {}, 'What the broker did'), filter, this.history, this.summary, this.timeline);
  }

  add(event: TraceEvent): void {
    const id = event.callId.split('/')[0];
    let call = this.calls.find((entry) => entry.id === id);
    if (!call) {
      if (event.stage !== 'received') return; // already dropped from the history
      call = { id, target: event.target, events: [], outcome: null };
      this.calls.unshift(call);
      this.calls.length = Math.min(this.calls.length, MAX_CALLS);
      this.select(call);
    }
    call.events.push(event);
    if (call === this.selected) this.timeline.append(this.renderEvent(event));
  }

  finish(outcome: Outcome): void {
    const call = this.calls.find((entry) => entry.id === outcome.id);
    if (!call) return;
    call.outcome = outcome;
    this.renderHistory();
    if (call === this.selected) this.renderSummary();
  }

  private select(call: CallRecord): void {
    this.selected = call;
    this.timeline.replaceChildren(...call.events.map((event) => this.renderEvent(event)));
    this.renderHistory();
    this.renderSummary();
  }

  private renderHistory(): void {
    const visible = this.errorsOnly.checked ? this.calls.filter((call) => call.outcome?.error) : this.calls;
    this.history.replaceChildren(
      ...visible.map((call) => {
        const item = button(call.id, 'chip', () => this.select(call));
        item.title = call.target;
        item.dataset.result = call.outcome ? (call.outcome.error ? 'error' : 'ok') : 'pending';
        item.setAttribute('aria-pressed', String(call === this.selected));
        return item;
      }),
    );
  }

  private renderSummary(): void {
    const call = this.selected!;
    const { outcome } = call;
    if (!outcome) {
      this.summary.replaceChildren(el('p', { class: 'muted' }, `${call.target} is running`));
      return;
    }
    const { error, meta } = outcome;
    const facts = [
      `${Math.round(meta.durationMs)} ms`,
      `${meta.attempts} ${meta.attempts === 1 ? 'attempt' : 'attempts'}`,
      ...(meta.instanceId && call.target !== 'workflow' ? [meta.instanceId] : []),
    ].join(', ');
    this.summary.replaceChildren(
      el(
        'div',
        { class: `outcome ${error ? 'error' : 'ok'}` },
        el('p', { class: 'headline' }, el('strong', {}, error ? error.code : 'Success'), ` ${call.target} `, el('span', { class: 'muted' }, facts)),
        ...(error
          ? [el('p', {}, error.message), ...(error.details ? [el('ul', {}, ...error.details.map((line) => el('li', {}, line)))] : [])]
          : [el('pre', {}, JSON.stringify(outcome.result, null, 2))]),
      ),
    );
  }

  private renderEvent(event: TraceEvent): HTMLElement {
    const step = event.callId.includes('/') ? `${event.target}: ` : '';
    return el(
      'li',
      { 'data-stage': event.stage },
      el('time', {}, `${event.atMs.toFixed(1)} ms`),
      el('div', {}, el('strong', {}, STAGE_LABELS[event.stage]), ` ${step}${event.text}`, ...(event.wire ? [el('pre', {}, event.wire)] : [])),
    );
  }
}
