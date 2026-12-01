import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PlatformRole,
  Prisma,
  SupportAuditAction,
  SupportSessionEndReason,
  TenantStatus,
} from '@prisma/client';
import { TenantContext } from '../common/tenant/tenant-context';
import { PrismaService } from '../prisma/prisma.service';
import { SUPPORT_SESSION_TTL_MS } from './support-session.constants';

export type SupportSessionView = {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  reason: string;
  createdAt: Date;
  expiresAt: Date;
};

@Injectable()
export class SupportSessionService {
  constructor(private readonly prisma: PrismaService) {}

  private assertSuperAdmin(ctx: TenantContext): void {
    if (ctx.role !== PlatformRole.SUPER_ADMIN) {
      throw new ForbiddenException('SUPER_ADMIN_REQUIRED');
    }
  }

  async searchTenants(
    ctx: TenantContext,
    q: string | undefined,
  ): Promise<
    {
      id: string;
      name: string;
      slug: string;
      status: TenantStatus;
      ownerEmail: string | null;
    }[]
  > {
    this.assertSuperAdmin(ctx);
    const term = (q ?? '').trim();
    const where: Prisma.TenantWhereInput = term
      ? {
          OR: [
            { name: { contains: term, mode: 'insensitive' } },
            { slug: { contains: term, mode: 'insensitive' } },
            {
              users: {
                some: {
                  role: PlatformRole.MERCHANT_OWNER,
                  email: { contains: term, mode: 'insensitive' },
                },
              },
            },
          ],
        }
      : {};

    const rows = await this.prisma.tenant.findMany({
      where,
      orderBy: { name: 'asc' },
      take: 50,
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        users: {
          where: { role: PlatformRole.MERCHANT_OWNER },
          select: { email: true },
          take: 1,
        },
      },
    });

    return rows.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      status: t.status,
      ownerEmail: t.users[0]?.email ?? null,
    }));
  }

  async openSession(
    ctx: TenantContext,
    tenantId: string,
    reason: string,
  ): Promise<SupportSessionView> {
    this.assertSuperAdmin(ctx);
    const trimmed = reason.trim();
    if (!trimmed) {
      throw new BadRequestException('REASON_REQUIRED');
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, slug: true },
    });
    if (!tenant) {
      throw new NotFoundException('TENANT_NOT_FOUND');
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + SUPPORT_SESSION_TTL_MS);

    const session = await this.prisma.$transaction(async (tx) => {
      const open = await tx.supportSession.findMany({
        where: { actorUserId: ctx.userId, endedAt: null },
      });
      for (const prev of open) {
        const endReason =
          prev.expiresAt <= now
            ? SupportSessionEndReason.EXPIRED
            : SupportSessionEndReason.REPLACED;
        await tx.supportSession.update({
          where: { id: prev.id },
          data: { endedAt: now, endReason },
        });
        await tx.supportAuditEvent.create({
          data: {
            tenantId: prev.tenantId,
            actorUserId: ctx.userId,
            supportSessionId: prev.id,
            action:
              endReason === SupportSessionEndReason.EXPIRED
                ? SupportAuditAction.SUPPORT_SESSION_EXPIRE
                : SupportAuditAction.SUPPORT_SESSION_REPLACE,
            reason: trimmed,
          },
        });
      }

      const created = await tx.supportSession.create({
        data: {
          tenantId: tenant.id,
          actorUserId: ctx.userId,
          reason: trimmed,
          expiresAt,
        },
      });
      await tx.supportAuditEvent.create({
        data: {
          tenantId: tenant.id,
          actorUserId: ctx.userId,
          supportSessionId: created.id,
          action: SupportAuditAction.SUPPORT_SESSION_OPEN,
          reason: trimmed,
        },
      });
      return created;
    });

    return {
      id: session.id,
      tenantId: tenant.id,
      tenantName: tenant.name,
      tenantSlug: tenant.slug,
      reason: session.reason,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
    };
  }

  async endSession(ctx: TenantContext, sessionId: string): Promise<void> {
    this.assertSuperAdmin(ctx);
    const session = await this.prisma.supportSession.findUnique({
      where: { id: sessionId },
    });
    if (!session || session.actorUserId !== ctx.userId) {
      throw new NotFoundException('SUPPORT_SESSION_NOT_FOUND');
    }
    if (session.endedAt) {
      return;
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.supportSession.update({
        where: { id: session.id },
        data: {
          endedAt: now,
          endReason: SupportSessionEndReason.ENDED,
        },
      });
      await tx.supportAuditEvent.create({
        data: {
          tenantId: session.tenantId,
          actorUserId: ctx.userId,
          supportSessionId: session.id,
          action: SupportAuditAction.SUPPORT_SESSION_END,
          reason: session.reason,
        },
      });
    });
  }

  async getActive(ctx: TenantContext): Promise<SupportSessionView | null> {
    this.assertSuperAdmin(ctx);
    const session = await this.prisma.supportSession.findFirst({
      where: { actorUserId: ctx.userId, endedAt: null },
      include: { tenant: { select: { name: true, slug: true } } },
      orderBy: { createdAt: 'desc' },
    });
    if (!session) {
      return null;
    }
    const now = new Date();
    if (session.expiresAt <= now) {
      await this.prisma.$transaction(async (tx) => {
        await tx.supportSession.update({
          where: { id: session.id },
          data: {
            endedAt: now,
            endReason: SupportSessionEndReason.EXPIRED,
          },
        });
        await tx.supportAuditEvent.create({
          data: {
            tenantId: session.tenantId,
            actorUserId: ctx.userId,
            supportSessionId: session.id,
            action: SupportAuditAction.SUPPORT_SESSION_EXPIRE,
            reason: session.reason,
          },
        });
      });
      return null;
    }
    return {
      id: session.id,
      tenantId: session.tenantId,
      tenantName: session.tenant.name,
      tenantSlug: session.tenant.slug,
      reason: session.reason,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
    };
  }

  /**
   * Validates an open session for the actor and returns acting tenant id.
   * Expires the row if past TTL.
   */
  async resolveActingTenant(
    actorUserId: string,
    sessionId: string,
  ): Promise<{ tenantId: string; supportSessionId: string }> {
    const session = await this.prisma.supportSession.findUnique({
      where: { id: sessionId },
    });
    if (!session || session.actorUserId !== actorUserId) {
      throw new ForbiddenException('SUPPORT_SESSION_INVALID');
    }
    if (session.endedAt) {
      throw new ForbiddenException('SUPPORT_SESSION_ENDED');
    }
    const now = new Date();
    if (session.expiresAt <= now) {
      await this.prisma.$transaction(async (tx) => {
        await tx.supportSession.update({
          where: { id: session.id },
          data: {
            endedAt: now,
            endReason: SupportSessionEndReason.EXPIRED,
          },
        });
        await tx.supportAuditEvent.create({
          data: {
            tenantId: session.tenantId,
            actorUserId,
            supportSessionId: session.id,
            action: SupportAuditAction.SUPPORT_SESSION_EXPIRE,
            reason: session.reason,
          },
        });
      });
      throw new ForbiddenException('SUPPORT_SESSION_EXPIRED');
    }
    return { tenantId: session.tenantId, supportSessionId: session.id };
  }

  assertSessionTenantMatch(ctx: TenantContext, pathTenantId: string): void {
    if (ctx.role !== PlatformRole.SUPER_ADMIN) {
      return;
    }
    if (!ctx.supportSessionId || ctx.tenantId !== pathTenantId) {
      throw new ForbiddenException('SUPPORT_SESSION_TENANT_MISMATCH');
    }
  }
}
