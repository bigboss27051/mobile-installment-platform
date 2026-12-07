import { FormEvent, useState } from 'react';
import { ApiError, registerSalesAgent } from '../api';
import './marketing.css';

export function SalesRegisterPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ agentNumber: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await registerSalesAgent({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
      });
      setDone({ agentNumber: result.agentNumber });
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
          MB-Pay
        </a>
        <a className="mp-btn mp-btn-ghost" href="/login">
          เข้าสู่ระบบ
        </a>
      </header>
      <div className="mp-form-wrap">
        <div className="mp-panel">
          <h1>สมัครตัวแทนขาย</h1>
          {done ? (
            <p>
              สมัครสำเร็จ รหัส {done.agentNumber} — รอ Super Admin อนุมัติก่อนเริ่มใช้งาน
              แล้วจึง <a href="/login">เข้าสู่ระบบ</a>
            </p>
          ) : (
            <form onSubmit={onSubmit}>
              <div className="mp-field">
                <label htmlFor="sale-name">ชื่อ-นามสกุล</label>
                <input
                  id="sale-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  minLength={2}
                />
              </div>
              <div className="mp-field">
                <label htmlFor="sale-email">อีเมล</label>
                <input
                  id="sale-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="username"
                />
              </div>
              <div className="mp-field">
                <label htmlFor="sale-password">รหัสผ่าน</label>
                <input
                  id="sale-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  autoComplete="new-password"
                />
              </div>
              <button
                className="mp-btn mp-btn-primary"
                type="submit"
                disabled={submitting}
              >
                สมัคร
              </button>
            </form>
          )}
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
