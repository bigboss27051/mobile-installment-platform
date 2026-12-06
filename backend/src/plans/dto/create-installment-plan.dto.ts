import { Type } from 'class-transformer';
import { InterestMethod } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
} from 'class-validator';

export class CreateInstallmentPlanDto {
  @IsString()
  @MinLength(1)
  code!: string;

  @IsString()
  @MinLength(1)
  name!: string;

  @IsEnum(InterestMethod)
  interestMethod!: InterestMethod;

  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  annualRate!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(36)
  termMonths!: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
