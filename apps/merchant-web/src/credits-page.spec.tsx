import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CreditsPage } from './credits-page';
import { I18nProvider } from './i18n-context';
import { setAccessToken } from './api';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function jsonResponse(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

/** Minimal JWT with MERCHANT_OWNER role (payload only; signature unused). */
function ownerToken(): string {
  const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ role: 'MERCHANT_OWNER' }));
  return `${header}.${payload}.sig`;
}

describe('CreditsPage', () => {
  let root: Root;
  const fetchMock = vi.fn();

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    setAccessToken(null);
    vi.unstubAllGlobals();
  });

  it('shows PromptPay QR image from pending purchase imageUrlPng', async () => {
    setAccessToken(ownerToken());
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/mdm-credits/wallet/txns')) {
        return jsonResponse(200, { data: [] });
      }
      if (url.includes('/mdm-credits/wallet')) {
        return jsonResponse(200, {
          data: { availableCredits: 0, reservedCredits: 0, lowBalance: true },
        });
      }
      if (url.includes('/mdm-credits/packages')) {
        return jsonResponse(200, { data: [] });
      }
      if (url.includes('/mdm-credits/purchases/pending')) {
        return jsonResponse(200, {
          data: {
            id: 'pur-1',
            packageNameTh: 'แพ็ก 30 เครดิต',
            totalCredits: 30,
            priceThb: '8100.00',
            status: 'AWAITING_PROVIDER',
            qrPayload: {
              type: 'promptpay',
              amount: '8100.00',
              currency: 'THB',
              provider: 'stripe',
              imageUrlPng: 'https://qr.example.test/promptpay.png',
              imageUrlSvg: 'https://qr.example.test/promptpay.svg',
            },
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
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
          <CreditsPage onError={() => undefined} apiError={(m) => m} />
        </I18nProvider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const img = container.querySelector(
      'img[alt="PromptPay QR"]',
    ) as HTMLImageElement | null;
    expect(img?.src).toBe('https://qr.example.test/promptpay.png');
    expect(container.textContent).not.toContain('imageUrlPng');
  });
});
