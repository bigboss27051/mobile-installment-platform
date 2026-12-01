import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PlatformRole } from '@prisma/client';
import { of } from 'rxjs';
import { SupportSessionInterceptor } from './support-session.interceptor';
import { SupportSessionService } from './support-session.service';

describe('SupportSessionInterceptor', () => {
  const reflector = {
    getAllAndOverride: jest.fn(),
  };
  const sessions = {
    resolveActingTenant: jest.fn(),
  };
  const interceptor = new SupportSessionInterceptor(
    reflector as unknown as Reflector,
    sessions as unknown as SupportSessionService,
  );

  function ctx(user: unknown, header?: string) {
    const request = {
      user,
      headers: header ? { 'x-support-session-id': header } : {},
    };
    return {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => ({}),
      getClass: () => ({}),
      request,
    };
  }

  beforeEach(() => jest.clearAllMocks());

  it('passes through for merchant without changes', async () => {
    reflector.getAllAndOverride.mockReturnValue(true);
    const user = {
      tenantId: 't1',
      userId: 'u1',
      role: PlatformRole.MERCHANT_OWNER,
    };
    const c = ctx(user);
    await interceptor.intercept(c as never, { handle: () => of(null) });
    expect(sessions.resolveActingTenant).not.toHaveBeenCalled();
    expect(c.request.user).toEqual(user);
  });

  it('requires header on allowlisted SUPER_ADMIN route', async () => {
    reflector.getAllAndOverride.mockReturnValue(true);
    const c = ctx({
      tenantId: null,
      userId: 'sa',
      role: PlatformRole.SUPER_ADMIN,
    });
    await expect(
      interceptor.intercept(c as never, { handle: () => of(null) }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('injects acting tenant when session valid', async () => {
    reflector.getAllAndOverride.mockReturnValue(true);
    sessions.resolveActingTenant.mockResolvedValue({
      tenantId: 't9',
      supportSessionId: 's9',
    });
    const c = ctx(
      { tenantId: null, userId: 'sa', role: PlatformRole.SUPER_ADMIN },
      's9',
    );
    await interceptor.intercept(c as never, { handle: () => of(null) });
    expect(c.request.user).toMatchObject({
      tenantId: 't9',
      supportSessionId: 's9',
      role: PlatformRole.SUPER_ADMIN,
    });
  });

  it('ignores header when route not allowlisted', async () => {
    reflector.getAllAndOverride.mockReturnValue(false);
    const user = {
      tenantId: null,
      userId: 'sa',
      role: PlatformRole.SUPER_ADMIN,
    };
    const c = ctx(user, 's9');
    await interceptor.intercept(c as never, { handle: () => of(null) });
    expect(sessions.resolveActingTenant).not.toHaveBeenCalled();
    expect(c.request.user).toEqual(user);
  });
});
