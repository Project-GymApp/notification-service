import { Type } from 'class-transformer';
import { IsDefined, IsInt, IsObject, IsPositive, IsString, IsUUID, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { SendPayloadDto } from './send-payload.dto';

/** A request to send one message, as published on the platform broker. */
export class SendEnvelopeDto {
  @IsString() @MinLength(1) eventId!: string;
  @IsString() @MinLength(1) eventType!: string;
  @ValidateIf((o: SendEnvelopeDto) => o.eventVersion !== undefined) @IsInt() @IsPositive() eventVersion?: number;
  // The key is required; null is allowed here and then only for a pre-tenant type.
  @ValidateIf((o: SendEnvelopeDto) => o.tenantId !== null) @IsUUID('loose') tenantId!: string | null;
  @IsString() @MinLength(1) occurredAt!: string;
  @IsDefined() @IsObject() @ValidateNested() @Type(() => SendPayloadDto) payload!: SendPayloadDto;
}
