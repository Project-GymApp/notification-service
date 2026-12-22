import { loadTemplate } from './catalogue';
import { type MessageType } from './interfaces/message-type.interface';
import type { RenderedMessage } from './interfaces/rendered-message.interface';

const PLACEHOLDER = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g;

export function render(
  type: MessageType,
  variables: Readonly<Record<string, string>>,
): RenderedMessage {
  const body = loadTemplate(type);

  const html = substitute(body, variables, escapeHtml);
  const subject = substitute(type.subject, variables, stripControl);
  const text = htmlToText(html);

  return { subject, html, text };
}

function substitute(
  template: string,
  variables: Readonly<Record<string, string>>,
  encode: (raw: string) => string,
): string {
  return template.replace(PLACEHOLDER, (whole, name: string) => {
    const value = variables[name];
    if (value === undefined) return whole;
    return encode(value);
  });
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripControl(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<a\s[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '$2: $1')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
