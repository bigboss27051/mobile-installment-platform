import React from 'react';
import ReactDOM from 'react-dom/client';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { App } from './App';
import { I18nProvider } from './i18n-context';
import { LinePayPage } from './line-pay-page';
import { mipTheme } from './ui/theme';
import './styles.css';

const params = new URLSearchParams(window.location.search);
const isLinePay =
  window.location.pathname.replace(/\/$/, '') === '/line-pay';
const session = params.get('session');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider theme={mipTheme}>
      <CssBaseline />
      {isLinePay ? (
        <LinePayPage sessionToken={session} />
      ) : (
        <I18nProvider>
          <App />
        </I18nProvider>
      )}
    </ThemeProvider>
  </React.StrictMode>,
);