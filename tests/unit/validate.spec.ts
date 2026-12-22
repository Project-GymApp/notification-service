import { validate } from '../../src/delivery/validate';

const base = {
  eventId: 'evt-1',
  eventType: 'notification.message.send',
  eventVersion: 1,
  tenantId: '3af7e5c2-0000-4000-8000-000000000001',
  occurredAt: new Date().toISOString(),
  payload: {
    type: 'PASSWORD_RECOVERY',
    to: 'ana@example.test',
    variables: { gymName: 'Gimnasio Norte', gymSlug: 'gimnasio-norte' },
    capability: 'cap-123456789',
    capabilityExpiresAt: new Date(Date.now() + 60_000).toISOString(),
  },
};

const withPayload = (over: Record<string, unknown>) => ({
  ...base,
  payload: { ...base.payload, ...over },
});

describe('FR-016 / FR-017 message validation', () => {
  it('accepts a well-formed message', () => {
    expect(validate(base).outcome).toBe('ok');
  });

  it('QUARANTINES a message with no resolvable tenant, never defaulting one', () => {
    const { tenantId: _omitted, ...noTenant } = base;
    const r = validate(noTenant);
    expect(r.outcome).toBe('quarantine');
    expect(JSON.stringify(r)).not.toMatch(/tenantId"\s*:\s*"[0-9a-f-]{36}"/);
  });

  it('takes an operator\'s message without a tenant, needing their name', () => {
    const operator = (variables: Record<string, string>) => ({ ...withPayload({ type: 'OPERATOR_INVITATION', variables }), tenantId: null });
    expect(validate(operator({ operatorName: 'Julián' })).outcome).toBe('ok');
    expect(validate(operator({}))).toMatchObject({ outcome: 'abandon', tenantId: null });
  });

  it('017: takes the three messages of a registration, each with what it needs', () => {
    const gym = { gymName: 'Norte', gymSlug: 'norte' };
    expect(validate(withPayload({ type: 'REGISTRATION_CONFIRMATION', variables: { ...gym, firstName: 'Laura' } })).outcome).toBe('ok');
    expect(validate(withPayload({ type: 'REGISTRATION_CONFIRMATION', variables: gym })).outcome).toBe('abandon');
    expect(validate(withPayload({ type: 'REGISTRATION_ALREADY_CLIENT', variables: gym })).outcome).toBe('ok');
    expect(validate(withPayload({ type: 'REGISTRATION_CONTACT_GYM', variables: gym })).outcome).toBe('abandon');
    expect(validate(withPayload({ type: 'REGISTRATION_CONTACT_GYM', variables: gym, capability: undefined, capabilityExpiresAt: undefined })).outcome).toBe('ok');
  });

  it('abandons an unknown message type', () => {
    const r = validate(withPayload({ type: 'NOT_A_TYPE' }));
    expect(r).toMatchObject({ outcome: 'abandon' });
  });

  it('abandons a missing required variable', () => {
    const r = validate(withPayload({ variables: { gymName: 'Norte' } }));
    expect(r).toMatchObject({ outcome: 'abandon' });
    expect((r as { reason: string }).reason).toContain('gymSlug');
  });

  it('abandons an invalid address', () => {
    expect(validate(withPayload({ to: 'not-an-address' })).outcome).toBe('abandon');
  });

  it('abandons a capability-bearing type with no capability', () => {
    const { capability: _c, ...noCapability } = base.payload;
    expect(validate({ ...base, payload: noCapability }).outcome).toBe('abandon');
  });

  it('abandons a capability with no expiry - it would have no retention ceiling', () => {
    const { capabilityExpiresAt: _e, ...noExpiry } = base.payload;
    expect(validate({ ...base, payload: noExpiry }).outcome).toBe('abandon');
  });

  it('abandons a non-capability type that was given one', () => {
    const r = validate(
      withPayload({ type: 'PASSWORD_CHANGED', variables: { gymName: 'N', changedAt: 'hoy' } }),
    );
    expect(r.outcome).toBe('abandon');
  });

  it('never echoes the address or capability in a refusal (FR-022)', () => {
    const r = validate(withPayload({ to: 'bad', variables: {} }));
    const text = JSON.stringify(r);
    expect(text).not.toContain('cap-123456789');
  });
});
