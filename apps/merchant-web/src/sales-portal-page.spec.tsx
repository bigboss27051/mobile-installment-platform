import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from './i18n-context';
import { SalesPortalPage } from './sales-portal-page';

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

describe('SalesPortalPage', () => {
  let root: Root;
  let container: HTMLDivElement;
  const fetchMock = vi.fn();

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it('shows agent number and not a UUID as primary label', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes('/sales/me/attributions')) {
        return jsonResponse(200, { data: [] });
      }
      if (url.includes('/sales/me/commissions')) {
        return jsonResponse(200, { data: [] });
      }
      if (url.includes('/sales/me/withdrawals')) {
        return jsonResponse(200, { data: [] });
      }
      if (url.includes('/sales/me')) {
        return jsonResponse(200, {
          data: {
            agentNumber: 'SA000001',
            email: 'sale@example.com',
            fullName: 'Sale One',
            applicationStatus: 'APPROVED',
            commissionRatePercent: '10.00',
            inviteCode: 'SALE-AB12CD',
            suspended: false,
            availableThb: '500.00',
            pendingWithdrawThb: '0.00',
            bankName: null,
            bankAccountNumber: null,
            bankAccountName: null,
          },
        });
      }
      return jsonResponse(404, { error: { message: 'missing' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nProvider>
          <SalesPortalPage onError={() => undefined} apiError={(m) => m} />
        </I18nProvider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('SA000001');
    expect(container.textContent).toContain('SALE-AB12CD');
    expect(container.textContent).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-/i,
    );
  });
});
