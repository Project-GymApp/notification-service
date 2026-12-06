const send = jest.fn();
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ emails: { send } })) }));

import { ResendAdapter } from '../../src/provider/resend.adapter';
import type { SendRequest } from '../../src/provider/interfaces/send-request.interface';

/**
 * FR-053: per-message detail lives in the provider's console, so the tenant
 * must reach the provider's own metadata - that is how a message is located
 * there without this service storing anything. And FR-028: the idempotency key
 * travels with every send, or a redelivery becomes a second email.
 */
const TENANT = '3af7e5c2-0000-4000-8000-000000000001';
const request: SendRequest = {
  fromName: 'Gimnasio "Norte" <admin>',
  to: 'ana@example.test',
  subject: 'Restablece tu contraseña',
  html: '<p>h</p>',
  text: 't',
  idempotencyKey: '01JQ8Z5R4T6Y8U0I2O4P6A8S0D',
  tenantId: TENANT,
};

describe('ResendAdapter', () => {
  const adapter = () => new ResendAdapter('re_test_key', 'virtue.test', 'no-reply');

  beforeEach(() => send.mockReset());

  it('tags the message with its tenant and sends it under the idempotency key', async () => {
    send.mockResolvedValue({ data: { id: 'msg_1' }, error: null });
    await expect(adapter().send(request)).resolves.toEqual({ outcome: 'delivered', providerReference: 'msg_1' });

    const [body, options] = send.mock.calls[0];
    expect(body.tags).toEqual([{ name: 'tenant', value: TENANT }]);
    expect(options).toEqual({ idempotencyKey: request.idempotencyKey });
    // The gym's name over the platform domain, unable to break out of the header (FR-014, FR-014b).
    expect(body.from).toBe('Gimnasio Norte admin <no-reply@virtue.test>');
  });

  it('a rejected address is permanent and its detail never quotes the address', async () => {
    send.mockResolvedValue({ data: null, error: { name: 'validation_error', message: 'Invalid `to`: ana@example.test' } });
    const result = await adapter().send(request);
    expect(result.outcome).toBe('rejected');
    expect(JSON.stringify(result)).not.toContain('ana@example.test');
  });

  it('anything else is transient, and a transport failure is too', async () => {
    send.mockResolvedValueOnce({ data: null, error: { name: 'rate_limit_exceeded', message: 'slow down' } });
    expect((await adapter().send(request)).outcome).toBe('unavailable');
    send.mockRejectedValueOnce(Object.assign(new Error('connect ECONNRESET ana@example.test'), { code: 'ECONNRESET' }));
    const failed = await adapter().send(request);
    expect(failed).toEqual({ outcome: 'unavailable', detail: 'transport failure (ECONNRESET)' });
  });
});
