/** A message ready to send: subject, HTML and plain text. */
export interface RenderedMessage {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}
