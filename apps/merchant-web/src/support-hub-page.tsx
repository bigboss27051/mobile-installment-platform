import { FormEvent, useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest, setSupportSessionId } from './api';
import { useI18n } from './i18n-context';
import { displayStatus } from './i18n';
import { Alert, Button, FormField, Input, Page, Section, Spinner, Table } from './ui';
import { MIP_STACK } from './ui/theme';

export type SupportSessionActive = {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  reason: string;
  createdAt: string;
  expiresAt: string;
};

type TenantRow = {
  id: string;
  name: string;
  slug: string;
  status: string;
  ownerEmail: string | null;
};

export function SupportHubPage({
  onError,
  apiError,
  onSessionChange,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
  onSessionChange: (session: SupportSessionActive | null) => void;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<TenantRow[] | null>(null);
  const [reason, setReason] = useState('');
  const [selected, setSelected] = useState<TenantRow | null>(null);
  const [opening, setOpening] = useState(false);

  const search = useCallback(async () => {
    try {
      const data = await apiRequest<TenantRow[]>(
        `/api/v1/support/tenants?q=${encodeURIComponent(q.trim())}`,
      );
      setRows(data);
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('support.loadFailed'));
      setRows([]);
    }
  }, [apiError, onError, q, t]);

  useEffect(() => {
    void search();
  }, []);

  async function openSession(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setOpening(true);
    try {
      const session = await apiRequest<SupportSessionActive>('/api/v1/support/sessions', {
        method: 'POST',
        body: JSON.stringify({ tenantId: selected.id, reason }),
      });
      setSupportSessionId(session.id);
      onSessionChange(session);
      setReason('');
      setSelected(null);
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('support.openFailed'));
    } finally {
      setOpening(false);
    }
  }

  return (
    <Page title={t('support.title')}>
      <Stack spacing={MIP_STACK.section}>
        <Alert tone="info">{t('support.hubNote')}</Alert>
        <Section title={t('support.searchSection')}>
          <Box
            sx={{
              display: 'flex',
              flexDirection: { xs: 'column', sm: 'row' },
              gap: MIP_STACK.actions,
              mb: 2,
              alignItems: { sm: 'flex-end' },
            }}
          >
            <FormField label={t('support.searchLabel')} htmlFor="support-search-q">
              <Input
                id="support-search-q"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t('support.searchPlaceholder')}
              />
            </FormField>
            <Button type="button" onClick={() => void search()}>
              {t('support.search')}
            </Button>
          </Box>
          {rows === null ? (
            <Spinner />
          ) : rows.length === 0 ? (
            <Alert tone="info">{t('support.empty')}</Alert>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>{t('support.colName')}</th>
                  <th>{t('support.colSlug')}</th>
                  <th>{t('support.colStatus')}</th>
                  <th>{t('support.colOwner')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.name}</td>
                    <td>{row.slug}</td>
                    <td>{displayStatus(t, 'tenant', row.status)}</td>
                    <td>{row.ownerEmail ?? '—'}</td>
                    <td>
                      <Button type="button" onClick={() => setSelected(row)}>
                        {t('support.assist')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Section>
        {selected ? (
          <Section title={t('support.openSection')}>
            <form onSubmit={(e) => void openSession(e)}>
              <Stack spacing={2} sx={{ maxWidth: 480 }}>
                <Alert tone="info">
                  {t('support.assistingShop')}: {selected.name} ({selected.slug})
                </Alert>
                <FormField label={t('support.reason')} htmlFor="support-session-reason">
                  <Input
                    id="support-session-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    required
                  />
                </FormField>
                <Box sx={{ display: 'flex', gap: MIP_STACK.actions }}>
                  <Button type="submit" disabled={opening}>
                    {opening ? t('support.opening') : t('support.openSession')}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setSelected(null)}>
                    {t('support.cancel')}
                  </Button>
                </Box>
              </Stack>
            </form>
          </Section>
        ) : null}
      </Stack>
    </Page>
  );
}
