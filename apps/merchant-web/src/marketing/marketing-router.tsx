import { useState } from 'react';
import { App } from '../App';
import { getAccessToken } from '../api';
import { LandingPage } from './landing-page';
import { LoginPage } from './login-page';
import { PrivacyPage } from './privacy-page';
import type { PublicMarketingPath } from './public-path';
import { RegisterPage } from './register-page';
import { SalesRegisterPage } from './sales-register-page';

export function MarketingRouter({ path }: { path: PublicMarketingPath }) {
  const [token, setToken] = useState<string | null>(getAccessToken());

  if (token) {
    return <App />;
  }

  if (path === 'landing') {
    return <LandingPage />;
  }
  if (path === 'privacy') {
    return <PrivacyPage />;
  }
  if (path === 'register') {
    return <RegisterPage onRegistered={(accessToken) => setToken(accessToken)} />;
  }
  if (path === 'salesRegister') {
    return <SalesRegisterPage />;
  }
  return (
    <LoginPage
      onLoggedIn={(accessToken) => setToken(accessToken)}
      sessionExpired={new URLSearchParams(window.location.search).get('expired') === '1'}
    />
  );
}
