import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DELIVERY_PROVIDER } from '../../src/provider/delivery-provider.token';
import { type DeliveryProvider } from '../../src/provider/interfaces/delivery-provider.interface';
import { ProviderModule } from '../../src/provider/provider.module';
import { ResendAdapter } from '../../src/provider/resend.adapter';
import { UnsentProvider } from '../../src/provider/unsent.provider';

/** A blank key must start the service with nothing sent, not crash it; a key selects the real adapter. */
async function providerWith(key: string): Promise<DeliveryProvider> {
  const config = { PROVIDER_API_KEY: key, SENDING_DOMAIN: 'virtue.test', SENDING_LOCAL_PART: 'no-reply', BREAKER_FAILURE_THRESHOLD: 5, BREAKER_RESET_MS: 60_000 };
  const module = await Test.createTestingModule({
    imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, skipProcessEnv: true, load: [() => config] }), ProviderModule],
  }).compile();
  return module.get(DELIVERY_PROVIDER);
}

describe('ProviderModule', () => {
  it('a blank key sends nothing and reports it, rather than refusing to start', async () => {
    const provider = await providerWith('');
    expect(provider).toBeInstanceOf(UnsentProvider);
    const result = await provider.send({
      fromName: 'Gimnasio Norte',
      to: 'ana@example.test',
      subject: 's',
      html: 'h',
      text: 't',
      idempotencyKey: 'k',
      tenantId: '3af7e5c2-0000-4000-8000-000000000001',
    });
    expect(result).toEqual({ outcome: 'delivered', providerReference: 'unsent' });
  });

  it('a key selects the real adapter', async () => {
    expect(await providerWith('re_test_key')).toBeInstanceOf(ResendAdapter);
  });
});
