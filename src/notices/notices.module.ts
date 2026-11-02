import { Module } from '@nestjs/common';
import { BrokerModule } from '../broker/broker.module';
import { Broker } from '../broker/connection';
import { AmqpNoticeTransport } from './amqp-transport';
import { NoticePublisher } from './publisher';

/** notification.message.delivered | abandoned, onto the platform broker (FR-045 to FR-048). */
@Module({
  imports: [BrokerModule],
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
