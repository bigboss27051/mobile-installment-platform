import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('api support session header', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it('attaches X-Support-Session-Id when set', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { ok: true } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const { apiRequest, setSupportSessionId, setAccessToken } = await import('./api');
    setAccessToken('tok');
    setSupportSessionId('sess-1');
    await apiRequest('/api/v1/devices');
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const headers = new Headers(init.headers);
    expect(headers.get('X-Support-Session-Id')).toBe('sess-1');
    expect(headers.get('Authorization')).toBe('Bearer tok');
  });
});
