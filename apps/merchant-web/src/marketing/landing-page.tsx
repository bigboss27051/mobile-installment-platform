import { useMemo, useState } from 'react';
import { CREDIT_UNIT_PRICE_THB, LANDING_CREDIT_PACKS } from './pricing-copy';
import {
  AUDIENCE,
  COMPARE_ROWS,
  DAY_TIMELINE,
  LANDING_FAQ,
  LINE_COLUMNS,
  LOCK_HIGHLIGHTS,
  MORE_FEATURES,
  QUICK_SUMMARY,
  SECURITY_POINTS,
} from './landing-copy';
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
  const [faqQuery, setFaqQuery] = useState('');
  const faqItems = useMemo(() => {
    const q = faqQuery.trim().toLowerCase();
    if (!q) return LANDING_FAQ;
    return LANDING_FAQ.filter((item) => `${item.q} ${item.a}`.toLowerCase().includes(q));
  }, [faqQuery]);

  return (
    <div className="mp-marketing">
      <a className="mp-skip" href="#content">
        ข้ามไปเนื้อหา
      </a>

      <header className="mp-top">
        <a className="mp-brand" href="/">
          MB-Pay
        </a>
        <nav className="mp-top-nav" aria-label="เนื้อหา">
          <a href="#summary">สรุป</a>
          <a href="#day">หนึ่งวันของร้าน</a>
          <a href="#line">LINE</a>
          <a href="#lock">ล็อกเครื่อง</a>
          <a href="#pricing">ราคา</a>
          <a href="#faq">FAQ</a>
        </nav>
        <div className="mp-top-actions">
          <a className="mp-btn mp-btn-ghost mp-top-login" href="/login">
            เข้าสู่ระบบ
          </a>
          <a className="mp-btn mp-btn-ghost mp-top-sales" href="/sales/register">
            สมัครตัวแทนขาย
          </a>
          <a className="mp-btn mp-btn-primary mp-top-register" href="/register">
            สมัครสมาชิกร้าน
          </a>
        </div>
      </header>

      <main id="content">
        <section className="mp-hero" aria-label="hero">
          <div className="mp-hero-copy">
            <p className="mp-hero-kicker">ระบบร้านผ่อนมือถือบนเว็บ</p>
            <h1>
              จัดการร้านผ่อนมือถือ
              <span className="mp-hero-break">เลิกจดสมุด ตามงวด ล็อกเครื่องได้</span>
            </h1>
            <p className="mp-hero-lead">
              สัญญา ตารางผ่อน เก็บเงิน และควบคุมอุปกรณ์ในที่เดียว
              ร้านเป็นเจ้าของลูกหนี้เอง — แพลตฟอร์มไม่ปล่อยกู้
            </p>
            <p className="mp-hero-meta">ใช้บนมือถือ แท็บเล็ต คอม · ไม่ต้องลงโปรแกรม</p>
            <div className="mp-hero-duo">
              <a className="mp-hero-card" href="#summary">
                <span className="mp-hero-card-badge">MB-Pay</span>
                <span className="mp-hero-card-title">ขายผ่อนครบวงจร</span>
                <span className="mp-hero-card-meta">KYC · สัญญา · เก็บงวด · หลายสาขา</span>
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
          </div>

          <aside className="mp-hero-preview" aria-label="ตัวอย่างหน้าจอระบบ">
            <div className="mp-preview-chrome">
              <span>MB-Pay</span>
              <span className="mp-preview-dot" />
            </div>
            <div className="mp-preview-body">
              <div className="mp-preview-stat">
                <span className="mp-preview-label">ครบกำหนดวันนี้</span>
                <strong>฿4,250</strong>
              </div>
              <ul className="mp-preview-list">
                <li>
                  <span>สมหญิง ร. · C000001</span>
                  <span>฿1,290</span>
                </li>
                <li>
                  <span>วิชัย ม. · C000002</span>
                  <span className="mp-preview-overdue">เลย 2 วัน · ฿1,500</span>
                </li>
                <li>
                  <span>สมชาย ใ. · C000003</span>
                  <span>฿1,460</span>
                </li>
              </ul>
              <div className="mp-preview-lock">
                <span className="mp-preview-lock-badge">Device Lock</span>
                <p>ค้างชำระ — ติดต่อร้านเพื่อชำระค่างวด</p>
              </div>
            </div>
          </aside>
        </section>

        <section className="mp-section" id="summary" aria-labelledby="summary-heading">
          <div className="mp-section-inner">
            <h2 id="summary-heading">MB-Pay สรุปใน 1 นาที</h2>
            <dl className="mp-summary-grid">
              {QUICK_SUMMARY.map((item) => (
                <div key={item.q} className="mp-summary-item">
                  <dt>{item.q}</dt>
                  <dd>{item.a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="mp-section mp-day" id="day" aria-labelledby="day-heading">
          <div className="mp-section-inner">
            <h2 id="day-heading">หนึ่งวันของร้านผ่อน กับ MB-Pay</h2>
            <p className="mp-section-intro">ทำงานตามจังหวะร้านจริง ไม่ต้องเปลี่ยนวิธีขาย</p>
            <ol className="mp-timeline">
              {DAY_TIMELINE.map((step, index) => (
                <li key={step.time} className="mp-timeline-step">
                  <span className="mp-timeline-index">{index + 1}</span>
                  <div className="mp-timeline-body">
                    <p className="mp-timeline-time">{step.time}</p>
                    <h3>{step.title}</h3>
                    <p>{step.body}</p>
                    <p className="mp-timeline-sample">{step.sample}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mp-more-features" aria-label="ทำอะไรได้อีก">
              <h3 className="mp-more-features-title">ทำอะไรได้อีก</h3>
              <ul>
                {MORE_FEATURES.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="mp-section mp-line-section" id="line" aria-labelledby="line-heading">
          <div className="mp-section-inner">
            <h2 id="line-heading">ให้ LINE ช่วยตามค่างวด</h2>
            <p className="mp-section-intro">
              เชื่อม LINE Official Account ของร้าน ลูกค้าเชื่อมตัวตนแล้วรับแจ้งเตือนได้
            </p>
            <div className="mp-line-grid">
              <article className="mp-line-col">
                <h3>{LINE_COLUMNS.shop.title}</h3>
                <ul>
                  {LINE_COLUMNS.shop.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </article>
              <article className="mp-line-col">
                <h3>{LINE_COLUMNS.customer.title}</h3>
                <ul>
                  {LINE_COLUMNS.customer.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </article>
            </div>
            <p className="mp-line-note">
              การตอบแชทอัตโนมัติขั้นสูงขึ้นอยู่กับการตั้งค่า LINE และสภาพแวดล้อมของร้าน
            </p>
            <div className="mp-line-mock" aria-hidden="true">
              <p className="mp-line-mock-title">แจ้งค่างวด</p>
              <p>
                ยอด <strong>฿1,290</strong> · สัญญา C000001
              </p>
            </div>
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

        <section className="mp-spotlight-wrap" id="lock" aria-labelledby="lock-heading">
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

        <section className="mp-section" id="who" aria-labelledby="who-heading">
          <div className="mp-section-inner">
            <p className="mp-eyebrow">เหมาะกับใคร</p>
            <h2 id="who-heading">เหมาะกับร้านมือถือแบบไหน</h2>
            <ul className="mp-audience-grid">
              {AUDIENCE.map((item) => (
                <li key={item.title} className="mp-audience-card">
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mp-section mp-compare" id="compare" aria-labelledby="compare-heading">
          <div className="mp-section-inner">
            <h2 id="compare-heading">จดสมุด/Excel กับใช้ MB-Pay ต่างกันอย่างไร</h2>
            <div className="mp-compare-scroll">
              <table className="mp-compare-table">
                <thead>
                  <tr>
                    <th scope="col">งาน</th>
                    <th scope="col">สมุด / Excel / แชท</th>
                    <th scope="col">MB-Pay</th>
                  </tr>
                </thead>
                <tbody>
                  {COMPARE_ROWS.map((row) => (
                    <tr key={row.task}>
                      <th scope="row">{row.task}</th>
                      <td>{row.manual}</td>
                      <td>{row.system}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="mp-section mp-security" id="security" aria-labelledby="security-heading">
          <div className="mp-section-inner">
            <h2 id="security-heading">ข้อมูลลูกค้าของร้าน อยู่กับร้าน</h2>
            <p className="mp-section-intro">
              ระบบที่เก็บข้อมูลสำคัญของลูกค้าต้องปลอดภัยและแยกตามร้านก่อนเรื่องอื่น
            </p>
            <ul className="mp-security-grid">
              {SECURITY_POINTS.map((item) => (
                <li key={item.title} className="mp-security-card">
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mp-section mp-feature-band" id="credit" aria-labelledby="credit-heading">
          <div className="mp-section-inner">
            <p className="mp-eyebrow">เครดิต MDM</p>
            <h2 id="credit-heading">ราคาชัด จ่ายตามแพ็กเครดิต</h2>
            <p className="mp-feature-lead">
              จ่ายตามการใช้งานจริงด้วยแพ็ก MDM credit — ไม่ต้องผูก subscription รายเดือนในรอบ pilot นี้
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
                  <a className="mp-btn mp-btn-ghost mp-pack-cta" href="/register">
                    เริ่มด้วยแพ็กนี้
                  </a>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="mp-section mp-faq" id="faq" aria-labelledby="faq-heading">
          <div className="mp-section-inner">
            <h2 id="faq-heading">FAQ</h2>
            <input
              className="mp-faq-search"
              type="search"
              placeholder="ค้นหา FAQ"
              aria-label="ค้นหา FAQ"
              value={faqQuery}
              onChange={(event) => setFaqQuery(event.target.value)}
            />
            <div className="mp-faq-list">
              {faqItems.map((item) => (
                <details key={item.q} className="mp-faq-item">
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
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
      </main>

      <footer className="mp-footer">
        <p className="mp-footer-brand">MB-Pay</p>
        <p className="mp-footer-tagline">
          จัดการร้านผ่อนมือถือในที่เดียว — สัญญา เก็บงวด จนถึงล็อกเครื่อง
        </p>
        <nav className="mp-footer-links" aria-label="ท้ายหน้า">
          <a href="/register">สมัครร้าน</a>
          <a href="/login">เข้าสู่ระบบ</a>
          <a href="/privacy">นโยบายความเป็นส่วนตัว</a>
        </nav>
      </footer>

      <aside className="mp-sticky-bar" aria-label="สมัครด่วน">
        <a className="mp-btn mp-btn-primary mp-sticky-main" href="/register">
          สมัครสมาชิกร้าน
        </a>
        <a className="mp-btn mp-btn-ghost mp-sticky-secondary" href="#pricing">
          ดูราคา
        </a>
      </aside>
    </div>
  );
}