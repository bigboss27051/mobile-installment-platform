const TOKEN_KEY = 'mip.staff.accessToken';
const REFRESH_KEY = 'mip.staff.refreshToken';
const SUPPORT_SESSION_KEY = 'mip.staff.supportSessionId';

type AuthExpiredListener = () => void;
const authExpiredListeners = new Set<AuthExpiredListener>();

let refreshInFlight: Promise<boolean> | null = null;

/** Test-only: clear in-flight refresh latch between cases. */
export function resetAuthClientForTests(): void {
  refreshInFlight = null;
}

export function getSupportSessionId(): string | null {
  return sessionStorage.getItem(SUPPORT_SESSION_KEY);
}

export function setSupportSessionId(id: string | null): void {
  if (!id) {
    sessionStorage.removeItem(SUPPORT_SESSION_KEY);
    return;
  }
  sessionStorage.setItem(SUPPORT_SESSION_KEY, id);
}

export function subscribeAuthExpired(listener: AuthExpiredListener): () => void {
  authExpiredListeners.add(listener);
  return () => {
    authExpiredListeners.delete(listener);
  };
}

function notifyAuthExpired(): void {
  for (const listener of authExpiredListeners) {
    listener();
  }
}

function handleUnauthorized(path: string): never {
  setAccessToken(null);
  if (!path.includes('/auth/login') && !path.includes('/auth/refresh')) {
    notifyAuthExpired();
  }
  throw new ApiError('Unauthorized', 401);
}

export function getAccessToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function setRefreshToken(token: string | null): void {
  if (!token) {
    localStorage.removeItem(REFRESH_KEY);
    return;
  }
  localStorage.setItem(REFRESH_KEY, token);
}

export function setAccessToken(token: string | null): void {
  if (!token) {
    localStorage.removeItem(TOKEN_KEY);
    setRefreshToken(null);
    return;
  }
  localStorage.setItem(TOKEN_KEY, token);
}

export function setSessionTokens(tokens: {
  accessToken: string;
  refreshToken?: string | null;
}): void {
  setAccessToken(tokens.accessToken);
  if (tokens.refreshToken) {
    setRefreshToken(tokens.refreshToken);
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Join optional `VITE_API_ORIGIN` with a relative `/api/...` path. */
export function resolveApiRequestUrl(path: string, apiOrigin?: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const origin = apiOrigin?.trim().replace(/\/$/, '') ?? '';
  if (!origin) {
    return path;
  }
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
}

function apiUrl(path: string): string {
  return resolveApiRequestUrl(path, import.meta.env.VITE_API_ORIGIN as string | undefined);
}

function isAuthCredentialPath(path: string): boolean {
  return path.includes('/auth/login') || path.includes('/auth/refresh');
}

async function refreshSession(): Promise<boolean> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    return false;
  }

  let pending!: Promise<boolean>;
  pending = (async () => {
    try {
      const response = await fetch(apiUrl('/api/v1/auth/refresh'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!response.ok) {
        return false;
      }
      const body = (await response.json().catch(() => ({}))) as {
        data?: { accessToken?: string; refreshToken?: string };
      };
      const accessToken = body.data?.accessToken;
      const nextRefresh = body.data?.refreshToken;
      if (!accessToken || !nextRefresh) {
        return false;
      }
      // Preserve refresh while swapping access: setAccessToken(null) clears both.
      localStorage.setItem(TOKEN_KEY, accessToken);
      setRefreshToken(nextRefresh);
      return true;
    } catch {
      return false;
    } finally {
      if (refreshInFlight === pending) {
        refreshInFlight = null;
      }
    }
  })();

  refreshInFlight = pending;
  return pending;
}

async function recoverFromUnauthorized(path: string): Promise<boolean> {
  if (isAuthCredentialPath(path)) {
    return false;
  }
  return refreshSession();
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  options: { allowRefresh?: boolean } = {},
): Promise<T> {
  const allowRefresh = options.allowRefresh !== false;
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  const token = getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const supportSessionId = getSupportSessionId();
  if (supportSessionId) {
    headers.set('X-Support-Session-Id', supportSessionId);
  }
  const response = await fetch(apiUrl(path), { ...init, headers });
  if (response.status === 401) {
    if (allowRefresh && (await recoverFromUnauthorized(path))) {
      return apiRequest<T>(path, init, { allowRefresh: false });
    }
    handleUnauthorized(path);
  }
  const body = (await response.json().catch(() => ({}))) as {
    data?: T;
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new ApiError(body.error?.message ?? 'Request failed', response.status);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'data')) {
    return body.data as T;
  }
  return body as T;
}

export async function apiUpload<T>(
  path: string,
  body: FormData,
  options: { allowRefresh?: boolean } = {},
): Promise<T> {
  const allowRefresh = options.allowRefresh !== false;
  const headers = new Headers();
  const token = getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const response = await fetch(apiUrl(path), { method: 'POST', body, headers });
  if (response.status === 401) {
    if (allowRefresh && (await recoverFromUnauthorized(path))) {
      return apiUpload<T>(path, body, { allowRefresh: false });
    }
    handleUnauthorized(path);
  }
  const payload = (await response.json().catch(() => ({}))) as {
    data?: T;
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new ApiError(payload.error?.message ?? 'Request failed', response.status);
  }
  return (payload.data as T) ?? (payload as T);
}

export type StaffAuthTokens = {
  accessToken: string;
  refreshToken: string;
};

export function login(email: string, password: string) {
  return apiRequest<StaffAuthTokens & { user?: unknown }>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function registerOwner(body: {
  tenantName: string;
  branchCode: string;
  branchName: string;
  ownerEmail: string;
  ownerPassword: string;
  ownerFullName: string;
  inviteCode?: string;
}) {
  return apiRequest<
    StaffAuthTokens & {
      salesAttributionBound?: boolean;
      salesAttributionWarning?: string | null;
    }
  >('/api/v1/auth/register-owner', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function registerSalesAgent(body: {
  email: string;
  password: string;
  fullName: string;
}) {
  return apiRequest<{
    agentNumber: string;
    applicationStatus: string;
    email: string;
  }>('/api/v1/sales/register', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function withIdempotency(init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers);
  headers.set('Idempotency-Key', crypto.randomUUID());
  return { ...init, headers };
}
