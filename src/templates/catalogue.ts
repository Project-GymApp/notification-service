import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MessageType } from './interfaces/message-type.interface';
import { MissingTemplateError } from './missing-template.error';

/**
 * The message catalogue - files, not rows.
 *
 * Content is versioned in git, reviewed in a pull request before it reaches
 * anyone, and reverted by reverting a commit. Changing an email ships this
 * service and no other, which is all FR-011 requires.
 *
 * This is also the last thing that would have needed a datastore. Keeping it
 * here is what lets the service stay stateless (research R-103).
 */

/**
 * `gymName` is required by every type because every message must name the gym
 * it concerns (FR-014). It arrives in the message and is never fetched from
 * another service (FR-004) or retained (FR-029).
 *
 * `gymSlug` is required by the capability-bearing types because the link must
 * carry the gym's short code, so following it establishes which gym the
 * recipient is acting on without them knowing or typing it (FR-012a). That is
 * what makes the short code something staff never have to remember.
 *
 * `actionUrl` and `expiresAt` are NOT listed: they are derived by the consumer
 * from the capability and its deadline, not supplied by the publisher. A
 * publisher that could set the link target could point it anywhere.
 */
export const CATALOGUE: Readonly<Record<string, MessageType>> = Object.freeze({
  ACTIVATION: {
    code: 'ACTIVATION',
    carriesCapability: true,
    requiredVariables: ['gymName', 'gymSlug', 'staffDisplayName'],
    subject: 'Activa tu cuenta en {{gymName}}',
    templateFile: 'activation.html',
  },
  PASSWORD_RECOVERY: {
    code: 'PASSWORD_RECOVERY',
    carriesCapability: true,
    requiredVariables: ['gymName', 'gymSlug'],
    subject: 'Restablece tu contraseña en {{gymName}}',
    templateFile: 'password-recovery.html',
  },
  PASSWORD_CHANGED: {
    code: 'PASSWORD_CHANGED',
    carriesCapability: false,
    requiredVariables: ['gymName', 'changedAt'],
    subject: 'Tu contraseña en {{gymName}} ha cambiado',
    templateFile: 'password-changed.html',
  },
  SIGNUP_CONFIRMATION: {
    code: 'SIGNUP_CONFIRMATION',
    carriesCapability: true,
    requiredVariables: ['gymName', 'gymSlug', 'ownerFirstName'],
    subject: 'Confirma el registro de {{gymName}} en Virtue',
    templateFile: 'signup-confirmation.html',
    tenantless: true,
    actionPath: '/signup/confirm?gym={slug}&c={token}',
  },
  SIGNUP_FAILED: {
    code: 'SIGNUP_FAILED',
    carriesCapability: false,
    requiredVariables: ['gymName', 'gymSlug', 'ownerFirstName', 'reason'],
    subject: 'No pudimos crear {{gymName}} en Virtue',
    templateFile: 'signup-failed.html',
    tenantless: true,
  },
});

export const MESSAGE_TYPE_CODES = Object.freeze(Object.keys(CATALOGUE));

export function lookup(code: string): MessageType | undefined {
  return Object.prototype.hasOwnProperty.call(CATALOGUE, code) ? CATALOGUE[code] : undefined;
}

const TEMPLATE_DIR = __dirname;
const cache = new Map<string, string>();

/**
 * Loads a template body from disk.
 *
 * A registered type whose file is missing causes its messages to be abandoned
 * rather than delivered empty (FR-013). A foreign key cannot express that -
 * the file may legitimately be absent mid-deployment - so it is a check with a
 * test behind it.
 */
export function loadTemplate(type: MessageType): string {
  const cached = cache.get(type.code);
  if (cached !== undefined) return cached;

  const path = join(TEMPLATE_DIR, type.templateFile);
  let body: string;
  try {
    body = readFileSync(path, 'utf8');
  } catch {
    throw new MissingTemplateError(type.code, type.templateFile);
  }
  if (body.trim().length === 0) throw new MissingTemplateError(type.code, type.templateFile);

  cache.set(type.code, body);
  return body;
}

/** Test-only: clears the cache so a template can be swapped mid-suite. */
export function clearTemplateCache(): void {
  cache.clear();
}
