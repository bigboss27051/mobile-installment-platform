export type PublicMarketingPath =
  | 'landing'
  | 'register'
  | 'login'
  | 'privacy'
  | 'salesRegister';

export function resolvePublicMarketingPath(
  pathname: string,
): PublicMarketingPath | null {
  const path = pathname.replace(/\/$/, '') || '/';
  if (path === '/') return 'landing';
  if (path === '/register') return 'register';
  if (path === '/login') return 'login';
  if (path === '/privacy') return 'privacy';
  if (path === '/sales/register') return 'salesRegister';
  return null;
}
