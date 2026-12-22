import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MessageType } from './interfaces/message-type.interface';
import { MissingTemplateError } from './missing-template.error';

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
  CLIENT_ACTIVATION: {
    code: 'CLIENT_ACTIVATION',
    carriesCapability: true,
    requiredVariables: ['gymName', 'gymSlug', 'clientDisplayName'],
    subject: 'Tu acceso a {{gymName}}',
    templateFile: 'client-activation.html',
  },
  CLIENT_PROFILE_ADDED: {
    code: 'CLIENT_PROFILE_ADDED',
    carriesCapability: false,
    requiredVariables: ['gymName', 'gymSlug', 'clientDisplayName'],
    subject: 'Ya puedes entrar como cliente en {{gymName}}',
    templateFile: 'client-profile-added.html',
  },
  EMAIL_CHANGE_CONFIRMATION: {
    code: 'EMAIL_CHANGE_CONFIRMATION',
    carriesCapability: true,
    requiredVariables: ['gymName', 'gymSlug'],
    subject: 'Confirma tu nuevo correo en {{gymName}}',
    templateFile: 'email-change-confirmation.html',
    actionPath: '/g/{slug}/confirm-email?c={token}',
  },
  EMAIL_CHANGE_NOTICE: {
    code: 'EMAIL_CHANGE_NOTICE',
    carriesCapability: false,
    requiredVariables: ['gymName'],
    subject: 'Se pidió cambiar tu correo en {{gymName}}',
    templateFile: 'email-change-notice.html',
  },
  REGISTRATION_CONFIRMATION: {
    code: 'REGISTRATION_CONFIRMATION',
    carriesCapability: true,
    requiredVariables: ['gymName', 'gymSlug', 'firstName'],
    subject: 'Confirma tu registro en {{gymName}}',
    templateFile: 'registration-confirmation.html',
    actionPath: '/g/{slug}/confirm-registration#c={token}',
  },
  REGISTRATION_ALREADY_CLIENT: {
    code: 'REGISTRATION_ALREADY_CLIENT',
    carriesCapability: true,
    requiredVariables: ['gymName', 'gymSlug'],
    subject: 'Ya tienes una ficha en {{gymName}}',
    templateFile: 'registration-already-client.html',
    actionPath: '/g/{slug}/confirm-registration#c={token}',
  },
  REGISTRATION_CONTACT_GYM: {
    code: 'REGISTRATION_CONTACT_GYM',
    carriesCapability: false,
    requiredVariables: ['gymName'],
    subject: 'Sobre tu registro en {{gymName}}',
    templateFile: 'registration-contact-gym.html',
  },
  SESSION_CANCELLED: {
    code: 'SESSION_CANCELLED',
    carriesCapability: false,
    requiredVariables: ['gymName', 'clientDisplayName', 'activityName', 'branchName', 'localDate', 'startTime'],
    subject: 'Se canceló tu clase de {{activityName}} en {{gymName}}',
    templateFile: 'session-cancelled.html',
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
  OPERATOR_INVITATION: {
    code: 'OPERATOR_INVITATION',
    carriesCapability: true,
    requiredVariables: ['operatorName'],
    subject: 'Configura tu acceso a la consola de Virtue',
    templateFile: 'operator-invitation.html',
    tenantless: true,
    console: true,
    actionPath: '/acceso?c={token}',
  },
  OPERATOR_RECOVERY: {
    code: 'OPERATOR_RECOVERY',
    carriesCapability: true,
    requiredVariables: ['operatorName'],
    subject: 'Restablece tu contraseña de la consola de Virtue',
    templateFile: 'operator-recovery.html',
    tenantless: true,
    console: true,
    actionPath: '/recuperar/nueva?c={token}',
  },
  OPERATOR_PASSWORD_CHANGED: {
    code: 'OPERATOR_PASSWORD_CHANGED',
    carriesCapability: false,
    requiredVariables: ['operatorName'],
    subject: 'Tu contraseña de la consola de Virtue ha cambiado',
    templateFile: 'operator-password-changed.html',
    tenantless: true,
    console: true,
  },
});

export function lookup(code: string): MessageType | undefined {
  return Object.prototype.hasOwnProperty.call(CATALOGUE, code) ? CATALOGUE[code] : undefined;
}

const TEMPLATE_DIR = __dirname;
const cache = new Map<string, string>();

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
