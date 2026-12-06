import { loadTemplate } from './catalogue';
import { type MessageType } from './interfaces/message-type.interface';
import type { RenderedMessage } from './interfaces/rendered-message.interface';

/**
 * Substitutes variables as TEXT, never as structure (FR-012).
 *
 * This is deliberately a small hand-written substitution rather than a
 * templating engine. Every general-purpose engine has an escape hatch for raw
 * output - Handlebars' triple-brace, EJS's `<%-` - and the one guarantee this
 * function makes is that no such hatch exists. A publisher-supplied value can
 * never add markup, a link, or a tag, however it is written.
 *
 * The spec's example is a gym name of
 * `<script>alert(1)</script> [click here](http://evil.test)`; it must arrive
 * as visible text (SC-008).
 */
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
    // An unknown placeholder is left verbatim rather than blanked. Validation
    // has already refused a message missing a required variable (FR-016), so
    // reaching here means the template references something the catalogue does
    // not declare - a bug that should be visible, not silently swallowed.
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

/** Subjects are not markup; only control characters and newlines are a risk. */
function stripControl(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    // Keep a link's target: a text-only reader has nothing else to follow. Only
    // the template writes tags - variables were escaped above - so every href
    // here is one the template chose.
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
