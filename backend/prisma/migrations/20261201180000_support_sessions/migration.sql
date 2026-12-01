-- CreateEnum
CREATE TYPE "SupportSessionEndReason" AS ENUM ('ENDED', 'EXPIRED', 'REPLACED');

-- CreateEnum
CREATE TYPE "SupportAuditAction" AS ENUM (
  'SUPPORT_SESSION_OPEN',
  'SUPPORT_SESSION_END',
  'SUPPORT_SESSION_EXPIRE',
  'SUPPORT_SESSION_REPLACE'
);

-- CreateTable
CREATE TABLE "support_sessions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "end_reason" "SupportSessionEndReason",

    CONSTRAINT "support_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_audit_events" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "actor_user_id" UUID NOT NULL,
    "support_session_id" UUID,
    "action" "SupportAuditAction" NOT NULL,
    "reason" TEXT,
    "metadata_json" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "support_sessions_actor_user_id_ended_at_idx" ON "support_sessions"("actor_user_id", "ended_at");

-- CreateIndex
CREATE INDEX "support_sessions_tenant_id_idx" ON "support_sessions"("tenant_id");

-- CreateIndex
CREATE INDEX "support_audit_events_actor_user_id_created_at_idx" ON "support_audit_events"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "support_audit_events_tenant_id_created_at_idx" ON "support_audit_events"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "support_audit_events_support_session_id_idx" ON "support_audit_events"("support_session_id");

-- AddForeignKey
ALTER TABLE "support_sessions" ADD CONSTRAINT "support_sessions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_sessions" ADD CONSTRAINT "support_sessions_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_audit_events" ADD CONSTRAINT "support_audit_events_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_audit_events" ADD CONSTRAINT "support_audit_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
