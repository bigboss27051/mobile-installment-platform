import { FormEvent, useEffect, useState } from 'react';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { ApiError, apiRequest } from './api';
import { useI18n } from './i18n-context';
import { Alert, Button, FormField, Input, Page, Section, Spinner } from './ui';
import { MIP_STACK } from './ui/theme';

type PaymentAccount = {
  status: string;
  mobileMasked: string | null;
  displayName: string | null;
  ready: boolean;
};

export function PaymentSettingsPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [config, setConfig] = useState<PaymentAccount | null>(null);
  const [mobile, setMobile] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const data = await apiRequest<PaymentAccount>('/api/v1/payment-account');
      setConfig(data);
      setDisplayName(data.displayName ?? '');
      setMobile('');
      onError(null);
    } catch (err) {
      onError(
        err instanceof ApiError ? apiError(err.message) : t('paymentAccount.loadFailed'),
      );
      setConfig({
        status: 'DISCONNECTED',
        mobileMasked: null,
        displayName: null,
        ready: false,
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const data = await apiRequest<PaymentAccount>('/api/v1/payment-account', {
        method: 'PUT',
        body: JSON.stringify({ mobile: mobile.trim(), displayName: displayName.trim() }),
      });
      setConfig(data);
      setMobile('');
      setDisplayName(data.displayName ?? '');
      onError(null);
    } catch (err) {
      onError(
        err instanceof ApiError ? apiError(err.message) : t('paymentAccount.saveFailed'),
      );
    } finally {
      setSaving(false);
    }
  }

  async function onDisconnect() {
    setSaving(true);
    try {
      const data = await apiRequest<PaymentAccount>('/api/v1/payment-account', {
        method: 'DELETE',
      });
      setConfig(data);
      setMobile('');
      onError(null);
    } catch (err) {
      onError(
        err instanceof ApiError
          ? apiError(err.message)
          : t('paymentAccount.disconnectFailed'),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Page title={t('paymentAccount.title')}>
      <Section title={t('paymentAccount.setupSection')}>
        {loading && !config ? (
          <Spinner label="…" />
        ) : (
          <Stack spacing={MIP_STACK.section}>
            {config?.ready ? (
              <Alert tone="success">
                {t('paymentAccount.ready', {
                  name: config.displayName ?? '',
                  mobile: config.mobileMasked ?? '',
                })}
              </Alert>
            ) : (
              <Alert tone="info">{t('paymentAccount.notReady')}</Alert>
            )}
            <Typography variant="body2" color="text.secondary">
              {t('paymentAccount.help')}
            </Typography>
            <Stack
              component="form"
              spacing={MIP_STACK.form}
              sx={{ maxWidth: 420 }}
              onSubmit={(e) => void onSave(e)}
            >
              <FormField label={t('paymentAccount.mobile')} htmlFor="pp-mobile" required>
                <Input
                  id="pp-mobile"
                  inputMode="numeric"
                  autoComplete="tel"
                  placeholder={config?.mobileMasked ?? '08xxxxxxxx'}
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  disabled={saving}
                />
              </FormField>
              <FormField
                label={t('paymentAccount.displayName')}
                htmlFor="pp-display-name"
                required
              >
                <Input
                  id="pp-display-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  disabled={saving}
                />
              </FormField>
              <Stack direction="row" spacing={MIP_STACK.actions}>
                <Button type="submit" variant="primary" loading={saving} disabled={saving}>
                  {t('paymentAccount.save')}
                </Button>
                {config?.ready ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={saving}
                    onClick={() => void onDisconnect()}
                  >
                    {t('paymentAccount.disconnect')}
                  </Button>
                ) : null}
              </Stack>
            </Stack>
          </Stack>
        )}
      </Section>
    </Page>
  );
}
