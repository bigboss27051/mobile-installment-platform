ALTER TABLE "payment_intents" ADD COLUMN "expires_at" TIMESTAMP(3);
UPDATE "payment_intents"
SET "expires_at" = "created_at" + INTERVAL '30 minutes'
WHERE "expires_at" IS NULL;
ALTER TABLE "payment_intents" ALTER COLUMN "expires_at" SET NOT NULL;

CREATE TABLE "payment_slip_proofs" (
  "id" UUID PRIMARY KEY,
  "tenant_id" UUID NOT NULL,
  "payment_intent_id" UUID NOT NULL,
  "storage_key" TEXT NOT NULL,
  "mime_type" TEXT NOT NULL,
  "byte_size" INTEGER NOT NULL,
  "line_user_id" TEXT,
  "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_slip_proofs_payment_intent_id_key" UNIQUE ("payment_intent_id"),
  CONSTRAINT "payment_slip_proofs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payment_slip_proofs_payment_intent_id_fkey" FOREIGN KEY ("payment_intent_id") REFERENCES "payment_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "payment_slip_proofs_tenant_id_uploaded_at_idx" ON "payment_slip_proofs"("tenant_id", "uploaded_at");
