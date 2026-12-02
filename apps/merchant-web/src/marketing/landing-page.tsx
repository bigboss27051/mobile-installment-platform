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

const LOCK_HIGHLIGHTS = [
  {
    title: 'ใช้ได้ทั้ง Android และ iOS',
    body: 'Android ติดตั้ง Device Owner ผ่าน QR ตอนส่งมอบ · iOS ลงทะเบียนผ่าน Configurator/MDM ตามขั้นตอนร้าน',
  },
  {
    title: 'เตือนก่อน ค่อยล็อก',
    body: 'ลูกค้าจ่ายตรง ใช้เครื่องได้ปกติ ถ้าค้าง ร้านตั้งระดับเตือน จำกัด หรือล็อกตามนโยบาย — ทุกคำสั่งต้องมีเหตุผลและสิทธิ์ คงสายฉุกเฉินไว้เสมอ',
  },
  {
    title: 'ทำจบในหน้าสัญญา',
    body: 'เปิด enrollment จากสัญญา ผ่อนครบแล้วปลดล็อกจากระบบร้านได้',
  },
] as const;

export function LandingPage() {
  return (
    <div className="mp-marketing">
      <header className="mp-top">
        <a className="mp-brand" href="/">
          MB-Pay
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
        <p className="mp-hero-kicker">ระบบร้านผ่อนมือถือบนเว็บ</p>
        <h1>
          จัดการร้านผ่อนมือถือ
          <span className="mp-hero-break">เลิกจดสมุด ตามงวด ล็อกเครื่องได้</span>
        </h1>
        <p className="mp-hero-lead">
          สัญญา ตารางผ่อน เก็บเงิน และควบคุมอุปกรณ์ในที่เดียว
          ร้านเป็นเจ้าของลูกหนี้เอง — แพลตฟอร์มไม่ปล่อยกู้
        </p>
        <div className="mp-hero-duo">
          <a className="mp-hero-card" href="#installment">
            <span className="mp-hero-card-badge">MB-Pay</span>
            <span className="mp-hero-card-title">ขายผ่อนครบวงจร</span>
            <span className="mp-hero-card-meta">KYC · สัญญา · เก็บงวด · รายงาน</span>
          </a>
          <a className="mp-hero-card mp-hero-card-accent" href="#lock">
            <span className="mp-hero-card-badge">Device Lock</span>
            <span className="mp-hero-card-title">ล็อกเครื่องเป็นหลักประกัน</span>
            <span className="mp-hero-card-meta">Android QR · iOS MDM · ขั้นเตือนก่อนล็อก</span>
          </a>
        </div>
        <div className="mp-hero-cta">
          <a className="mp-btn mp-btn-primary" href="/register">
            สมัครสมาชิกร้าน
          </a>
          <a className="mp-btn mp-btn-ghost" href="#pricing">
            ดูราคาเครดิต
          </a>
        </div>
      </section>

      <section
        className="mp-section mp-feature-band"
        id="installment"
        aria-labelledby="installment-heading"
      >
        <div className="mp-section-inner">
          <p className="mp-eyebrow">MB-Pay</p>
          <h2 id="installment-heading">ขายผ่อนครบวงจร</h2>
          <p className="mp-feature-lead">
            จากรับลูกค้า คำขอผ่อน สัญญา ตารางชำระ ไปจนถึงเก็บเงิน —
            ออกแบบให้พนักงานร้านใช้ที่เคาน์เตอร์ได้จริง
          </p>
        </div>
      </section>

      <section
        className="mp-spotlight-wrap"
        id="lock"
        aria-labelledby="lock-heading"
      >
        <article className="mp-spotlight">
          <span className="mp-spotlight-badge">Device Lock</span>
          <h2 id="lock-heading">ปล่อยเครื่องผ่อนได้มั่นใจขึ้น</h2>
          <p className="mp-spotlight-lead">
            ล็อกเครื่องผ่อนได้ทั้ง Android และ iOS ติดตั้งจากหน้าส่งมอบด้วย QR
            เตือนก่อนค่อยล็อก ผ่อนครบปลดได้จากระบบร้าน
          </p>
          <a className="mp-btn mp-btn-spotlight" href="/register">
            เริ่มสมัครร้าน
          </a>
          <ul className="mp-spotlight-grid">
            {LOCK_HIGHLIGHTS.map((item) => (
              <li key={item.title} className="mp-spotlight-card">
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </li>
            ))}
          </ul>
        </article>
      </section>

      <section className="mp-section mp-feature-band" id="credit" aria-labelledby="credit-heading">
        <div className="mp-section-inner">
          <p className="mp-eyebrow">เครดิต MDM</p>
          <h2 id="credit-heading">เติมเครดิตใช้ตามเครื่อง</h2>
          <p className="mp-feature-lead">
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
        <h2>พร้อมเปิดร้านบน MB-Pay?</h2>
        <p className="mp-final-cta-copy">สมัครฟรี แล้วตั้งค่าร้านได้ทันที</p>
        <a className="mp-btn mp-btn-primary" href="/register">
          สมัครสมาชิกร้าน
        </a>
      </section>
    </div>
  );
}