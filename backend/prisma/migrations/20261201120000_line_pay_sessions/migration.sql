-- CreateTable
CREATE TABLE "line_pay_sessions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "line_user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "preferred_contract_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "line_pay_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "line_pay_sessions_token_hash_key" ON "line_pay_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "line_pay_sessions_tenant_id_customer_id_idx" ON "line_pay_sessions"("tenant_id", "customer_id");

-- AddForeignKey
ALTER TABLE "line_pay_sessions" ADD CONSTRAINT "line_pay_sessions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "line_pay_sessions" ADD CONSTRAINT "line_pay_sessions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
