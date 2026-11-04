import { Metrics } from '../../src/observability/metrics';

/**
 * FR-052, SC-015: a sustained failure rate is a distinct condition, raised
 * within one window of beginning and cleared once the window holds only
 * recovery - not something an operator infers from counters.
 */
describe('sustained-failure condition', () => {
  let clock = 0;
  const metrics = () => new Metrics({ thresholdPercent: 50, windowMs: 60_000, minAttempts: 4 }, () => clock);
  const gauge = async (m: Metrics) => /^notification_delivery_failing (\d)$/m.exec(await m.scrape())?.[1];

  beforeEach(() => {
    clock = 1_000_000;
  });

  it('stays clear below the minimum number of attempts, however they went', async () => {
    const m = metrics();
    for (let i = 0; i < 3; i++) m.attemptFailed();
    expect(m.isFailing()).toBe(false);
    expect(await gauge(m)).toBe('0');
  });

  it('is raised once the failed share reaches the threshold', async () => {
    const m = metrics();
    m.delivered('ACTIVATION');
    m.delivered('ACTIVATION');
    m.attemptFailed();
    expect(m.isFailing()).toBe(false); // 3 attempts: below the minimum
    m.attemptFailed();
    expect(m.isFailing()).toBe(true); // 2 of 4 failed: 50%
    expect(await gauge(m)).toBe('1');
  });

  it('stays clear while most attempts deliver', () => {
    const m = metrics();
    for (let i = 0; i < 7; i++) m.delivered('PASSWORD_RECOVERY');
    for (let i = 0; i < 3; i++) m.attemptFailed();
    expect(m.isFailing()).toBe(false); // 30%
  });

  it('clears once failures have aged out of the window', () => {
    const m = metrics();
    for (let i = 0; i < 4; i++) m.attemptFailed();
    expect(m.isFailing()).toBe(true);
    clock += 61_000;
    expect(m.isFailing()).toBe(false);
  });

  it('stays raised while the breaker is open, though an open breaker makes no attempts', () => {
    const m = metrics();
    m.circuit('open');
    clock += 10 * 60_000;
    expect(m.isFailing()).toBe(true);
    m.circuit('closed');
    expect(m.isFailing()).toBe(false);
  });
});
