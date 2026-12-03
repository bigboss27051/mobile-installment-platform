import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaymentSettingsPage } from './payment-settings-page';
import { I18nProvider } from './i18n-context';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function jsonResponse(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('PaymentSettingsPage', () => {
  let root: Root;
  const fetchMock = vi.fn();

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    vi.unstubAllGlobals();
  });

  it('loads disconnected state and saves PromptPay mobile', async () => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
    });
    fetchMock.mockImplementation((input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/v1/payment-account') && (!init || init.method === 'GET')) {
        return jsonResponse(200, {
          data: {
            status: 'DISCONNECTED',
            mobileMasked: null,
            displayName: null,
            ready: false,
          },
        });
      }
      if (url.includes('/api/v1/payment-account') && init?.method === 'PUT') {
        return jsonResponse(200, {
          data: {
            status: 'CONNECTED',
            mobileMasked: '08****5678',
            displayName: 'ร้านทดสอบ',
            ready: true,
          },
        });
      }
      return jsonResponse(500, { error: { message: 'unexpected' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(
        <I18nProvider>
          <PaymentSettingsPage onError={() => undefined} apiError={(m) => m} />
        </I18nProvider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('การชำระเงิน');
    expect(container.textContent).toContain('ยังไม่ได้ตั้งค่า PromptPay');

    const mobile = container.querySelector('#pp-mobile') as HTMLInputElement;
    const name = container.querySelector('#pp-display-name') as HTMLInputElement;
    const form = mobile.closest('form')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

    await act(async () => {
      setter?.call(mobile, '0812345678');
      mobile.dispatchEvent(new Event('input', { bubbles: true }));
      setter?.call(name, 'ร้านทดสอบ');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/payment-account'),
      expect.objectContaining({ method: 'PUT' }),
    );
    expect(container.textContent).toContain('พร้อมรับเงิน');
  });
});
