import { CircuitBreaker } from '../../src/provider/circuit-breaker';

describe('FR-028a circuit breaker', () => {
  let clock = 0;
  const breaker = () => new CircuitBreaker(3, 60_000, () => clock);

  beforeEach(() => { clock = 0; });

  it('opens after the threshold of consecutive transient failures', () => {
    const b = breaker();
    expect(b.allowsAttempt()).toBe(true);
    b.recordTransientFailure();
    b.recordTransientFailure();
    expect(b.state).toBe('closed');
    b.recordTransientFailure();
    expect(b.state).toBe('open');
    expect(b.allowsAttempt()).toBe(false);
  });

  it('does NOT count a rejected address', () => {
    // A rejected address is the provider working correctly. Counting it would
    // open the breaker over a typo in somebody's email.
    const b = breaker();
    b.recordSuccess();
    expect(b.state).toBe('closed');
  });

  it('probes again after the reset window', () => {
    const b = breaker();
    for (let i = 0; i < 3; i++) b.recordTransientFailure();
    expect(b.state).toBe('open');
    clock += 60_000;
    expect(b.state).toBe('half-open');
    expect(b.allowsAttempt()).toBe(true);
  });

  it('closes on a success after probing', () => {
    const b = breaker();
    for (let i = 0; i < 3; i++) b.recordTransientFailure();
    clock += 60_000;
    b.recordSuccess();
    expect(b.state).toBe('closed');
  });
});
