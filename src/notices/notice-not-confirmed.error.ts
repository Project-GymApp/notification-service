/** The broker did not confirm a notice; the consumed message is requeued, not acknowledged. */
export class NoticeNotConfirmed extends Error {
  constructor(readonly eventType: string) {
    super(`${eventType} notice not confirmed by the broker`);
    this.name = 'NoticeNotConfirmed';
  }
}
