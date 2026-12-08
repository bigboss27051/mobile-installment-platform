import React from 'react';
import ReactDOM from 'react-dom/client';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { App } from './App';
import { getAccessToken } from './api';
import { I18nProvider } from './i18n-context';
import { LinePayPage } from './line-pay-page';
import { MarketingRouter } from './marketing/marketing-router';
import { resolvePublicMarketingPath } from './marketing/public-path';
import { mipTheme } from './ui/theme';
import './styles.css';

const params = new URLSearchParams(window.location.search);
const pathname = window.location.pathname.replace(/\/$/, '') || '/';
const isLinePay = pathname === '/line-pay';
const session = params.get('session');
const linePayMode = params.get('mode') === 'slip' ? 'slip' : 'pay';
const marketingPath = resolvePublicMarketingPath(pathname);
const showMarketing = Boolean(marketingPath) && !getAccessToken();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider theme={mipTheme}>
      <CssBaseline />
      {isLinePay ? (
        <LinePayPage sessionToken={session} mode={linePayMode} />
      ) : showMarketing && marketingPath ? (
        <I18nProvider>
          <MarketingRouter path={marketingPath} />
        </I18nProvider>
      ) : (
        <I18nProvider>
          <App />
        </I18nProvider>
      )}
    </ThemeProvider>
  </React.StrictMode>,
);
