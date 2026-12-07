import { IsString, MinLength } from 'class-validator';

export class ClaimSalesAttributionDto {
  @IsString()
  @MinLength(1)
  inviteCode!: string;
}
