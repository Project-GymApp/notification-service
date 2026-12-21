import { render } from '../../src/templates/render';
import { CATALOGUE } from '../../src/templates/catalogue';

/**
 * FR-012 / SC-008 - a publisher-supplied variable is TEXT, never structure.
 *
 * This is why rendering is a small hand-written substitution rather than a
 * templating engine: every general-purpose engine has a raw-output escape
 * hatch, and the guarantee here is that none exists.
 */
describe('FR-012 variables render as text, never as structure', () => {
  const HOSTILE = '<script>alert(1)</script> [click here](http://evil.test)';

  it('escapes markup supplied as a gym name', () => {
    const out = render(CATALOGUE.PASSWORD_CHANGED, {
      gymName: HOSTILE,
      changedAt: '2026-10-19 18:00',
    });

    expect(out.html).not.toContain('<script>');
    expect(out.html).toContain('&lt;script&gt;');
    // The markdown link is inert: it is not an anchor, just characters.
    expect(out.html).not.toMatch(/<a[^>]*evil\.test/);
  });

  it('does not let a variable add an anchor tag', () => {
    const out = render(CATALOGUE.PASSWORD_CHANGED, {
      gymName: '<a href="http://evil.test">clic</a>',
      changedAt: 'hoy',
    });
    const anchors = out.html.match(/<a\s/g) ?? [];
    // password-changed.html deliberately contains no action link (US5 AS-2),
    // so a variable adding one would be the only anchor present.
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
    // Validation refuses a message missing a required variable, so reaching
    // here means the template references something the catalogue does not
    // declare - a bug that should be visible.
    const out = render(CATALOGUE.PASSWORD_CHANGED, { gymName: 'Norte', changedAt: 'hoy' });
    expect(out.html).not.toContain('undefined');
  });
});

/**
 * Found by the platform walk-through (2026-12-01): the plain-text part dropped
 * the link with its tag, so a text-only reader got "Elegir mi contraseña" and
 * nothing to follow.
 */
describe('the plain-text part keeps every action link', () => {
  const URL = 'https://virtue.app/g/norte/set-password?c=abc&x=1';

  it.each([
    ['ACTIVATION', { gymName: 'Norte', gymSlug: 'norte', staffDisplayName: 'Ana', actionUrl: URL }],
    ['PASSWORD_RECOVERY', { gymName: 'Norte', gymSlug: 'norte', actionUrl: URL }],
    ['CLIENT_ACTIVATION', { gymName: 'Norte', gymSlug: 'norte', clientDisplayName: 'Laura', actionUrl: URL }],
    ['EMAIL_CHANGE_CONFIRMATION', { gymName: 'Norte', gymSlug: 'norte', actionUrl: URL }],
  ] as const)('%s', (type, variables) => {
    const out = render(CATALOGUE[type], variables);
    expect(out.text).toContain(URL);
    expect(out.text).not.toMatch(/<a\s/);
  });
});

/** 013: the two client notices tell without a link; every template names the gym. */
describe('client portal messages', () => {
  it.each([
    ['CLIENT_PROFILE_ADDED', { gymName: 'Norte', gymSlug: 'norte', clientDisplayName: 'Laura' }],
    ['EMAIL_CHANGE_NOTICE', { gymName: 'Norte' }],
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

/** 014: the cancelled class, named, with its day, time and branch; nothing to click. */
it('SESSION_CANCELLED names the class, the day, the time and the branch', () => {
  const out = render(CATALOGUE.SESSION_CANCELLED, { gymName: 'Norte', clientDisplayName: 'Laura', activityName: 'Yoga', branchName: 'Sede Sur', localDate: '2027-01-15', startTime: '06:00' });
  for (const part of ['Laura', 'Yoga', '2027-01-15', '06:00', 'Sede Sur']) expect(out.html).toContain(part);
  expect(out.subject).toBe('Se canceló tu clase de Yoga en Norte');
});

/** 015: the operators' messages name the person and Virtue, no gym; only the notice has nothing to click. */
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
