import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeviceCommandHistory } from './device-command-history';
import { I18nProvider } from './i18n-context';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DEVICE_ID = '705f8cff-0000-4000-8000-000000000001';
const CMD_ID = 'a1b2c3d4-0000-4000-8000-000000000099';

describe('DeviceCommandHistory', () => {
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

  it('renders success/fail/waiting labels and loads more with cursor', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              items: [
                {
                  id: CMD_ID,
                  type: 'START_PACKAGE_SUSPEND',
                  status: 'ACKED_SUCCESS',
                  resultCode: 'OK',
                  reason: 'overdue',
                  createdAt: '2026-11-21T14:00:00.000Z',
                  ackedAt: '2026-11-21T14:01:00.000Z',
                },
                {
                  id: 'b2c3d4e5-0000-4000-8000-000000000088',
                  type: 'START_LOCK_TASK',
                  status: 'ACKED_FAILED',
                  resultCode: 'POLICY_DENIED',
                  reason: 'test',
                  createdAt: '2026-11-21T13:00:00.000Z',
                  ackedAt: '2026-11-21T13:01:00.000Z',
                },
                {
                  id: 'c3d4e5f6-0000-4000-8000-000000000077',
                  type: 'STOP_PACKAGE_SUSPEND',
                  status: 'QUEUED',
                  resultCode: null,
                  reason: 'unlock',
                  createdAt: '2026-11-21T15:00:00.000Z',
                  ackedAt: null,
                },
              ],
              nextCursor: 'cursor-page-2',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              items: [
                {
                  id: 'd4e5f6a7-0000-4000-8000-000000000066',
                  type: 'STOP_LOCK_TASK',
                  status: 'SENT',
                  resultCode: null,
                  reason: 'more',
                  createdAt: '2026-11-21T12:00:00.000Z',
                  ackedAt: null,
                },
              ],
              nextCursor: null,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(
        <I18nProvider>
          <DeviceCommandHistory deviceId={DEVICE_ID} />
        </I18nProvider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('สำเร็จ');
    expect(container.textContent).toContain('ไม่สำเร็จ');
    expect(container.textContent).toContain('รอ');
    expect(container.textContent).toContain('ระงับแอป');
    expect(container.textContent).not.toContain(CMD_ID);
    expect(container.textContent).not.toContain(DEVICE_ID);

    const loadMore = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('โหลดเพิ่ม'),
    );
    expect(loadMore).toBeTruthy();
    await act(async () => {
      loadMore?.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondUrl = String(fetchMock.mock.calls[1][0]);
    expect(secondUrl).toContain('/commands');
    expect(secondUrl).toContain('cursor=cursor-page-2');
  });
});
