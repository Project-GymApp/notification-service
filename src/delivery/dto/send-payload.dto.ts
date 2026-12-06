import { IsString, MinLength, ValidateIf } from 'class-validator';
import { IsStringRecord } from '../../common/validators/is-string-record';

/** What to send and to whom. Absent optional fields may be left out, never set to null. */
export class SendPayloadDto {
  @IsString() @MinLength(1) type!: string;
  @IsString() @MinLength(3) to!: string;
  @ValidateIf((o: SendPayloadDto) => o.variables !== undefined) @IsStringRecord() variables?: Record<string, string>;
  @ValidateIf((o: SendPayloadDto) => o.capability !== undefined) @IsString() @MinLength(1) capability?: string;
  @ValidateIf((o: SendPayloadDto) => o.capabilityExpiresAt !== undefined) @IsString() @MinLength(1) capabilityExpiresAt?: string;
}
