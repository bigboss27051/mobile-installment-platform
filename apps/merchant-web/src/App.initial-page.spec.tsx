import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { I18nProvider } from './i18n-context';
import { INITIAL_PAGE_KEY } from './marketing/initial-page';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function jsonResponse(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('App initial page after register', () => {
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

  it('opens shop setup when initial page flag is set', async () => {
    localStorage.setItem('mip.staff.accessToken', 'token');
    sessionStorage.setItem(INITIAL_PAGE_KEY, 'shopSetup');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(() => jsonResponse(200, { data: null }));

    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nProvider>
          <App />
        </I18nProvider>,
      );
    });

    expect(sessionStorage.getItem(INITIAL_PAGE_KEY)).toBeNull();
    expect(container.textContent).toMatch(/ตั้งค่าร้าน|Shop setup|พร้อมเปิดร้าน|เช็กลิสต์/i);
  });
});
