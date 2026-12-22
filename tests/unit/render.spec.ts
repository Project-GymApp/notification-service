import { render } from '../../src/templates/render';
import { CATALOGUE } from '../../src/templates/catalogue';

describe('FR-012 variables render as text, never as structure', () => {
  const HOSTILE = '<script>alert(1)</script> [click here](http://evil.test)';

  it('escapes markup supplied as a gym name', () => {
    const out = render(CATALOGUE.PASSWORD_CHANGED, {
      gymName: HOSTILE,
      changedAt: '2026-10-19 18:00',
    });

    expect(out.html).not.toContain('<script>');
    expect(out.html).toContain('&lt;script&gt;');
    expect(out.html).not.toMatch(/<a[^>]*evil\.test/);
  });

  it('does not let a variable add an anchor tag', () => {
    const out = render(CATALOGUE.PASSWORD_CHANGED, {
      gymName: '<a href="http://evil.test">clic</a>',
      changedAt: 'hoy',
    });
    const anchors = out.html.match(/<a\s/g) ?? [];
    expect(anchors).toHaveLength(0);
  });

  it('strips control characters from a subject rather than letting them through', () => {
    const out = render(CATALOGUE.PASSWORD_CHANGED, {
      gymName: 'Norte\r\nBcc: attacker@evil.test',
      changedAt: 'hoy',
    });
    expect(out.subject).not.toContain('\n');
    expect(out.subject).not.toContain('\r');
  });

  it('leaves an undeclared placeholder visible rather than blanking it', () => {
    const out = render(CATALOGUE.PASSWORD_CHANGED, { gymName: 'Norte', changedAt: 'hoy' });
    expect(out.html).not.toContain('undefined');
  });
});

describe('the plain-text part keeps every action link', () => {
  const URL = 'https://virtue.app/g/norte/set-password?c=abc&x=1';

  it.each([
    ['ACTIVATION', { gymName: 'Norte', gymSlug: 'norte', staffDisplayName: 'Ana', actionUrl: URL }],
    ['PASSWORD_RECOVERY', { gymName: 'Norte', gymSlug: 'norte', actionUrl: URL }],
    ['CLIENT_ACTIVATION', { gymName: 'Norte', gymSlug: 'norte', clientDisplayName: 'Laura', actionUrl: URL }],
    ['EMAIL_CHANGE_CONFIRMATION', { gymName: 'Norte', gymSlug: 'norte', actionUrl: URL }],
    ['REGISTRATION_CONFIRMATION', { gymName: 'Norte', gymSlug: 'norte', firstName: 'Laura', actionUrl: URL }],
    ['REGISTRATION_ALREADY_CLIENT', { gymName: 'Norte', gymSlug: 'norte', actionUrl: URL }],
  ] as const)('%s', (type, variables) => {
    const out = render(CATALOGUE[type], variables);
    expect(out.text).toContain(URL);
    expect(out.text).not.toMatch(/<a\s/);
  });
});

describe('client portal messages', () => {
  it.each([
    ['CLIENT_PROFILE_ADDED', { gymName: 'Norte', gymSlug: 'norte', clientDisplayName: 'Laura' }],
    ['EMAIL_CHANGE_NOTICE', { gymName: 'Norte' }],
    ['REGISTRATION_CONTACT_GYM', { gymName: 'Norte' }],
    ['SESSION_CANCELLED', { gymName: 'Norte', clientDisplayName: 'Laura', activityName: 'Yoga', branchName: 'Sede Sur', localDate: '2027-01-15', startTime: '06:00' }],
  ] as const)('%s carries no link and names the gym', (type, variables) => {
    const out = render(CATALOGUE[type], variables);
    expect(out.html).not.toMatch(/<a\s/);
    expect(out.html).toContain('Norte');
    expect(out.subject).toContain('Norte');
  });

  it('confirms a new address on its own page', () => {
    expect(CATALOGUE.EMAIL_CHANGE_CONFIRMATION.actionPath).toBe('/g/{slug}/confirm-email?c={token}');
  });
});

describe('017: registering online', () => {
  const vars = { gymName: 'Norte', gymSlug: 'norte', firstName: 'Laura', actionUrl: 'https://virtue.app/x', expiresAt: '2027-01-15' };

  it.each(['REGISTRATION_CONFIRMATION', 'REGISTRATION_ALREADY_CLIENT'] as const)('%s opens its own page, with the secret after the #', (type) => {
    expect(CATALOGUE[type].actionPath).toBe('/g/{slug}/confirm-registration#c={token}');
  });

  it.each(['REGISTRATION_CONFIRMATION', 'REGISTRATION_ALREADY_CLIENT', 'REGISTRATION_CONTACT_GYM'] as const)('%s tells whoever did not ask that there is nothing to do', (type) => {
    const out = render(CATALOGUE[type], vars);
    expect(out.html).toContain('no fuiste tú, no tienes que hacer nada');
    expect(out.html).not.toContain('{{');
  });

  it('greets by name only an address that nobody has yet', () => {
    expect(render(CATALOGUE.REGISTRATION_CONFIRMATION, vars).html).toContain('Laura');
    for (const type of ['REGISTRATION_ALREADY_CLIENT', 'REGISTRATION_CONTACT_GYM'] as const) {
      expect(CATALOGUE[type].requiredVariables).not.toContain('firstName');
      expect(render(CATALOGUE[type], vars).html).not.toContain('Laura');
    }
  });
});

it('SESSION_CANCELLED names the class, the day, the time and the branch', () => {
  const out = render(CATALOGUE.SESSION_CANCELLED, { gymName: 'Norte', clientDisplayName: 'Laura', activityName: 'Yoga', branchName: 'Sede Sur', localDate: '2027-01-15', startTime: '06:00' });
  for (const part of ['Laura', 'Yoga', '2027-01-15', '06:00', 'Sede Sur']) expect(out.html).toContain(part);
  expect(out.subject).toBe('Se canceló tu clase de Yoga en Norte');
});

describe('messages to the operators of Virtue', () => {
  const URL = 'https://consola.virtue.app/acceso?c=abc';

  it.each(['OPERATOR_INVITATION', 'OPERATOR_RECOVERY'] as const)('%s keeps its link in the plain text and says it is used once', (type) => {
    const out = render(CATALOGUE[type], { operatorName: 'Julián', actionUrl: URL, expiresAt: '2027-01-15' });
    expect(out.text).toContain(URL);
    expect(out.text).toContain('Julián');
    expect(out.text).toContain('una vez');
    expect(out.html).not.toContain('{{');
  });

  it('OPERATOR_PASSWORD_CHANGED carries no link', () => {
    const out = render(CATALOGUE.OPERATOR_PASSWORD_CHANGED, { operatorName: 'Julián' });
    expect(out.html).not.toMatch(/<a\s|\{\{/);
    expect(out.text).toContain('Julián');
  });
});
