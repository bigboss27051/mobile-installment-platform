-- Prepaid MDM credit packs (D-089): catalog, wallet, purchases, money journal.

CREATE TYPE "MdmCreditPurchaseStatus" AS ENUM ('CREATED', 'AWAITING_PROVIDER', 'SUCCEEDED', 'EXPIRED', 'CANCELLED');
CREATE TYPE "MdmCreditWalletTxnType" AS ENUM ('PURCHASE_GRANT', 'RESERVE', 'COMMIT', 'RELEASE', 'ADJUST');

CREATE TABLE "mdm_credit_packages" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_th" TEXT NOT NULL,
    "base_credits" INTEGER NOT NULL,
    "bonus_percent" INTEGER NOT NULL,
    "total_credits" INTEGER NOT NULL,
    "price_thb" DECIMAL(18,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mdm_credit_packages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mdm_credit_packages_code_key" ON "mdm_credit_packages"("code");

CREATE TABLE "tenant_mdm_credit_wallets" (
    "tenant_id" UUID NOT NULL,
    "available_credits" INTEGER NOT NULL DEFAULT 0,
    "reserved_credits" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_mdm_credit_wallets_pkey" PRIMARY KEY ("tenant_id")
);

CREATE TABLE "mdm_credit_purchases" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "package_id" UUID,
    "package_code" TEXT NOT NULL,
    "package_name_th" TEXT NOT NULL,
    "base_credits" INTEGER NOT NULL,
    "bonus_percent" INTEGER NOT NULL,
    "total_credits" INTEGER NOT NULL,
    "price_thb" DECIMAL(18,2) NOT NULL,
    "status" "MdmCreditPurchaseStatus" NOT NULL DEFAULT 'CREATED',
    "idempotency_key" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_ref" TEXT,
    "qr_payload_json" JSONB,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "provider_event_id" TEXT,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mdm_credit_purchases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mdm_credit_purchases_provider_event_id_key" ON "mdm_credit_purchases"("provider_event_id");
CREATE UNIQUE INDEX "mdm_credit_purchases_tenant_id_idempotency_key_key" ON "mdm_credit_purchases"("tenant_id", "idempotency_key");
CREATE INDEX "mdm_credit_purchases_tenant_id_status_idx" ON "mdm_credit_purchases"("tenant_id", "status");
CREATE INDEX "mdm_credit_purchases_provider_ref_idx" ON "mdm_credit_purchases"("provider_ref");

CREATE TABLE "mdm_credit_wallet_txns" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "type" "MdmCreditWalletTxnType" NOT NULL,
    "available_delta" INTEGER NOT NULL,
    "reserved_delta" INTEGER NOT NULL,
    "available_after" INTEGER NOT NULL,
    "reserved_after" INTEGER NOT NULL,
    "reason" TEXT,
    "display_ref" TEXT,
    "purchase_id" UUID,
    "enrollment_session_id" UUID,
    "device_id" UUID,
    "contract_id" UUID,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mdm_credit_wallet_txns_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mdm_credit_wallet_txns_enrollment_session_id_type_key" ON "mdm_credit_wallet_txns"("enrollment_session_id", "type");
CREATE INDEX "mdm_credit_wallet_txns_tenant_id_created_at_idx" ON "mdm_credit_wallet_txns"("tenant_id", "created_at");

CREATE TABLE "mdm_credit_money_ledger_entries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "direction" "LedgerDirection" NOT NULL,
    "account_code" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mdm_credit_money_ledger_entries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "mdm_credit_money_ledger_entries_tenant_id_purchase_id_idx" ON "mdm_credit_money_ledger_entries"("tenant_id", "purchase_id");

ALTER TABLE "tenant_mdm_credit_wallets" ADD CONSTRAINT "tenant_mdm_credit_wallets_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "mdm_credit_purchases" ADD CONSTRAINT "mdm_credit_purchases_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mdm_credit_purchases" ADD CONSTRAINT "mdm_credit_purchases_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "mdm_credit_packages"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "mdm_credit_purchases" ADD CONSTRAINT "mdm_credit_purchases_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "mdm_credit_wallet_txns" ADD CONSTRAINT "mdm_credit_wallet_txns_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mdm_credit_wallet_txns" ADD CONSTRAINT "mdm_credit_wallet_txns_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "mdm_credit_purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "mdm_credit_wallet_txns" ADD CONSTRAINT "mdm_credit_wallet_txns_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "mdm_credit_money_ledger_entries" ADD CONSTRAINT "mdm_credit_money_ledger_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mdm_credit_money_ledger_entries" ADD CONSTRAINT "mdm_credit_money_ledger_entries_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "mdm_credit_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
