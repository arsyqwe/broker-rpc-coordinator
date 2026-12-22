import type { CircuitState } from '../shared/protocol';

export interface CircuitOptions {
  failureThreshold: number;
  cooldownMs: number;
}

/** Stops traffic to an instance that keeps failing, then lets a single probe call through. */
export class CircuitBreaker {
  private failures = 0;
  private openedAt: number | null = null;
  private probing = false;

  constructor(
    private readonly options: CircuitOptions,
    private readonly now: () => number,
  ) {}

  get state(): CircuitState {
    if (this.openedAt === null) return 'closed';
    return this.now() - this.openedAt >= this.options.cooldownMs ? 'half-open' : 'open';
  }

  canAccept(): boolean {
    return this.state === 'closed' || (this.state === 'half-open' && !this.probing);
  }

  onDispatch(): void {
    if (this.state === 'half-open') this.probing = true;
  }

  onSuccess(): void {
    this.failures = 0;
    this.openedAt = null;
    this.probing = false;
  }

  onFailure(): void {
    this.failures += 1;
    if (this.probing || this.failures >= this.options.failureThreshold) this.openedAt = this.now();
    this.probing = false;
  }
}
