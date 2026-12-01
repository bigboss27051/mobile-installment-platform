import { IsIn, IsUUID } from 'class-validator';

export class CreateLinePayIntentDto {
  @IsUUID()
  contractId!: string;

  @IsIn(['NEXT', 'OUTSTANDING'])
  amountChoice!: 'NEXT' | 'OUTSTANDING';
}
