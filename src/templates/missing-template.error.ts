export class MissingTemplateError extends Error {
  constructor(
    readonly code: string,
    readonly file: string,
  ) {
    super(`message type ${code} has no content at ${file}`);
    this.name = 'MissingTemplateError';
  }
}
