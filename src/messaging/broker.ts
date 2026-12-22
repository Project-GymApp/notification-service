import amqplib, { type ChannelModel, type ConfirmChannel } from 'amqplib';
import { declareTopology } from './topology';
import { Logger } from '../observability/logging';
import type { BrokerOptions } from './interfaces/broker-options.interface';
import type { MessageHandler } from './interfaces/message-handler.interface';

export class Broker {
  private connection?: ChannelModel;
  private channel?: ConfirmChannel;
  private consumerTag?: string;
  private handler?: MessageHandler;
  private queue?: string;
  private stopped = false;
  private reconnectTimer?: NodeJS.Timeout;

  private readonly log = new Logger('broker');

  constructor(private readonly options: BrokerOptions) {}

  get isConnected(): boolean {
    return this.channel !== undefined;
  }

  async start(): Promise<void> {
    this.stopped = false;
    await this.connect();
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    try {
      this.connection = await amqplib.connect(this.options.url);
      this.channel = await this.connection.createConfirmChannel();

      await this.channel.prefetch(this.options.prefetch ?? 10);
      await declareTopology(this.channel, this.options.retryDelaysMs);

      this.connection.on('close', () => this.handleDrop('connection closed'));
      this.connection.on('error', () => undefined);

      this.log.info('connected to broker');

      if (this.handler && this.queue) await this.resumeConsuming();
    } catch (err) {
      this.handleDrop(`connect failed: ${errorCode(err)}`);
    }
  }

  private handleDrop(reason: string): void {
    this.channel = undefined;
    this.connection = undefined;
    this.consumerTag = undefined;
    if (this.stopped) return;

    this.log.warn('broker unavailable, will retry', { detail: reason });
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => void this.connect(), this.options.reconnectDelayMs ?? 2000);
    this.reconnectTimer.unref?.();
  }

  async consume(queue: string, handler: MessageHandler): Promise<void> {
    this.queue = queue;
    this.handler = handler;
    if (this.channel) await this.resumeConsuming();
  }

  private async resumeConsuming(): Promise<void> {
    if (!this.channel || !this.queue || !this.handler || this.consumerTag) return;
    const channel = this.channel;
    const handler = this.handler;

    const { consumerTag } = await channel.consume(
      this.queue,
      (msg) => {
        if (!msg) return;
        void handler(msg, channel);
      },
      { noAck: false },
    );
    this.consumerTag = consumerTag;
  }

  async pauseConsuming(): Promise<void> {
    const tag = this.consumerTag;
    if (!this.channel || !tag) return;
    this.consumerTag = undefined;
    try {
      await this.channel.cancel(tag);
      this.log.warn('consumption paused');
    } catch {
    }
  }

  async resume(): Promise<void> {
    await this.resumeConsuming();
  }

  get isConsuming(): boolean {
    return this.consumerTag !== undefined;
  }

  publish(exchange: string, routingKey: string, body: unknown, options: Record<string, unknown> = {}): Promise<boolean> {
    const channel = this.channel;
    if (!channel) return Promise.resolve(false);
    return new Promise((resolve) => {
      try {
        channel.publish(exchange, routingKey, Buffer.from(JSON.stringify(body)), { persistent: true, ...options }, (err) =>
          resolve(!err),
        );
      } catch {
        resolve(false);
      }
    });
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    try {
      if (this.channel) await this.channel.close();
      if (this.connection) await this.connection.close();
    } catch {
    }
    this.channel = undefined;
    this.connection = undefined;
    this.consumerTag = undefined;
  }
}

function errorCode(err: unknown): string {
  return (err as { code?: string })?.code ?? 'unknown';
}
