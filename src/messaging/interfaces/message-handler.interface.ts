import type { Channel, ConsumeMessage } from 'amqplib';

export type MessageHandler = (msg: ConsumeMessage, channel: Channel) => Promise<void>;
