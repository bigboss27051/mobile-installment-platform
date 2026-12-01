import { FormEvent, useState } from 'react';
import { ApiError, registerOwner, setAccessToken } from '../api';
import { buildBranchCode } from './branch-code';
import { INITIAL_PAGE_KEY } from './initial-page';
import './marketing.css';

export function RegisterPage({ onRegistered }: { onRegistered: (token: string) => void }) {
  const [tenantName, setTenantName] = useState('');
  const [branchName, setBranchName] = useState('');
  const [ownerFullName, setOwnerFullName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [pdpaAccepted, setPdpaAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!pdpaAccepted) {
      setError('กรุณายอมรับนโยบายความเป็นส่วนตัวก่อนสมัคร');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await registerOwner({
        tenantName: tenantName.trim(),
        branchName: branchName.trim(),
        branchCode: buildBranchCode(branchName.trim()),
        ownerFullName: ownerFullName.trim(),
        ownerEmail: ownerEmail.trim(),
        ownerPassword,
      });
      setAccessToken(result.accessToken);
      sessionStorage.setItem(INITIAL_PAGE_KEY, 'shopSetup');
      onRegistered(result.accessToken);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'สมัครไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mp-marketing mp-shell">
      <header className="mp-top">
        <a className="mp-brand" href="/">
          mp_pay
        </a>
        <a className="mp-btn mp-btn-ghost" href="/login">
          เข้าสู่ระบบ
        </a>
      </header>
      <div className="mp-form-wrap">
        <div className="mp-panel">
          <h1>สมัครสมาชิกร้าน</h1>
          <form onSubmit={onSubmit}>
            <div className="mp-field">
              <label htmlFor="reg-tenant">ชื่อร้าน</label>
              <input
                id="reg-tenant"
                value={tenantName}
                onChange={(e) => setTenantName(e.target.value)}
                required
                minLength={2}
              />
            </div>
            <div className="mp-field">
              <label htmlFor="reg-branch">ชื่อสาขา</label>
              <input
                id="reg-branch"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                required
                minLength={2}
              />
            </div>
            <div className="mp-field">
              <label htmlFor="reg-owner">ชื่อเจ้าของ</label>
              <input
                id="reg-owner"
                value={ownerFullName}
                onChange={(e) => setOwnerFullName(e.target.value)}
                required
                minLength={2}
              />
            </div>
            <div className="mp-field">
              <label htmlFor="reg-email">อีเมล</label>
              <input
                id="reg-email"
                type="email"
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                required
                autoComplete="username"
              />
            </div>
            <div className="mp-field">
              <label htmlFor="reg-password">รหัสผ่าน</label>
              <input
                id="reg-password"
                type="password"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
              />
            </div>
            <label className="mp-check">
              <input
                type="checkbox"
                checked={pdpaAccepted}
                onChange={(e) => setPdpaAccepted(e.target.checked)}
              />
              <span>
                ยอมรับ <a href="/privacy">นโยบายความเป็นส่วนตัว</a>
              </span>
            </label>
            <button className="mp-btn mp-btn-primary" type="submit" disabled={submitting}>
              สมัครและเข้าใช้งาน
            </button>
          </form>
          {error ? (
            <p className="mp-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
