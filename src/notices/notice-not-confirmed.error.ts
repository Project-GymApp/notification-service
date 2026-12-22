export class NoticeNotConfirmed extends Error {
  constructor(readonly eventType: string) {
    super(`${eventType} notice not confirmed by the broker`);
    this.name = 'NoticeNotConfirmed';
  }
}
