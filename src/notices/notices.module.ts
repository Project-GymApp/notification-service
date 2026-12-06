import { Module } from '@nestjs/common';
import { MessagingModule } from '../messaging/messaging.module';
import { Broker } from '../messaging/broker';
import { AmqpNoticeTransport } from './amqp-notice.transport';
import { NoticePublisher } from './notice.publisher';

/** notification.message.delivered | abandoned, onto the platform broker (FR-045 to FR-048). */
@Module({
  imports: [MessagingModule],
  providers: [
    {
      provide: NoticePublisher,
      useFactory: (broker: Broker) => new NoticePublisher(new AmqpNoticeTransport(broker)),
      inject: [Broker],
    },
  ],
  exports: [NoticePublisher],
})
export class NoticesModule {}
