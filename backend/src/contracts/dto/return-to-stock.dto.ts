import { IsEnum, IsString, MinLength } from 'class-validator';
import { ContractCloseReasonKind } from '@prisma/client';

export class ReturnToStockDto {
  @IsEnum(ContractCloseReasonKind)
  reasonKind!: ContractCloseReasonKind;

  @IsString()
  @MinLength(1)
  reason!: string;
}
