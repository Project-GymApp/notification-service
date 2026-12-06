/** A registered message type whose template file is missing or empty. */
export class MissingTemplateError extends Error {
  constructor(
    readonly code: string,
    readonly file: string,
  ) {
    super(`message type ${code} has no content at ${file}`);
    this.name = 'MissingTemplateError';
  }
}
