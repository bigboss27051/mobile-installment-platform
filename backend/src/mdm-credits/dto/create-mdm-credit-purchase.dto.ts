import { IsUUID } from 'class-validator';

export class CreateMdmCreditPurchaseDto {
  @IsUUID()
  packageId!: string;
}
