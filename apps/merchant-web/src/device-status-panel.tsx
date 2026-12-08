import { useCallback, useEffect, useState } from 'react';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest } from './api';
import { DeviceCommandHistory } from './device-command-history';
import { DeviceCommandPanel } from './device-command-panel';
import { DeviceRecoveryPanel } from './device-recovery-panel';
import { formatBangkokDateTime } from './format-bangkok-datetime';
import { displayStatus } from './i18n';
import { useI18n } from './i18n-context';
import { openFreeMap } from './open-free-map';
import { Alert, Button, Section } from './ui';
import { MIP_STACK, MIP_TOKENS } from './ui/theme';

export type LastKnownLocation = {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  source: string;
  capturedAt: string;
};

export type DeviceDashboard = {
  id: string;
  platform: string;
  status: string;
  enrollmentStatus: string;
  desiredPresentation: string;
  platformState: string;
  policyVersion: number;
  lastHeartbeatAt: string | null;
  agentReady: boolean;
  lastKnownLocation?: LastKnownLocation | null;
  locationUpdatedAt?: string | null;
  lastCommand?: {
    id: string;
    type: string;
    status: string;
    resultCode: string | null;
    ackedAt: string | null;
  } | null;
  maskedImei: string | null;
};

type LocationHistorySample = {
  id: string;
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  source: string;
  capturedAt: string;
};

export function DeviceStatusPanel({ deviceId }: { deviceId: string }) {
  const { t } = useI18n();
  const [dash, setDash] = useState<DeviceDashboard | null>(null);
  const [history, setHistory] = useState<LocationHistorySample[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showCommands, setShowCommands] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const data = await apiRequest<DeviceDashboard>(`/api/v1/devices/${deviceId}`);
      setDash(data);
      setError(null);
      try {
        const hist = await apiRequest<{ samples: LocationHistorySample[] }>(
          `/api/v1/devices/${deviceId}/location-history`,
        );
        setHistory(hist.samples);
      } catch {
        setHistory(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('deviceStatus.loadFailed'));
    }
  }, [deviceId, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const loc = dash?.lastKnownLocation;

  return (
    <>
      <Section title={t('deviceStatus.title')}>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {dash ? (
          <Stack component="dl" spacing={MIP_STACK.section} sx={{ maxWidth: MIP_TOKENS.formMax }}>
            <div>
              <dt>{t('deviceStatus.desired')}</dt>
              <dd>{displayStatus(t, 'presentation', dash.desiredPresentation)}</dd>
            </div>
            <div>
              <dt>{t('deviceStatus.platform')}</dt>
              <dd>{displayStatus(t, 'enforcement', dash.platformState)}</dd>
            </div>
            <div>
              <dt>{t('deviceStatus.policyVersion')}</dt>
              <dd>{dash.policyVersion}</dd>
            </div>
            <div>
              <dt>{t('deviceStatus.heartbeat')}</dt>
              <dd>
                {formatBangkokDateTime(dash.lastHeartbeatAt) ??
                  t('deviceStatus.heartbeatNever')}
              </dd>
            </div>
            <div>
              <dt>{t('deviceStatus.lastKnownLocation')}</dt>
              <dd>
                <Stack spacing={MIP_STACK.actions}>
                  <span>
                    {loc
                      ? `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)} · ${displayStatus(
                          t,
                          'location',
                          loc.source,
                        )} · ±${loc.accuracyMeters ?? '?'}m · ${formatBangkokDateTime(loc.capturedAt) ?? loc.capturedAt}`
                      : t('deviceStatus.lastKnownLocationNone')}
                  </span>
                  {loc ? (
                    <Button type="button" onClick={() => openFreeMap(loc.lat, loc.lng)}>
                      {t('deviceStatus.openMap')}
                    </Button>
                  ) : null}
                </Stack>
              </dd>
            </div>
            <div>
              <dt>{t('deviceStatus.lastCommand')}</dt>
              <dd>
                {dash.lastCommand
                  ? `${displayStatus(t, 'command', dash.lastCommand.type)} · ${displayStatus(
                      t,
                      'commandStatus',
                      dash.lastCommand.status,
                    )}${
                      dash.lastCommand.resultCode ? ` · ${dash.lastCommand.resultCode}` : ''
                    }`
                  : t('deviceStatus.lastCommandNone')}
              </dd>
            </div>
            <div>
              <dt>{t('deviceStatus.imei')}</dt>
              <dd>{dash.maskedImei ?? '—'}</dd>
            </div>
            <Stack direction="row" spacing={MIP_STACK.actions}>
              <Button type="button" onClick={() => setShowCommands((v) => !v)}>
                {t('deviceStatus.showCommandHistory')}
              </Button>
            </Stack>
          </Stack>
        ) : !error ? (
          <p>{t('deviceStatus.loading')}</p>
        ) : null}
      </Section>
      {history && history.length > 0 ? (
        <Section title={t('deviceStatus.locationHistory')}>
          <ul>
            {history.slice(0, 20).map((s) => (
              <li key={s.id}>
                {s.lat.toFixed(5)}, {s.lng.toFixed(5)} · {displayStatus(t, 'location', s.source)} ·{' '}
                {formatBangkokDateTime(s.capturedAt) ?? s.capturedAt}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {showCommands ? <DeviceCommandHistory deviceId={deviceId} /> : null}
      <DeviceCommandPanel
        deviceId={deviceId}
        agentReady={dash?.agentReady ?? false}
        onEnqueued={() => void refresh()}
      />
      <DeviceRecoveryPanel deviceId={deviceId} onSubmitted={() => void refresh()} />
    </>
  );
}
