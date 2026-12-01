import { IsString, IsUUID, MinLength } from 'class-validator';

export class OpenSupportSessionDto {
  @IsUUID()
  tenantId!: string;

  @IsString()
  @MinLength(1)
  reason!: string;
}
