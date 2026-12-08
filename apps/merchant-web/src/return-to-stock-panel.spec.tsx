import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from './i18n-context';
import { ReturnToStockPanel } from './return-to-stock-panel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ReturnToStockPanel', () => {
  let root: Root;
  const fetchMock = vi.fn();

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    document.body.replaceChildren();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('requires a reason before posting', async () => {
    vi.stubGlobal('fetch', fetchMock);
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(
        <I18nProvider>
          <ReturnToStockPanel contractId="11111111-1111-4111-8111-111111111111" />
        </I18nProvider>,
      );
    });

    const form = container.querySelector('form');
    expect(form).toBeTruthy();
    await act(async () => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toMatch(/reason|เหตุผล/i);
  });

  it('posts return-to-stock with kind, reason, and Idempotency-Key', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            contractNumber: 'C000001',
            status: 'CLOSED',
            imeiStatus: 'AVAILABLE',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const onDone = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(
        <I18nProvider>
          <ReturnToStockPanel
            contractId="11111111-1111-4111-8111-111111111111"
            onDone={onDone}
          />
        </I18nProvider>,
      );
    });

    const kindSelect = container.querySelector('#return-to-stock-kind') as HTMLSelectElement;
    await act(async () => {
      kindSelect.value = 'REPOSSESS';
      kindSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const reason = container.querySelector('#return-to-stock-reason') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set;
      setter?.call(reason, 'lab repossess after default');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const form = container.querySelector('form');
    await act(async () => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/contracts/11111111-1111-4111-8111-111111111111/return-to-stock');
    expect(JSON.parse(String(init.body))).toEqual({
      reasonKind: 'REPOSSESS',
      reason: 'lab repossess after default',
    });
    const headers = new Headers(init.headers);
    expect(headers.get('Idempotency-Key')).toBeTruthy();
    expect(container.textContent).toMatch(/รับคืนเข้าสต็อกแล้ว|บันทึก/);
    expect(onDone).toHaveBeenCalled();
  });
});
