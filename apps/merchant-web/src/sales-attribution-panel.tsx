import { FormEvent, useCallback, useEffect, useState } from 'react';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest } from './api';
import { useI18n } from './i18n-context';
import { Alert, Button, FormField, Input, Section, Spinner } from './ui';
import { MIP_STACK } from './ui/theme';

type Attribution = {
  agentNumber: string;
  boundAt: string;
  boundVia: string;
} | null;

export function SalesAttributionPanel({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [attr, setAttr] = useState<Attribution>(null);
  const [inviteCode, setInviteCode] = useState('');
  const [saving, setSaving] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const row = await apiRequest<Attribution>('/api/v1/tenants/me/sales-attribution');
      setAttr(row);
      onError(null);
    } catch (err) {
      onError(
        err instanceof ApiError ? apiError(err.message) : t('salesAttr.loadFailed'),
      );
    } finally {
      setLoading(false);
    }
  }, [apiError, onError, t]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function onClaim(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/v1/tenants/me/sales-attribution/claim', {
        method: 'POST',
        body: JSON.stringify({ inviteCode }),
      });
      setInviteCode('');
      await reload();
    } catch (err) {
      onError(
        err instanceof ApiError ? apiError(err.message) : t('salesAttr.saveFailed'),
      );
    } finally {
      setSaving(false);
    }
  }

  async function onBackfill() {
    setSaving(true);
    try {
      await apiRequest('/api/v1/tenants/me/sales-attribution/backfills', {
        method: 'POST',
      });
      onError(null);
    } catch (err) {
      onError(
        err instanceof ApiError ? apiError(err.message) : t('salesAttr.saveFailed'),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title={t('salesAttr.title')}>
      {loading ? (
        <Spinner />
      ) : attr ? (
        <Stack spacing={MIP_STACK.form}>
          <p>
            {t('salesAttr.bound')}: {attr.agentNumber}
          </p>
          <Button type="button" variant="secondary" disabled={saving} onClick={() => void onBackfill()}>
            {t('salesAttr.requestBackfill')}
          </Button>
        </Stack>
      ) : (
        <form onSubmit={onClaim}>
          <Stack spacing={MIP_STACK.form}>
            <Alert tone="info">{t('salesAttr.unbound')}</Alert>
            <FormField label={t('salesAttr.inviteCode')} htmlFor="sales-attr-invite">
              <Input
                id="sales-attr-invite"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                required
              />
            </FormField>
            <Button type="submit" disabled={saving}>
              {t('salesAttr.claim')}
            </Button>
          </Stack>
        </form>
      )}
    </Section>
  );
}
