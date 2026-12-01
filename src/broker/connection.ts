import amqplib, { type Channel, type ChannelModel, type ConfirmChannel, type ConsumeMessage } from 'amqplib';
import { declareTopology } from './topology';
import { Logger } from '../observability/logging';

export interface BrokerOptions {
  readonly url: string;
  readonly retryDelaysMs: number[];
  readonly prefetch?: number;
  /** Delay between reconnection attempts. Short, because the broker is local. */
  readonly reconnectDelayMs?: number;
}

export type MessageHandler = (msg: ConsumeMessage, channel: Channel) => Promise<void>;

/**
 * Owns the connection and channel, and keeps them alive.
 *
 * The service MUST start and report healthy with the broker unreachable
 * (FR-054, SC-019), so `start()` never throws on a failed connection - it
 * schedules a retry and returns. Health is not tied to broker reachability;
 * an orchestrator must not stop routing to a service that is working.
 */
export class Broker {
  private connection?: ChannelModel;
  /** A confirm channel: every publish is acknowledged by the broker, or refused. */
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

  /** Never throws. A broker that is down is a retry, not a startup failure. */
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

      // A dropped connection must not kill the process. Reconnect and resume.
      this.connection.on('close', () => this.handleDrop('connection closed'));
      this.connection.on('error', () => undefined); // 'close' always follows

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
    // Node must not be held open by the retry timer alone.
    this.reconnectTimer.unref?.();
  }

  /** Registers the handler and begins consuming once connected. */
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
        if (!msg) return; // consumer cancelled by the broker
        void handler(msg, channel);
      },
      // Manual acknowledgement. The broker keeps the message until we settle,
      // which is what makes a crash mid-delivery safe (contracts/delivery.md).
      { noAck: false },
    );
    this.consumerTag = consumerTag;
  }

  /**
   * Stops delivery without closing the connection.
   *
   * This is what the circuit breaker uses: messages stay queued at the broker,
   * which is where a backlog belongs, rather than being consumed and dropped
   * (FR-028a).
   */
  async pauseConsuming(): Promise<void> {
    const tag = this.consumerTag;
    if (!this.channel || !tag) return;
    // Claim the tag before awaiting, so two concurrent callers cannot both
    // cancel it - a second cancel on a dead tag closes the channel.
    this.consumerTag = undefined;
    try {
      await this.channel.cancel(tag);
      this.log.warn('consumption paused');
    } catch {
      // Channel already gone; nothing is being delivered either way.
    }
  }

  async resume(): Promise<void> {
    await this.resumeConsuming();
  }

  get isConsuming(): boolean {
    return this.consumerTag !== undefined;
  }

  /**
   * True once the broker has CONFIRMED it holds the message; false when it
   * refused it, the channel closed first, or there is no connection.
   *
   * The consumer acknowledges what it consumed only after this resolves true,
   * so a message the broker never took - a notice, a retry copy - cannot be
   * lost: the original is redelivered instead (FR-047).
   */
  publish(exchange: string, routingKey: string, body: unknown, options: Record<string, unknown> = {}): Promise<boolean> {
    const channel = this.channel;
    if (!channel) return Promise.resolve(false);
    return new Promise((resolve) => {
      try {
        channel.publish(exchange, routingKey, Buffer.from(JSON.stringify(body)), { persistent: true, ...options }, (err) =>
          resolve(!err),
        );
      } catch {
        resolve(false); // channel already closed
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
      // Closing a broken connection is not an error worth reporting.
    }
    this.channel = undefined;
    this.connection = undefined;
    this.consumerTag = undefined;
  }
}

/** Error codes are safe to log; messages may interpolate connection details. */
function errorCode(err: unknown): string {
  return (err as { code?: string })?.code ?? 'unknown';
}
