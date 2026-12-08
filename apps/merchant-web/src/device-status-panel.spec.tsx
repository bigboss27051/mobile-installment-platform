import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeviceStatusPanel } from './device-status-panel';
import { I18nProvider } from './i18n-context';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('DeviceStatusPanel', () => {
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

  it('renders desired policy and heartbeat from GET /devices/:id', async () => {
    vi.stubGlobal('fetch', fetchMock);
    const openSpy = vi.fn();
    vi.stubGlobal('open', openSpy);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/location-history')) {
        return new Response(JSON.stringify({ data: { samples: [] } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/commands')) {
        return new Response(
          JSON.stringify({
            data: {
              items: [
                {
                  id: 'a1b2c3d4-0000-4000-8000-000000000099',
                  type: 'START_PACKAGE_SUSPEND',
                  status: 'ACKED_SUCCESS',
                  resultCode: null,
                  reason: 'lab',
                  createdAt: '2026-11-21T14:00:00.000Z',
                  ackedAt: '2026-11-21T14:01:00.000Z',
                },
              ],
              nextCursor: null,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          data: {
            id: '705f8cff-0000-4000-8000-000000000001',
            platform: 'ANDROID',
            status: 'ACTIVE',
            enrollmentStatus: 'COMPLETED',
            desiredPresentation: 'LOCK',
            platformState: 'LOCK_TASK',
            policyVersion: 4,
            lastHeartbeatAt: '2026-11-21T12:00:00.000Z',
            agentReady: true,
            lastKnownLocation: {
              lat: 13.7563,
              lng: 100.5018,
              accuracyMeters: 120,
              source: 'NETWORK',
              capturedAt: '2026-11-21T12:00:00.000Z',
            },
            maskedImei: '••••9999',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(
        <I18nProvider>
          <DeviceStatusPanel deviceId="705f8cff-0000-4000-8000-000000000001" />
        </I18nProvider>,
      );
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalled();
    expect(container.textContent).toContain('ล็อก');
    expect(container.textContent).toContain('ล็อกหน้าจอ');
    expect(container.textContent).toContain('21-Nov-2026 19:00:00');
    expect(container.textContent).toContain('13.75630');
    expect(container.textContent).toContain('เครือข่าย');
    expect(container.textContent).toContain('เปิดแผนที่');
    expect(container.textContent).not.toContain('705f8cff-0000-4000-8000-000000000001');

    const mapBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'เปิดแผนที่',
    );
    expect(mapBtn).toBeTruthy();
    await act(async () => {
      mapBtn?.click();
    });
    expect(openSpy).toHaveBeenCalledWith(
      'https://www.google.com/maps?q=13.7563,100.5018',
      '_blank',
      'noopener,noreferrer',
    );

    const historyBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'ประวัติคำสั่ง',
    );
    expect(historyBtn).toBeTruthy();
    await act(async () => {
      historyBtn?.click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.textContent).toContain('สำเร็จ');
    expect(container.textContent).toContain('ระงับแอป');
    expect(container.textContent).not.toContain('a1b2c3d4-0000-4000-8000-000000000099');
  });
});
