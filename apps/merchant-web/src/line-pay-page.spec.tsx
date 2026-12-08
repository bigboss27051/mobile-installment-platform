import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinePayPage } from './line-pay-page';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function jsonResponse(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('LinePayPage', () => {
  let root: Root;
  const fetchMock = vi.fn();

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('shows NEXT and OUTSTANDING choices from GET session', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        data: {
          merchantName: 'ร้านทดสอบ',
          consumed: false,
          contracts: [
            {
              contractId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
              contractNumber: 'C000001',
              statusLabel: 'เปิดใช้งาน',
              nextDueAmount: '1500.00',
              nextDueDate: '2026-12-15',
              outstandingBalance: '4500.00',
              currency: 'THB',
            },
          ],
        },
      }),
    );

    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<LinePayPage sessionToken="tok-1" />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('C000001');
    expect(container.textContent).toContain('งวดถัดไป · ฿1500.00');
    expect(container.textContent).toContain('ทั้งยอดค้าง · ฿4500.00');
    expect(container.textContent).not.toContain(
      'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    );
  });

  it('POSTs amountChoice and shows PromptPay image when qrPayload has png url', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'POST' || url.includes('/payment-intents')) {
        return jsonResponse(200, {
          data: {
            id: 'pi-1',
            status: 'AWAITING_PROVIDER',
            amount: '1500.00',
            qrPayload: { imageUrlPng: 'https://example.test/qr.png' },
          },
        });
      }
      return jsonResponse(200, {
        data: {
          merchantName: 'ร้านทดสอบ',
          consumed: false,
          contracts: [
            {
              contractId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
              contractNumber: 'C000001',
              statusLabel: 'เปิดใช้งาน',
              nextDueAmount: '1500.00',
              nextDueDate: '2026-12-15',
              outstandingBalance: '4500.00',
              currency: 'THB',
            },
          ],
        },
      });
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<LinePayPage sessionToken="tok-1" />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const nextBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('งวดถัดไป'),
    );
    expect(nextBtn).toBeTruthy();
    await act(async () => {
      nextBtn!.click();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const img = container.querySelector('img[alt="PromptPay QR"]') as HTMLImageElement | null;
    expect(img?.src).toBe('https://example.test/qr.png');
    expect(container.textContent).toContain(
      'ยังไม่ถือว่าจ่ายจนกว่าผู้ให้บริการยืนยัน',
    );
    const postCall = fetchMock.mock.calls.find(
      (call) =>
        typeof call[0] === 'string' &&
        String(call[0]).includes('/payment-intents') &&
        (call[1] as RequestInit | undefined)?.method === 'POST',
    );
    expect(postCall).toBeTruthy();
    expect(JSON.parse((postCall![1] as RequestInit).body as string)).toEqual({
      contractId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      amountChoice: 'NEXT',
    });
    expect(container.textContent).toContain('อัปโหลดสลิปหากยังไม่ยืนยัน');
  });

  it('in mode=slip loads awaiting intents and uploads file to slip endpoint', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/awaiting-intents')) {
        return jsonResponse(200, {
          data: {
            intents: [
              {
                intentId: '11111111-1111-4111-8111-111111111111',
                contractNumber: 'C000001',
                amount: '1500.00',
                currency: 'THB',
                expiresAt: new Date(Date.now() + 60_000).toISOString(),
                statusLabel: 'รอชำระ',
              },
            ],
          },
        });
      }
      if (url.includes('/slip') && init?.method === 'POST') {
        return jsonResponse(200, {
          data: { amount: '1500.00', status: 'SUCCEEDED', replay: false },
        });
      }
      return jsonResponse(500, { error: { message: 'unexpected' } });
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<LinePayPage sessionToken="tok-1" mode="slip" />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('อัปโหลดสลิป');
    expect(container.textContent).toContain('C000001');
    expect(container.textContent).toContain('฿1500.00');
    expect(container.textContent).not.toContain(
      '11111111-1111-4111-8111-111111111111',
    );

    const fileInput = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    const file = new File([new Uint8Array([1, 2, 3])], 'slip.jpg', {
      type: 'image/jpeg',
    });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', {
        value: [file],
        configurable: true,
      });
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const submit = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('ส่งสลิป'),
    );
    expect(submit).toBeTruthy();
    await act(async () => {
      submit!.click();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const slipCall = fetchMock.mock.calls.find(
      (call) =>
        String(call[0]).includes('/slip') &&
        (call[1] as RequestInit | undefined)?.method === 'POST',
    );
    expect(slipCall).toBeTruthy();
    expect(container.textContent).toContain('รับชำระแล้ว');
  });
});
