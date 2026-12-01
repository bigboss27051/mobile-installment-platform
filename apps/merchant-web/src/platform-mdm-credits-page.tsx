import { FormEvent, useCallback, useEffect, useState } from 'react';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest } from './api';
import { useI18n } from './i18n-context';
import { Alert, Button, FormField, Input, Page, Section, Spinner, Table } from './ui';
import { MIP_STACK } from './ui/theme';

type PackageRow = {
  id: string;
  code: string;
  nameTh: string;
  totalCredits: number;
  priceThb: string;
  active: boolean;
  sortOrder: number;
};

type Wallet = {
  availableCredits: number;
  reservedCredits: number;
};

export function PlatformMdmCreditsPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [tenantId, setTenantId] = useState('');
  const [delta, setDelta] = useState('1');
  const [reason, setReason] = useState('');
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [saving, setSaving] = useState(false);

  const reloadPackages = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await apiRequest<PackageRow[]>(
        '/api/v1/mdm-credits/packages?includeInactive=1',
      );
      setPackages(rows);
      onError(null);
    } catch (err) {
      onError(
        err instanceof ApiError ? apiError(err.message) : t('platformCredits.loadFailed'),
      );
    } finally {
      setLoading(false);
    }
  }, [apiError, onError, t]);

  useEffect(() => {
    void reloadPackages();
  }, [reloadPackages]);

  async function toggleActive(pkg: PackageRow) {
    try {
      await apiRequest(`/api/v1/mdm-credits/packages/${pkg.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !pkg.active }),
      });
      await reloadPackages();
    } catch (err) {
      onError(
        err instanceof ApiError ? apiError(err.message) : t('platformCredits.saveFailed'),
      );
    }
  }

  async function loadTenantWallet() {
    if (!tenantId.trim()) return;
    try {
      const w = await apiRequest<Wallet>(
        `/api/v1/mdm-credits/tenants/${tenantId.trim()}/wallet`,
      );
      setWallet(w);
      onError(null);
    } catch (err) {
      onError(
        err instanceof ApiError ? apiError(err.message) : t('platformCredits.loadFailed'),
      );
    }
  }

  async function onAdjust(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const w = await apiRequest<Wallet>(
        `/api/v1/mdm-credits/tenants/${tenantId.trim()}/adjust`,
        {
          method: 'POST',
          body: JSON.stringify({ delta: Number(delta), reason }),
        },
      );
      setWallet(w);
      setReason('');
      onError(null);
    } catch (err) {
      onError(
        err instanceof ApiError ? apiError(err.message) : t('platformCredits.adjustFailed'),
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading && packages.length === 0) {
    return (
      <Page title={t('platformCredits.title')}>
        <Spinner />
      </Page>
    );
  }

  return (
    <Page title={t('platformCredits.title')}>
      <Stack spacing={MIP_STACK.section}>
        <Alert tone="info">{t('platformCredits.note')}</Alert>

        <Section title={t('platformCredits.catalogSection')}>
          <Table>
            <thead>
              <tr>
                <th>{t('platformCredits.colCode')}</th>
                <th>{t('platformCredits.colName')}</th>
                <th>{t('platformCredits.colTotal')}</th>
                <th>{t('platformCredits.colPrice')}</th>
                <th>{t('platformCredits.colActive')}</th>
                <th>{t('platformCredits.colAction')}</th>
              </tr>
            </thead>
            <tbody>
              {packages.map((pkg) => (
                <tr key={pkg.id}>
                  <td>{pkg.code}</td>
                  <td>{pkg.nameTh}</td>
                  <td>{pkg.totalCredits}</td>
                  <td>{pkg.priceThb}</td>
                  <td>
                    {pkg.active ? t('platformCredits.yes') : t('platformCredits.no')}
                  </td>
                  <td>
                    <Button onClick={() => void toggleActive(pkg)}>
                      {pkg.active
                        ? t('platformCredits.deactivate')
                        : t('platformCredits.activate')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Section>

        <Section title={t('platformCredits.adjustSection')}>
          <form onSubmit={(e) => void onAdjust(e)}>
            <Stack spacing={2} maxWidth={420}>
              <FormField label={t('platformCredits.tenantId')}>
                <Input
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  required
                />
              </FormField>
              <Button type="button" onClick={() => void loadTenantWallet()}>
                {t('platformCredits.loadWallet')}
              </Button>
              {wallet ? (
                <Alert tone="info">
                  {t('credits.available')}: {wallet.availableCredits} /{' '}
                  {t('credits.reserved')}: {wallet.reservedCredits}
                </Alert>
              ) : null}
              <FormField label={t('platformCredits.delta')}>
                <Input
                  value={delta}
                  onChange={(e) => setDelta(e.target.value)}
                  required
                />
              </FormField>
              <FormField label={t('platformCredits.reason')}>
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required
                />
              </FormField>
              <Button type="submit" disabled={saving}>
                {saving ? t('platformCredits.saving') : t('platformCredits.adjust')}
              </Button>
            </Stack>
          </form>
        </Section>
      </Stack>
    </Page>
  );
}
