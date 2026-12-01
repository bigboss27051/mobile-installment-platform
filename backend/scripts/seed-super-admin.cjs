/**
 * Ops-only: create a SUPER_ADMIN user (tenantId null).
 * Plain Node (no ts-node) — shipped in the API image at /app/scripts/.
 *
 * Local (backend/):
 *   SUPER_ADMIN_EMAIL=ops@example.com SUPER_ADMIN_PASSWORD='…' \
 *   SUPER_ADMIN_FULL_NAME='Platform Ops' node scripts/seed-super-admin.cjs
 *
 * Staging Droplet (after rebuild):
 *   docker compose --env-file .env.staging -f docker-compose.staging.yml exec \
 *     -e SUPER_ADMIN_EMAIL='…' -e SUPER_ADMIN_PASSWORD='…' \
 *     -e SUPER_ADMIN_FULL_NAME='Platform Ops' \
 *     api node /app/scripts/seed-super-admin.cjs
 */
const { PrismaClient, PlatformRole, UserStatus } = require('@prisma/client');
const bcrypt = require('bcrypt');

async function main() {
  const email = (process.env.SUPER_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD ?? '';
  const fullName = (
    process.env.SUPER_ADMIN_FULL_NAME ?? 'Platform Super Admin'
  ).trim();

  if (!email || password.length < 12) {
    throw new Error(
      'Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD (min 12 chars).',
    );
  }

  const prisma = new PrismaClient();
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      if (existing.role !== PlatformRole.SUPER_ADMIN || existing.tenantId) {
        throw new Error(
          `User ${email} exists but is not a null-tenant SUPER_ADMIN.`,
        );
      }
      await prisma.user.update({
        where: { id: existing.id },
        data: {
          passwordHash,
          fullName,
          status: UserStatus.ACTIVE,
        },
      });
      console.log(`Updated SUPER_ADMIN ${email}`);
      return;
    }

    await prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName,
        role: PlatformRole.SUPER_ADMIN,
        tenantId: null,
        status: UserStatus.ACTIVE,
      },
    });
    console.log(`Created SUPER_ADMIN ${email}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
