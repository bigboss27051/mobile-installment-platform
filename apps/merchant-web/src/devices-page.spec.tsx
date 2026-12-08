import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DevicesPage } from './devices-page';
import { I18nProvider } from './i18n-context';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('DevicesPage', () => {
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

  it('shows open-map only when lastKnownLocation is present', async () => {
    vi.stubGlobal('fetch', fetchMock);
    const openSpy = vi.fn();
    vi.stubGlobal('open', openSpy);
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: '705f8cff-0000-4000-8000-000000000001',
              platform: 'ANDROID',
              status: 'ACTIVE',
              enrollmentStatus: 'COMPLETED',
              desiredPresentation: 'LOCK',
              platformState: 'LOCK_TASK',
              lastHeartbeatAt: '2026-11-21T12:00:00.000Z',
              maskedImei: '••••1234',
              lastKnownLocation: {
                lat: 13.7563,
                lng: 100.5018,
                accuracyMeters: 120,
                source: 'NETWORK',
                capturedAt: '2026-11-21T12:00:00.000Z',
              },
            },
            {
              id: '705f8cff-0000-4000-8000-000000000002',
              platform: 'ANDROID',
              status: 'ACTIVE',
              enrollmentStatus: 'COMPLETED',
              desiredPresentation: 'NONE',
              platformState: 'NONE',
              lastHeartbeatAt: null,
              maskedImei: '••••5678',
              lastKnownLocation: null,
            },
          ],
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
          <DevicesPage onError={() => undefined} apiError={(m) => m} />
        </I18nProvider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('เปิดแผนที่');
    expect(container.textContent).toContain('ไม่มีตำแหน่ง');
    const mapButtons = Array.from(container.querySelectorAll('button')).filter(
      (b) => b.textContent === 'เปิดแผนที่',
    );
    expect(mapButtons).toHaveLength(1);
    await act(async () => {
      mapButtons[0].click();
    });
    expect(openSpy).toHaveBeenCalledWith(
      'https://www.google.com/maps?q=13.7563,100.5018',
      '_blank',
      'noopener,noreferrer',
    );
    expect(container.textContent).not.toContain('705f8cff-0000-4000-8000-000000000001');
  });
});
