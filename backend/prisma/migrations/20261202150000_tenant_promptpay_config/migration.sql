-- CreateEnum
CREATE TYPE "PromptPayAccountStatus" AS ENUM ('DISCONNECTED', 'CONNECTED');

-- CreateTable
CREATE TABLE "tenant_promptpay_configs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "mobile" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "status" "PromptPayAccountStatus" NOT NULL DEFAULT 'DISCONNECTED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_promptpay_configs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenant_promptpay_configs_tenant_id_key" ON "tenant_promptpay_configs"("tenant_id");

-- AddForeignKey
ALTER TABLE "tenant_promptpay_configs" ADD CONSTRAINT "tenant_promptpay_configs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
