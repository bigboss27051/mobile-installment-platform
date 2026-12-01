import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { MdmCreditWalletService } from './mdm-credit-wallet.service';

@Module({
  imports: [PrismaModule],
  providers: [MdmCreditWalletService],
  controllers: [],
  exports: [MdmCreditWalletService],
})
export class MdmCreditsModule {}
