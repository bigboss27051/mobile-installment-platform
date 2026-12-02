import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

export class UpsertPaymentAccountDto {
  @IsString()
  @Matches(/^0[0-9]{9}$/, { message: 'INVALID_PROMPTPAY_MOBILE' })
  mobile!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  displayName!: string;
}
