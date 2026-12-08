import { useCallback, useEffect, useState } from 'react';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest } from './api';
import { formatBangkokDateTime } from './format-bangkok-datetime';
import { displayStatus } from './i18n';
import { useI18n } from './i18n-context';
import { Alert, Button, Section } from './ui';
import { MIP_STACK } from './ui/theme';

type CommandHistoryItem = {
  id: string;
  type: string;
  status: string;
  resultCode: string | null;
  reason: string;
  createdAt: string;
  ackedAt: string | null;
};

type CommandsPage = {
  items: CommandHistoryItem[];
  nextCursor: string | null;
};

export function DeviceCommandHistory({ deviceId }: { deviceId: string }) {
  const { t } = useI18n();
  const [items, setItems] = useState<CommandHistoryItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(
    async (cursor?: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ limit: '20' });
        if (cursor) {
          qs.set('cursor', cursor);
        }
        const page = await apiRequest<CommandsPage>(
          `/api/v1/devices/${deviceId}/commands?${qs.toString()}`,
        );
        setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
        setLoaded(true);
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : t('deviceStatus.commandHistoryFailed'),
        );
      } finally {
        setLoading(false);
      }
    },
    [deviceId, t],
  );

  useEffect(() => {
    void load(null);
  }, [load]);

  return (
    <Section title={t('deviceStatus.commandHistory')}>
      <Stack spacing={MIP_STACK.section}>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {loaded && !error && items.length === 0 ? (
          <p>{t('deviceStatus.commandHistoryEmpty')}</p>
        ) : null}
        {items.length > 0 ? (
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                {displayStatus(t, 'command', item.type)} ·{' '}
                {displayStatus(t, 'commandStatus', item.status)}
                {item.resultCode ? ` · ${item.resultCode}` : ''} ·{' '}
                {formatBangkokDateTime(item.createdAt) ?? item.createdAt}
                {item.reason ? ` · ${item.reason}` : ''}
              </li>
            ))}
          </ul>
        ) : null}
        {nextCursor ? (
          <Button
            type="button"
            disabled={loading}
            onClick={() => void load(nextCursor)}
          >
            {t('deviceStatus.commandHistoryLoadMore')}
          </Button>
        ) : null}
      </Stack>
    </Section>
  );
}
