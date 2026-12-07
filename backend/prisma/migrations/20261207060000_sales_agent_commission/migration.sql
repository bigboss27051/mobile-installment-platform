-- CreateEnum
CREATE TYPE "SalesAgentApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SalesAttributionBoundVia" AS ENUM ('REGISTER_REF', 'OWNER_CLAIM', 'SA_ASSIGN');

-- CreateEnum
CREATE TYPE "SalesCommissionSourceType" AS ENUM ('PURCHASE', 'BACKFILL');

-- CreateEnum
CREATE TYPE "SalesWithdrawStatus" AS ENUM ('PENDING', 'PAID', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SalesBackfillStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SalesAuditAction" AS ENUM (
  'AGENT_REGISTER',
  'AGENT_APPROVE',
  'AGENT_REJECT',
  'AGENT_SUSPEND',
  'AGENT_UNSUSPEND',
  'AGENT_RATE_CHANGE',
  'INVITE_ROTATE',
  'ATTRIBUTION_BIND',
  'ATTRIBUTION_UNBIND',
  'COMMISSION_ACCRUE',
  'WITHDRAW_REQUEST',
  'WITHDRAW_CANCEL',
  'WITHDRAW_PAID',
  'WITHDRAW_REJECT',
  'BACKFILL_REQUEST',
  'BACKFILL_APPROVE',
  'BACKFILL_REJECT'
);

-- AlterEnum
ALTER TYPE "PlatformRole" ADD VALUE 'SALES_AGENT';

-- CreateTable
CREATE TABLE "sales_agent_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "agent_number" TEXT NOT NULL,
    "application_status" "SalesAgentApplicationStatus" NOT NULL,
    "commission_rate_percent" DECIMAL(5,2),
    "invite_code" TEXT,
    "suspended_at" TIMESTAMP(3),
    "approved_at" TIMESTAMP(3),
    "rejected_at" TIMESTAMP(3),
    "rejection_reason" TEXT,
    "bank_name" TEXT,
    "bank_account_number" TEXT,
    "bank_account_name" TEXT,
    "available_thb" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "pending_withdraw_thb" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_agent_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_sales_attributions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sales_agent_user_id" UUID NOT NULL,
    "bound_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "bound_via" "SalesAttributionBoundVia" NOT NULL,
    "invite_code_used" TEXT,
    "unbound_at" TIMESTAMP(3),
    "unbound_reason" TEXT,

    CONSTRAINT "tenant_sales_attributions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_commission_entries" (
    "id" UUID NOT NULL,
    "sales_agent_user_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "source_type" "SalesCommissionSourceType" NOT NULL,
    "mdm_credit_purchase_id" UUID NOT NULL,
    "purchase_price_thb" DECIMAL(18,2) NOT NULL,
    "rate_percent" DECIMAL(5,2) NOT NULL,
    "commission_thb" DECIMAL(18,2) NOT NULL,
    "backfill_request_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_commission_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_withdraw_requests" (
    "id" UUID NOT NULL,
    "request_number" TEXT NOT NULL,
    "sales_agent_user_id" UUID NOT NULL,
    "amount_thb" DECIMAL(18,2) NOT NULL,
    "status" "SalesWithdrawStatus" NOT NULL DEFAULT 'PENDING',
    "bank_name" TEXT NOT NULL,
    "bank_account_number" TEXT NOT NULL,
    "bank_account_name" TEXT NOT NULL,
    "sa_note" TEXT,
    "payment_ref" TEXT,
    "resolved_by_user_id" UUID,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_withdraw_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_commission_backfill_requests" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sales_agent_user_id" UUID NOT NULL,
    "status" "SalesBackfillStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by_user_id" UUID NOT NULL,
    "resolved_by_user_id" UUID,
    "resolved_at" TIMESTAMP(3),
    "reject_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_commission_backfill_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_audit_events" (
    "id" UUID NOT NULL,
    "action" "SalesAuditAction" NOT NULL,
    "actor_user_id" UUID,
    "sales_agent_user_id" UUID,
    "tenant_id" UUID,
    "metadata_json" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_agent_profiles_user_id_key" ON "sales_agent_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_agent_profiles_agent_number_key" ON "sales_agent_profiles"("agent_number");

-- CreateIndex
CREATE UNIQUE INDEX "sales_agent_profiles_invite_code_key" ON "sales_agent_profiles"("invite_code");

-- CreateIndex
CREATE INDEX "tenant_sales_attributions_sales_agent_user_id_idx" ON "tenant_sales_attributions"("sales_agent_user_id");

-- CreateIndex
CREATE INDEX "tenant_sales_attributions_tenant_id_unbound_at_idx" ON "tenant_sales_attributions"("tenant_id", "unbound_at");

-- One active attribution per tenant (D-099)
CREATE UNIQUE INDEX "tenant_sales_attributions_active_tenant_uidx"
  ON "tenant_sales_attributions" ("tenant_id")
  WHERE "unbound_at" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX "sales_commission_entries_mdm_credit_purchase_id_key" ON "sales_commission_entries"("mdm_credit_purchase_id");

-- CreateIndex
CREATE INDEX "sales_commission_entries_sales_agent_user_id_created_at_idx" ON "sales_commission_entries"("sales_agent_user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "sales_withdraw_requests_request_number_key" ON "sales_withdraw_requests"("request_number");

-- CreateIndex
CREATE INDEX "sales_withdraw_requests_sales_agent_user_id_status_idx" ON "sales_withdraw_requests"("sales_agent_user_id", "status");

-- CreateIndex
CREATE INDEX "sales_commission_backfill_requests_status_created_at_idx" ON "sales_commission_backfill_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "sales_audit_events_sales_agent_user_id_created_at_idx" ON "sales_audit_events"("sales_agent_user_id", "created_at");

-- CreateIndex
CREATE INDEX "sales_audit_events_tenant_id_created_at_idx" ON "sales_audit_events"("tenant_id", "created_at");

-- AddForeignKey
ALTER TABLE "sales_agent_profiles" ADD CONSTRAINT "sales_agent_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_sales_attributions" ADD CONSTRAINT "tenant_sales_attributions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_sales_attributions" ADD CONSTRAINT "tenant_sales_attributions_sales_agent_user_id_fkey" FOREIGN KEY ("sales_agent_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_entries" ADD CONSTRAINT "sales_commission_entries_sales_agent_user_id_fkey" FOREIGN KEY ("sales_agent_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_entries" ADD CONSTRAINT "sales_commission_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_entries" ADD CONSTRAINT "sales_commission_entries_mdm_credit_purchase_id_fkey" FOREIGN KEY ("mdm_credit_purchase_id") REFERENCES "mdm_credit_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_entries" ADD CONSTRAINT "sales_commission_entries_backfill_request_id_fkey" FOREIGN KEY ("backfill_request_id") REFERENCES "sales_commission_backfill_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_withdraw_requests" ADD CONSTRAINT "sales_withdraw_requests_sales_agent_user_id_fkey" FOREIGN KEY ("sales_agent_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_withdraw_requests" ADD CONSTRAINT "sales_withdraw_requests_resolved_by_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_backfill_requests" ADD CONSTRAINT "sales_commission_backfill_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_backfill_requests" ADD CONSTRAINT "sales_commission_backfill_requests_sales_agent_user_id_fkey" FOREIGN KEY ("sales_agent_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_backfill_requests" ADD CONSTRAINT "sales_commission_backfill_requests_requested_by_user_id_fkey" FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_backfill_requests" ADD CONSTRAINT "sales_commission_backfill_requests_resolved_by_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
