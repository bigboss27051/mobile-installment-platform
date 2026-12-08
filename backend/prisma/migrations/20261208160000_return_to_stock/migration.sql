CREATE TYPE "ContractCloseReasonKind" AS ENUM ('PAYOFF', 'REPOSSESS');
ALTER TYPE "StockMovementType" ADD VALUE 'RETURN';

ALTER TABLE "contracts"
  ADD COLUMN "closed_at" TIMESTAMP(3),
  ADD COLUMN "close_reason_kind" "ContractCloseReasonKind",
  ADD COLUMN "close_reason" TEXT,
  ADD COLUMN "close_actor_user_id" UUID,
  ADD COLUMN "return_to_stock_idempotency_key" TEXT;

ALTER TABLE "contracts"
  ADD CONSTRAINT "contracts_close_actor_user_id_fkey"
  FOREIGN KEY ("close_actor_user_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "contracts_tenant_id_return_to_stock_idempotency_key_key"
  ON "contracts"("tenant_id", "return_to_stock_idempotency_key");
