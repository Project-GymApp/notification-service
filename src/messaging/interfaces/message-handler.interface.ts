import type { Channel, ConsumeMessage } from 'amqplib';

/** Handles one consumed message on the channel it arrived on. */
export type MessageHandler = (msg: ConsumeMessage, channel: Channel) => Promise<void>;
