import { useEffect, useState } from 'react';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest } from './api';
import { DeviceStatusPanel } from './device-status-panel';
import { displayStatus } from './i18n';
import { useI18n } from './i18n-context';
import { formatBangkokDateTime } from './format-bangkok-datetime';
import { openFreeMap } from './open-free-map';
import { EmptyState, Page, Section, Spinner, Table } from './ui';
import { MIP_STACK } from './ui/theme';

type LastKnownLocation = {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  source: string;
  capturedAt: string;
};

type DeviceRow = {
  id: string;
  platform: string;
  status: string;
  enrollmentStatus: string;
  desiredPresentation: string;
  platformState: string;
  lastHeartbeatAt: string | null;
  maskedImei: string | null;
  lastKnownLocation?: LastKnownLocation | null;
};

export function DevicesPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<DeviceRow[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const data = await apiRequest<DeviceRow[]>('/api/v1/devices');
        setRows(data);
        onError(null);
      } catch (err) {
        onError(err instanceof ApiError ? apiError(err.message) : t('devices.loadFailed'));
        setRows([]);
      }
    })();
  }, [apiError, onError, t]);

  return (
    <Page title={t('devices.title')}>
      <Section>
        {rows === null ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState>{t('devices.empty')}</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>{t('devices.colImei')}</th>
                <th>{t('devices.colPlatform')}</th>
                <th>{t('devices.colStatus')}</th>
                <th>{t('devices.colDesired')}</th>
                <th>{t('devices.colHeartbeat')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.maskedImei ?? '—'}</td>
                  <td>{displayStatus(t, 'platform', row.platform)}</td>
                  <td>{displayStatus(t, 'device', row.status)}</td>
                  <td>{displayStatus(t, 'presentation', row.desiredPresentation)}</td>
                  <td>
                    {formatBangkokDateTime(row.lastHeartbeatAt) ??
                      t('deviceStatus.heartbeatNever')}
                  </td>
                  <td>
                    <Stack direction="row" spacing={MIP_STACK.actions} sx={{ alignItems: 'center' }}>
                      <button type="button" onClick={() => setSelectedId(row.id)}>
                        {t('devices.open')}
                      </button>
                      {row.lastKnownLocation ? (
                        <button
                          type="button"
                          onClick={() =>
                            openFreeMap(
                              row.lastKnownLocation!.lat,
                              row.lastKnownLocation!.lng,
                            )
                          }
                        >
                          {t('devices.openMap')}
                        </button>
                      ) : (
                        <span>{t('devices.noLocation')}</span>
                      )}
                    </Stack>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>
      {selectedId ? <DeviceStatusPanel deviceId={selectedId} /> : null}
    </Page>
  );
}
