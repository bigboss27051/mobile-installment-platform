import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlansPage } from './plans-page';
import { I18nProvider } from './i18n-context';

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

const inUsePlan = {
  id: 'plan-1',
  code: 'FLAT-6',
  name: 'ผ่อน 6 เดือน',
  interestMethod: 'FLAT',
  annualRate: '12.00',
  termMonths: 6,
  active: true,
  inUse: true,
};

describe('PlansPage', () => {
  let root: Root;
  const fetchMock = vi.fn();

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    vi.unstubAllGlobals();
  });

  it('lists plans, creates FLAT plan, and locks financial fields when in use', async () => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
    });

    let listed = [inUsePlan];
    fetchMock.mockImplementation((input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.includes('/api/v1/installment-plans') && method === 'GET') {
        return jsonResponse(200, { data: listed });
      }
      if (url.includes('/api/v1/installment-plans') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        expect(body).toMatchObject({
          code: 'FLAT-10',
          name: 'ผ่อน 10 เดือน',
          interestMethod: 'FLAT',
          annualRate: '15.00',
          termMonths: 10,
        });
        const created = {
          id: 'plan-2',
          code: 'FLAT-10',
          name: 'ผ่อน 10 เดือน',
          interestMethod: 'FLAT',
          annualRate: '15.00',
          termMonths: 10,
          active: true,
          inUse: false,
        };
        listed = [inUsePlan, created];
        return jsonResponse(200, { data: created });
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
          <PlansPage onError={() => undefined} apiError={(m) => m} />
        </I18nProvider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('แผนผ่อน');
    expect(container.textContent).toContain('ผ่อน 6 เดือน');
    expect(container.textContent).toContain('FLAT-6');
    expect(container.textContent).not.toContain('plan-1');

    const setNativeValue = (el: HTMLInputElement | HTMLSelectElement, value: string) => {
      const proto = Object.getPrototypeOf(el) as HTMLInputElement;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      descriptor?.set?.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    await act(async () => {
      setNativeValue(container.querySelector('#plan-code') as HTMLInputElement, 'FLAT-10');
      setNativeValue(container.querySelector('#plan-name') as HTMLInputElement, 'ผ่อน 10 เดือน');
      setNativeValue(container.querySelector('#plan-rate') as HTMLInputElement, '15.00');
      setNativeValue(container.querySelector('#plan-months') as HTMLInputElement, '10');
      setNativeValue(container.querySelector('#plan-method') as HTMLSelectElement, 'FLAT');
    });

    await act(async () => {
      const form = container.querySelector('form') as HTMLFormElement;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(container.textContent).toContain('FLAT-10');

    await act(async () => {
      const editBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('แก้ไข'),
      ) as HTMLButtonElement;
      editBtn.click();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('แผนนี้ถูกใช้ในใบสมัครแล้ว');
    expect((container.querySelector('#edit-plan-code') as HTMLInputElement).disabled).toBe(true);
    expect((container.querySelector('#edit-plan-rate') as HTMLInputElement).disabled).toBe(true);
    expect((container.querySelector('#edit-plan-months') as HTMLInputElement).disabled).toBe(true);
    expect((container.querySelector('#edit-plan-method') as HTMLSelectElement).disabled).toBe(
      true,
    );
  });
});
