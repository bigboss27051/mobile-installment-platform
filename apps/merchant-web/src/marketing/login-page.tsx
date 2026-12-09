import { FormEvent, useState } from 'react';
import { ApiError, login, setSessionTokens } from '../api';
import { useI18n } from '../i18n-context';
import './marketing.css';

export function LoginPage({
  onLoggedIn,
  sessionExpired = false,
}: {
  onLoggedIn: (token: string) => void;
  sessionExpired?: boolean;
}) {
  const { t, apiError } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await login(email, password);
      setSessionTokens({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      });
      onLoggedIn(result.accessToken);
    } catch (err) {
      setError(err instanceof ApiError ? apiError(err.message) : t('login.failed'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mp-marketing mp-shell">
      <header className="mp-top">
        <a className="mp-brand" href="/">
          MB-Pay
        </a>
        <a className="mp-btn mp-btn-ghost" href="/register">
          สมัครสมาชิกร้าน
        </a>
      </header>
      <div className="mp-form-wrap">
        <div className="mp-panel">
          <h1>{t('login.title')}</h1>
          {sessionExpired ? (
            <p className="mp-error" role="alert">
              {t('login.sessionExpired')}
            </p>
          ) : null}
          <form onSubmit={onSubmit}>
            <div className="mp-field">
              <label htmlFor="login-email">{t('login.email')}</label>
              <input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
                required
              />
            </div>
            <div className="mp-field">
              <label htmlFor="login-password">{t('login.password')}</label>
              <input
                id="login-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
            <button className="mp-btn mp-btn-primary" type="submit" disabled={submitting}>
              {t('login.submit')}
            </button>
          </form>
          {error ? (
            <p className="mp-error" role="alert">
              {error}
            </p>
          ) : null}
          <p style={{ marginTop: '1rem', color: 'var(--mp-muted)', fontSize: '0.95rem' }}>
            ยังไม่มีบัญชี? <a href="/register">สมัครสมาชิกร้าน</a>
          </p>
        </div>
      </div>
    </div>
  );
}
