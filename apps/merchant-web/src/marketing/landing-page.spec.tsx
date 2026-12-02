import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { LandingPage } from './landing-page';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('LandingPage', () => {
  let root: Root;

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    document.body.innerHTML = '';
  });

  it('shows MB-Pay brand, product sections, and highlighted credit packs', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<LandingPage />);
    });

    expect(container.textContent).toContain('MB-Pay');
    expect(container.textContent).toContain('ขายผ่อนครบวงจร');
    expect(container.textContent).toContain('MB-Pay สรุปใน 1 นาที');
    expect(container.textContent).toContain('หนึ่งวันของร้านผ่อน กับ MB-Pay');
    expect(container.textContent).toContain('ให้ LINE ช่วยตามค่างวด');
    expect(container.textContent).toContain('ปล่อยเครื่องผ่อนได้มั่นใจขึ้น');
    expect(container.textContent).toContain('เหมาะกับร้านมือถือแบบไหน');
    expect(container.textContent).toContain('จดสมุด/Excel กับใช้ MB-Pay');
    expect(container.textContent).toContain('ข้อมูลลูกค้าของร้าน อยู่กับร้าน');
    expect(container.textContent).toContain('FAQ');
    expect(container.querySelector('#lock')).toBeTruthy();
    expect(container.querySelector('.mp-sticky-bar')).toBeTruthy();
    expect(container.textContent).toContain('ราคาชัด จ่ายตามแพ็กเครดิต');
    expect(container.textContent).toContain('แพ็ก 30 เครดิต');
    expect(container.textContent).toContain('แพ็ก 100 เครดิต (+12%)');
    expect(container.textContent).toContain('แพ็ก 300 เครดิต (+13%)');
    expect(container.textContent).toContain('แพ็ก 1000 เครดิต (+16%)');
    expect(container.textContent).toContain('270');
    expect(container.querySelector('a[href="/register"]')).toBeTruthy();
  });
});
