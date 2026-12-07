import { IsOptional, IsString, MinLength } from 'class-validator';

export class RequestSalesWithdrawDto {
  @IsString()
  @MinLength(1)
  amountThb!: string;
}

export class SettleSalesWithdrawDto {
  @IsOptional()
  @IsString()
  paymentRef?: string;

  @IsOptional()
  @IsString()
  saNote?: string;
}
