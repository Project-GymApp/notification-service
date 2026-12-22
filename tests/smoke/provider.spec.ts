import { DeliveryService } from '../../src/delivery/delivery.service';
import { DeliveryPayload } from '../../src/delivery/delivery-payload';
import { ResendAdapter } from '../../src/provider/resend.adapter';
import { LeakDetector } from '../support/leak-detector';

const KEY = process.env.PROVIDER_API_KEY;
const live = KEY ? describe : describe.skip;
const TENANT = '3af7e5c2-0000-4000-8000-000000000001';

live('smoke: the real provider', () => {
  let service: DeliveryService;
  let detector: LeakDetector;

  beforeAll(() => {
    const adapter = new ResendAdapter(KEY!, process.env.SENDING_DOMAIN ?? 'resend.dev', process.env.SENDING_LOCAL_PART ?? 'onboarding');
    service = new DeliveryService({ provider: adapter, appBaseUrl: 'https://virtue.test', consoleBaseUrl: 'https://consola.virtue.test' });
  });

  const payload = (to: string) =>
    new DeliveryPayload({
      tenantId: TENANT,
      messageType: 'PASSWORD_CHANGED',
      eventId: `smoke-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      to,
      variables: { gymName: 'Gimnasio Norte', changedAt: new Date().toISOString() },
    });

  beforeEach(() => {
    detector = new LeakDetector();
    detector.captureOutput();
  });

  afterEach(() => detector.stopCapturing());

  it('the always-delivers address is delivered, with a provider reference to find it by', async () => {
    const to = 'delivered@resend.dev';
    detector.watch(to);
    const settlement = await service.attempt(payload(to));
    expect(settlement).toMatchObject({ outcome: 'delivered' });
    expect((settlement as { providerReference?: string }).providerReference).toBeTruthy();
    detector.record(settlement);
    detector.assertNoLeak('live delivered');
  });

  it('the always-bounces address is accepted now and bounces later, in the provider console', async () => {
    const to = 'bounced@resend.dev';
    detector.watch(to);
    const settlement = await service.attempt(payload(to));
    expect(settlement.outcome).toBe('delivered');
    detector.record(settlement);
    detector.assertNoLeak('live bounced');
  });

  it('an address the provider refuses is abandoned, and its error never carries the address back', async () => {
    const to = 'refused-address@@example';
    detector.watch(to);
    const settlement = await service.attempt(payload(to));
    expect(settlement).toMatchObject({ outcome: 'abandoned', failureClass: 'PROVIDER_REJECTED_ADDRESS' });
    detector.record(settlement);
    detector.assertNoLeak('live rejected');
  });
});
