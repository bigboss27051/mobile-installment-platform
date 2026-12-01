import { Type } from 'class-transformer';
import { IsInt, IsString, MaxLength, MinLength } from 'class-validator';

export class AdjustMdmCreditsDto {
  @Type(() => Number)
  @IsInt()
  delta!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}
