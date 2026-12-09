import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { INITIAL_PAGE_KEY } from './initial-page';
import { RegisterPage } from './register-page';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function jsonResponse(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('RegisterPage', () => {
  let root: Root;
  const fetchMock = vi.fn();

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    document.body.innerHTML = '';
    localStorage.clear();
    sessionStorage.clear();
    fetchMock.mockClear();
    vi.unstubAllGlobals();
  });

  it('blocks submit without PDPA acceptance', async () => {
    vi.stubGlobal('fetch', fetchMock);
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<RegisterPage onRegistered={() => undefined} />);
    });

    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(container.textContent).toContain('กรุณายอมรับนโยบายความเป็นส่วนตัวก่อนสมัคร');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('registers, stores token, and sets shopSetup initial page', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(() =>
      jsonResponse(201, {
        data: { accessToken: 'new-owner-token', refreshToken: 'new-owner-refresh' },
      }),
    );
    const onRegistered = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<RegisterPage onRegistered={onRegistered} />);
    });

    const set = (id: string, value: string) => {
      const input = container.querySelector(`#${id}`) as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    await act(async () => {
      set('reg-tenant', 'ร้านทดสอบ');
      set('reg-branch', 'Main Branch');
      set('reg-owner', 'เจ้าของ');
      set('reg-email', 'owner@shop.test');
      set('reg-password', 'Password1!');
      const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
      checkbox.click();
    });

    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(fetchMock).toHaveBeenCalled();
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.tenantName).toBe('ร้านทดสอบ');
    expect(body.branchName).toBe('Main Branch');
    expect(body.branchCode).toMatch(/^main-branch-/);
    expect(body.ownerEmail).toBe('owner@shop.test');
    expect(localStorage.getItem('mip.staff.accessToken')).toBe('new-owner-token');
    expect(localStorage.getItem('mip.staff.refreshToken')).toBe('new-owner-refresh');
    expect(sessionStorage.getItem(INITIAL_PAGE_KEY)).toBe('shopSetup');
    expect(onRegistered).toHaveBeenCalledWith('new-owner-token');
  });
});
