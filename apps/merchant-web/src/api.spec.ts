import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  apiRequest,
  apiUpload,
  login,
  registerOwner,
  resetAuthClientForTests,
  resolveApiRequestUrl,
  setAccessToken,
  setRefreshToken,
  subscribeAuthExpired,
} from './api';

describe('merchant api client', () => {
  afterEach(() => {
    localStorage.clear();
    resetAuthClientForTests();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('prefixes relative paths with api origin when configured', () => {
    expect(resolveApiRequestUrl('/api/v1/contracts', 'https://api-dev.mb-pay.net')).toBe(
      'https://api-dev.mb-pay.net/api/v1/contracts',
    );
    expect(resolveApiRequestUrl('/api/v1/contracts', 'https://api-dev.mb-pay.net/')).toBe(
      'https://api-dev.mb-pay.net/api/v1/contracts',
    );
    expect(resolveApiRequestUrl('/api/v1/contracts', undefined)).toBe('/api/v1/contracts');
    expect(resolveApiRequestUrl('/api/v1/contracts', '  ')).toBe('/api/v1/contracts');
  });

  it('leaves absolute urls unchanged', () => {
    expect(
      resolveApiRequestUrl('https://api-dev.mb-pay.net/api/v1/health', 'https://other.example'),
    ).toBe('https://api-dev.mb-pay.net/api/v1/health');
  });

  it('returns null when the response data field is null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ data: null }),
      }),
    );

    await expect(apiRequest('/api/v1/devices/shop-setup')).resolves.toBeNull();
  });

  it('sends a Bearer token on authenticated requests', async () => {
    setAccessToken('staff-token');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { id: '1' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiRequest('/api/v1/contracts')).resolves.toEqual({ id: '1' });

    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer staff-token');
  });

  it('fetches against VITE_API_ORIGIN when set', async () => {
    vi.stubEnv('VITE_API_ORIGIN', 'https://api-dev.mb-pay.net');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { status: 'ok' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiRequest('/api/v1/health')).resolves.toEqual({ status: 'ok' });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api-dev.mb-pay.net/api/v1/health');
  });

  it('clears the session on 401 when no refresh token is stored', async () => {
    setAccessToken('expired');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: 'Unauthorized' } }),
      }),
    );

    await expect(apiRequest('/api/v1/contracts')).rejects.toMatchObject({
      status: 401,
    });
    expect(localStorage.getItem('mip.staff.accessToken')).toBeNull();
  });

  it('refreshes once then retries the original request on 401', async () => {
    setAccessToken('expired');
    setRefreshToken('refresh-1');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: 'Unauthorized' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          data: { accessToken: 'access-2', refreshToken: 'refresh-2' },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: { id: 'c1' } }),
      });
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiRequest('/api/v1/contracts')).resolves.toEqual({ id: 'c1' });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/api/v1/auth/refresh');
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toEqual({
      refreshToken: 'refresh-1',
    });
    const retryHeaders = fetchMock.mock.calls[2]?.[1]?.headers as Headers;
    expect(retryHeaders.get('Authorization')).toBe('Bearer access-2');
    expect(localStorage.getItem('mip.staff.accessToken')).toBe('access-2');
    expect(localStorage.getItem('mip.staff.refreshToken')).toBe('refresh-2');
  });

  it('notifies auth-expired when refresh fails after a 401', async () => {
    setAccessToken('expired');
    setRefreshToken('refresh-stale');
    const listener = vi.fn();
    const unsubscribe = subscribeAuthExpired(listener);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: 'Unauthorized' } }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: 'Invalid refresh token.' } }),
      });
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiRequest('/api/v1/contracts')).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('mip.staff.accessToken')).toBeNull();
    expect(localStorage.getItem('mip.staff.refreshToken')).toBeNull();
    unsubscribe();
  });

  it('shares one in-flight refresh across concurrent 401s', async () => {
    setAccessToken('expired');
    setRefreshToken('refresh-1');
    let refreshCalls = 0;
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes('/auth/refresh')) {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: { accessToken: 'access-2', refreshToken: 'refresh-2' },
          }),
        };
      }
      if (refreshCalls === 0) {
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: { message: 'Unauthorized' } }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { ok: true } }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      Promise.all([apiRequest('/api/v1/contracts'), apiRequest('/api/v1/inventory')]),
    ).resolves.toEqual([{ ok: true }, { ok: true }]);
    expect(refreshCalls).toBe(1);
  });

  it('notifies auth-expired listeners on 401 for authenticated requests', async () => {
    setAccessToken('expired');
    const listener = vi.fn();
    const unsubscribe = subscribeAuthExpired(listener);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: 'Unauthorized' } }),
      }),
    );

    await expect(apiRequest('/api/v1/contracts')).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('mip.staff.accessToken')).toBeNull();
    unsubscribe();
  });

  it('clears refresh token when access token is cleared', () => {
    setAccessToken('access');
    setRefreshToken('refresh');
    setAccessToken(null);
    expect(localStorage.getItem('mip.staff.accessToken')).toBeNull();
    expect(localStorage.getItem('mip.staff.refreshToken')).toBeNull();
  });

  it('posts register-owner without requiring a prior session', async () => {
    vi.stubEnv('VITE_API_ORIGIN', '');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ data: { accessToken: 'owner-token' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      registerOwner({
        tenantName: 'ร้านใหม่',
        branchCode: 'main-ab12',
        branchName: 'สาขาหลัก',
        ownerEmail: 'owner@shop.test',
        ownerPassword: 'Password1!',
        ownerFullName: 'เจ้าของ',
      }),
    ).resolves.toEqual({ accessToken: 'owner-token' });

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/auth/register-owner');
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(headers.get('Authorization')).toBeNull();
  });

  it('does not notify auth-expired on login 401', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAuthExpired(listener);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: 'Unauthorized' } }),
      }),
    );

    await expect(login('bad@example.com', 'wrong')).rejects.toMatchObject({ status: 401 });
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('notifies auth-expired listeners on 401 for uploads', async () => {
    setAccessToken('expired');
    const listener = vi.fn();
    const unsubscribe = subscribeAuthExpired(listener);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: 'Unauthorized' } }),
      }),
    );

    await expect(apiUpload('/api/v1/kyc-cases/case-1/documents', new FormData())).rejects.toMatchObject({
      status: 401,
    });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('sends Idempotency-Key on enrollment session create', async () => {
    setAccessToken('staff-token');
    const { withIdempotency } = await import('./api');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ data: { id: 'sess-1' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/api/v1/devices/enrollment-sessions', {
      ...withIdempotency({
        method: 'POST',
        body: JSON.stringify({ contractId: 'c1', platform: 'ANDROID' }),
      }),
    });

    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer staff-token');
    expect(headers.get('Idempotency-Key')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string)).toEqual({
      contractId: 'c1',
      platform: 'ANDROID',
    });
  });

  it('uploads KYC files without forcing a JSON content type', async () => {
    setAccessToken('staff-token');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ data: { id: 'doc-1' } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const body = new FormData();
    body.set('type', 'ID_FRONT');
    body.set('file', new File(['png'], 'id.png', { type: 'image/png' }));

    await expect(apiUpload('/api/v1/kyc-cases/case-1/documents', body)).resolves.toEqual({
      id: 'doc-1',
    });

    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer staff-token');
    expect(headers.get('Content-Type')).toBeNull();
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(body);
  });
});
