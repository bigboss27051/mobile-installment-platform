import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';

export class ApproveSalesAgentDto {
  @IsString()
  @MinLength(1)
  ratePercent!: string;
}

export class RejectSalesAgentDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

export class SetSalesAgentRateDto {
  @IsString()
  @MinLength(1)
  ratePercent!: string;
}

export class CreateSalesAgentDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsString()
  @MinLength(2)
  fullName!: string;

  @IsString()
  @MinLength(1)
  ratePercent!: string;
}
