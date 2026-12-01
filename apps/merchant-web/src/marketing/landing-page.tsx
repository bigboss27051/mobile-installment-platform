import { CREDIT_UNIT_PRICE_THB, LANDING_CREDIT_PACKS } from './pricing-copy';
import './marketing.css';

function formatThb(priceThb: string): string {
  const n = Number(priceThb);
  if (!Number.isFinite(n)) return priceThb;
  return new Intl.NumberFormat('th-TH', {
    style: 'currency',
    currency: 'THB',
    maximumFractionDigits: 0,
  }).format(n);
}

export function LandingPage() {
  return (
    <div className="mp-marketing">
      <header className="mp-top">
        <a className="mp-brand" href="/">
          mp_pay
        </a>
        <div className="mp-top-actions">
          <a className="mp-btn mp-btn-ghost" href="/login">
            เข้าสู่ระบบ
          </a>
          <a className="mp-btn mp-btn-primary" href="/register">
            สมัครสมาชิกร้าน
          </a>
        </div>
      </header>

      <section className="mp-hero" aria-label="hero">
        <a className="mp-brand" href="/" style={{ fontSize: 'clamp(2.5rem, 7vw, 4rem)' }}>
          mp_pay
        </a>
        <h1>ระบบขายผ่อนมือถือสำหรับร้านค้า พร้อมล็อกเครื่องเป็นหลักประกัน</h1>
        <p>
          จัดการลูกค้า สัญญา ตารางผ่อน และการบังคับใช้อุปกรณ์ในที่เดียว
          ร้านเป็นเจ้าของลูกหนี้เอง — แพลตฟอร์มไม่ปล่อยกู้
        </p>
        <div className="mp-hero-cta">
          <a className="mp-btn mp-btn-primary" href="/register">
            สมัครสมาชิกร้าน
          </a>
          <a className="mp-btn mp-btn-ghost" href="#pricing">
            ดูราคาเครดิต
          </a>
        </div>
      </section>

      <section className="mp-section" aria-labelledby="installment-heading">
        <div className="mp-section-inner">
          <h2 id="installment-heading">ขายผ่อนครบวงจร</h2>
          <p>
            จากรับลูกค้า KYC คำขอผ่อน สัญญา ตารางชำระ ไปจนถึงเก็บเงิน —
            ออกแบบมาให้พนักงานร้านใช้ที่เคาน์เตอร์ได้จริง
          </p>
        </div>
      </section>

      <section className="mp-section" aria-labelledby="lock-heading">
        <div className="mp-section-inner">
          <h2 id="lock-heading">ล็อกเครื่อง / MDM เป็นหลักประกัน</h2>
          <p>
            ลงทะเบียนเครื่องตอนส่งมอบ และใช้ระดับการจำกัดการใช้งานตามนโยบายร้าน
            เมื่อลูกค้าค้างชำระ — โดยคงสายฉุกเฉินไว้เสมอ
          </p>
        </div>
      </section>

      <section className="mp-section" aria-labelledby="credit-heading">
        <div className="mp-section-inner">
          <h2 id="credit-heading">เติมเครดิตใช้ตามเครื่อง</h2>
          <p>
            จ่ายตามการใช้งานจริงด้วยแพ็ก MDM credit — ไม่ต้องผูก subscription
            ที่ยังไม่ตรงโมเดลร้านค้าไทยในรอบนี้
          </p>
        </div>
      </section>

      <section className="mp-section mp-pricing" id="pricing" aria-labelledby="pricing-heading">
        <div className="mp-section-inner">
          <h2 id="pricing-heading">ราคาแพ็กเครดิต</h2>
          <p className="mp-pricing-note">
            1 เครดิต ≈ {CREDIT_UNIT_PRICE_THB} บาท ต่อเครื่อง · แสดงแพ็กยอดนิยม
            (รายการเต็มอยู่ในระบบหลังเข้าสู่ระบบ)
          </p>
          <div className="mp-pack-grid">
            {LANDING_CREDIT_PACKS.map((pack) => (
              <article key={pack.code} className="mp-pack">
                <h3>{pack.nameTh}</h3>
                <div className="mp-price">{formatThb(pack.priceThb)}</div>
                <div className="mp-meta">
                  ได้ {pack.totalCredits} เครดิต
                  {pack.bonusPercent > 0 ? ` (โบนัส ${pack.bonusPercent}%)` : ''}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mp-final-cta">
        <h2>พร้อมเปิดร้านบน mp_pay?</h2>
        <p style={{ color: 'var(--mp-muted)', marginBottom: '1rem' }}>
          สมัครฟรี แล้วตั้งค่าร้านได้ทันที
        </p>
        <a className="mp-btn mp-btn-primary" href="/register">
          สมัครสมาชิกร้าน
        </a>
      </section>
    </div>
  );
}
