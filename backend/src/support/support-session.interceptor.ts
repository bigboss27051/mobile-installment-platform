import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PlatformRole } from '@prisma/client';
import { Observable } from 'rxjs';
import { TenantContext } from '../common/tenant/tenant-context';
import { ALLOW_SUPPORT_SESSION_KEY } from './allow-support-session.decorator';
import { SUPPORT_SESSION_HEADER } from './support-session.constants';
import { SupportSessionService } from './support-session.service';

@Injectable()
export class SupportSessionInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SupportSessionService,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const request = http.getRequest<{
      user?: TenantContext;
      headers: Record<string, string | string[] | undefined>;
    }>();
    const user = request.user;
    if (!user || user.role !== PlatformRole.SUPER_ADMIN) {
      return next.handle();
    }

    const allowSupport = this.reflector.getAllAndOverride<boolean>(
      ALLOW_SUPPORT_SESSION_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!allowSupport) {
      return next.handle();
    }

    const raw = request.headers[SUPPORT_SESSION_HEADER];
    const sessionId = Array.isArray(raw) ? raw[0] : raw;
    if (!sessionId?.trim()) {
      throw new ForbiddenException('SUPPORT_SESSION_REQUIRED');
    }

    const acting = await this.sessions.resolveActingTenant(
      user.userId,
      sessionId.trim(),
    );
    request.user = {
      ...user,
      tenantId: acting.tenantId,
      supportSessionId: acting.supportSessionId,
      branchIds: null,
    };
    return next.handle();
  }
}
