import { FormEvent, useState } from 'react';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest, withIdempotency } from './api';
import { useI18n } from './i18n-context';
import { Alert, Button, FormField, Input, Section, Select } from './ui';
import { MIP_TOKENS } from './ui/theme';

const REASON_KINDS = ['PAYOFF', 'REPOSSESS'] as const;
type ReasonKind = (typeof REASON_KINDS)[number];

export function ReturnToStockPanel({
  contractId,
  onDone,
}: {
  contractId: string;
  onDone?: () => void | Promise<void>;
}) {
  const { t, apiError } = useI18n();
  const [kind, setKind] = useState<ReasonKind>('PAYOFF');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      setError(t('returnToStock.needReason'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiRequest<{ contractNumber: string }>(
        `/api/v1/contracts/${contractId}/return-to-stock`,
        withIdempotency({
          method: 'POST',
          body: JSON.stringify({ reasonKind: kind, reason: trimmed }),
        }),
      );
      setDone(true);
      setReason('');
      await onDone?.();
    } catch (err) {
      setError(
        err instanceof ApiError ? apiError(err.message) : t('returnToStock.failed'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={t('returnToStock.title')}>
      <p>{t('returnToStock.hint')}</p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {done ? (
        <>
          <Alert tone="success">{t('returnToStock.approved')}</Alert>
          <Alert tone="info">{t('returnToStock.wipeWarning')}</Alert>
        </>
      ) : null}
      <Stack
        component="form"
        spacing={2}
        sx={{ maxWidth: MIP_TOKENS.formMax }}
        onSubmit={onSubmit}
      >
        <FormField label={t('returnToStock.kind')} htmlFor="return-to-stock-kind" required>
          <Select
            id="return-to-stock-kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as ReasonKind)}
          >
            <option value="PAYOFF">{t('returnToStock.kindPayoff')}</option>
            <option value="REPOSSESS">{t('returnToStock.kindRepossess')}</option>
          </Select>
        </FormField>
        <FormField label={t('returnToStock.reason')} htmlFor="return-to-stock-reason" required>
          <Input
            id="return-to-stock-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('returnToStock.reasonPlaceholder')}
          />
        </FormField>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ mt: 2 }}>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? t('returnToStock.submitting') : t('returnToStock.submit')}
          </Button>
        </Stack>
      </Stack>
    </Section>
  );
}
