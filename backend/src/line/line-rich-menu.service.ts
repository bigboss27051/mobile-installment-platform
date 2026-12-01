import { readFileSync } from 'fs';
import { join } from 'path';
import {
  ForbiddenException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { LineChannelStatus, PlatformRole } from '@prisma/client';
import { hasPermission } from '../common/authz/permissions';
import {
  LINE_RICH_MENU,
  LineRichMenuPort,
} from '../common/notifications/line-rich-menu.port';
import { TenantContext } from '../common/tenant/tenant-context';
import { PrismaService } from '../prisma/prisma.service';
import { LineConfigService } from './line-config.service';
import { buildFixedRichMenuBody } from './line-rich-menu.template';

const DEFAULT_IMAGE_RELATIVE = join('assets', 'line', 'rich-menu-default.png');

@Injectable()
export class LineRichMenuService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(LINE_RICH_MENU) private readonly richMenu: LineRichMenuPort,
    private readonly lineConfig: LineConfigService,
  ) {}

  async publish(ctx: TenantContext) {
    this.requirePerm(ctx, 'line.config');
    const tenantId = this.requireTenantId(ctx);

    const secrets = await this.lineConfig.getDecryptedSecrets(tenantId);
    if (!secrets || secrets.status !== LineChannelStatus.CONNECTED) {
      throw new UnprocessableEntityException(
        'LINE channel must be connected before publishing a rich menu.',
      );
    }

    const existing = await this.prisma.lineChannelConfig.findUnique({
      where: { tenantId },
    });
    if (!existing || existing.status !== LineChannelStatus.CONNECTED) {
      throw new UnprocessableEntityException(
        'LINE channel must be connected before publishing a rich menu.',
      );
    }

    const previousId = existing.richMenuId;
    let createdId: string | null = null;

    try {
      const created = await this.richMenu.createRichMenu({
        accessToken: secrets.accessToken,
        body: buildFixedRichMenuBody(),
      });
      createdId = created.richMenuId;

      await this.richMenu.uploadRichMenuImage({
        accessToken: secrets.accessToken,
        richMenuId: createdId,
        image: this.loadDefaultImage(),
        contentType: 'image/png',
      });

      await this.richMenu.setDefaultRichMenu({
        accessToken: secrets.accessToken,
        richMenuId: createdId,
      });

      if (previousId && previousId !== createdId) {
        try {
          await this.richMenu.deleteRichMenu({
            accessToken: secrets.accessToken,
            richMenuId: previousId,
          });
        } catch {
          // best-effort cleanup of previous menu
        }
      }

      const publishedAt = new Date();
      const updated = await this.prisma.lineChannelConfig.update({
        where: { tenantId },
        data: {
          richMenuId: createdId,
          richMenuPublishedAt: publishedAt,
          lastError: null,
        },
      });

      return {
        richMenuPublished: Boolean(updated.richMenuId),
        richMenuPublishedAt: updated.richMenuPublishedAt,
      };
    } catch (error: unknown) {
      if (createdId) {
        try {
          await this.richMenu.deleteRichMenu({
            accessToken: secrets.accessToken,
            richMenuId: createdId,
          });
        } catch {
          // best-effort
        }
      }
      const message =
        error instanceof Error ? error.message : 'Rich menu publish failed';
      await this.lineConfig.markError(tenantId, message);
      throw error;
    }
  }

  /**
   * Best-effort delete of LINE menu before credentials are wiped on disconnect.
   */
  async cleanupBeforeDisconnect(ctx: TenantContext): Promise<void> {
    this.requirePerm(ctx, 'line.config');
    const tenantId = this.requireTenantId(ctx);
    const secrets = await this.lineConfig.getDecryptedSecrets(tenantId);
    const existing = await this.prisma.lineChannelConfig.findUnique({
      where: { tenantId },
      select: { richMenuId: true },
    });
    if (!secrets || !existing?.richMenuId) return;
    try {
      await this.richMenu.deleteRichMenu({
        accessToken: secrets.accessToken,
        richMenuId: existing.richMenuId,
      });
    } catch {
      // best-effort
    }
  }

  /** Exposed for tests via prototype override / spy. */
  loadDefaultImage(): Buffer {
    return readFileSync(join(process.cwd(), DEFAULT_IMAGE_RELATIVE));
  }

  private requireTenantId(ctx: TenantContext): string {
    if (!ctx.tenantId) {
      throw new ForbiddenException('Tenant context required.');
    }
    return ctx.tenantId;
  }

  private requirePerm(ctx: TenantContext, permission: 'line.config') {
    if (!hasPermission(ctx.role as PlatformRole | null, permission)) {
      throw new ForbiddenException(`Missing permission ${permission}.`);
    }
  }
}
