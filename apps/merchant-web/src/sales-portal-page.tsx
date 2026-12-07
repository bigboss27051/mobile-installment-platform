import { FormEvent, useCallback, useEffect, useState } from 'react';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest } from './api';
import { useI18n } from './i18n-context';
import {
  Alert,
  Button,
  FormField,
  Input,
  Page,
  Section,
  Spinner,
  Table,
} from './ui';
import { MIP_STACK } from './ui/theme';

type SalesMe = {
  agentNumber: string;
  email: string;
  fullName: string;
  applicationStatus: string;
  commissionRatePercent: string | null;
  inviteCode: string | null;
  suspended: boolean;
  availableThb: string;
  pendingWithdrawThb: string;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountName: string | null;
};

type AttributionRow = {
  tenantName: string;
  tenantSlug: string;
  tenantId: string;
  boundAt: string;
};

type CommissionRow = {
  tenantName: string;
  purchasePriceThb: string;
  ratePercent: string;
  commissionThb: string;
  sourceType: string;
  createdAt: string;
};

type WithdrawRow = {
  id: string;
  requestNumber: string;
  amountThb: string;
  status: string;
  bankAccountNumberMasked: string;
  createdAt: string;
};

export function SalesPortalPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState<SalesMe | null>(null);
  const [shops, setShops] = useState<AttributionRow[]>([]);
  const [commissions, setCommissions] = useState<CommissionRow[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawRow[]>([]);
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountName, setBankAccountName] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('100');
  const [saving, setSaving] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [profile, attrs, comps, wd] = await Promise.all([
        apiRequest<SalesMe>('/api/v1/sales/me'),
        apiRequest<AttributionRow[]>('/api/v1/sales/me/attributions'),
        apiRequest<CommissionRow[]>('/api/v1/sales/me/commissions'),
        apiRequest<WithdrawRow[]>('/api/v1/sales/me/withdrawals'),
      ]);
      setMe(profile);
      setShops(attrs);
      setCommissions(comps);
      setWithdrawals(wd);
      setBankName(profile.bankName ?? '');
      setBankAccountNumber(profile.bankAccountNumber ?? '');
      setBankAccountName(profile.bankAccountName ?? '');
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('salesPortal.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [apiError, onError, t]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function saveBank(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/v1/sales/me/bank', {
        method: 'PATCH',
        body: JSON.stringify({ bankName, bankAccountNumber, bankAccountName }),
      });
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('salesPortal.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function requestWithdraw(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/v1/sales/me/withdrawals', {
        method: 'POST',
        body: JSON.stringify({ amountThb: withdrawAmount }),
      });
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('salesPortal.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function cancelWithdraw(id: string) {
    setSaving(true);
    try {
      await apiRequest(`/api/v1/sales/me/withdrawals/${id}/cancel`, {
        method: 'POST',
      });
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('salesPortal.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function requestBackfill(tenantId: string) {
    setSaving(true);
    try {
      await apiRequest('/api/v1/sales/me/backfills', {
        method: 'POST',
        body: JSON.stringify({ tenantId }),
      });
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('salesPortal.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  function copyInvite() {
    if (!me?.inviteCode) return;
    const link = `${window.location.origin}/register?ref=${encodeURIComponent(me.inviteCode)}`;
    void navigator.clipboard.writeText(`${me.inviteCode}\n${link}`);
  }

  if (loading && !me) {
    return (
      <Page title={t('salesPortal.title')}>
        <Spinner />
      </Page>
    );
  }

  if (!me) {
    return (
      <Page title={t('salesPortal.title')}>
        <Alert tone="error">{t('salesPortal.loadFailed')}</Alert>
      </Page>
    );
  }

  const inviteLink = me.inviteCode
    ? `${window.location.origin}/register?ref=${encodeURIComponent(me.inviteCode)}`
    : null;

  return (
    <Page title={t('salesPortal.title')}>
      <Stack spacing={MIP_STACK.section}>
        <Section title={t('salesPortal.overview')}>
          <Stack spacing={MIP_STACK.form}>
            <p>
              {me.agentNumber} · {me.fullName} · {me.applicationStatus}
              {me.suspended ? ` · ${t('salesPortal.suspended')}` : ''}
            </p>
            <p>
              {t('salesPortal.available')}: {me.availableThb} THB ·{' '}
              {t('salesPortal.pendingWithdraw')}: {me.pendingWithdrawThb} THB
              {me.commissionRatePercent
                ? ` · ${t('salesPortal.rate')}: ${me.commissionRatePercent}%`
                : ''}
            </p>
            {me.inviteCode ? (
              <Stack spacing={MIP_STACK.actions} direction="row" sx={{ flexWrap: "wrap" }}>
                <span>
                  {t('salesPortal.invite')}: {me.inviteCode}
                </span>
                <Button type="button" variant="secondary" onClick={copyInvite}>
                  {t('salesPortal.copyInvite')}
                </Button>
              </Stack>
            ) : (
              <Alert tone="info">{t('salesPortal.awaitingApprove')}</Alert>
            )}
            {inviteLink ? <p>{inviteLink}</p> : null}
          </Stack>
        </Section>

        <Section title={t('salesPortal.bank')}>
          <form onSubmit={saveBank}>
            <Stack spacing={MIP_STACK.form}>
              <FormField label={t('salesPortal.bankName')} htmlFor="sale-bank-name">
                <Input id="sale-bank-name" value={bankName} onChange={(e) => setBankName(e.target.value)} required />
              </FormField>
              <FormField label={t('salesPortal.bankAccountNumber')} htmlFor="sale-bank-number">
                <Input
                  id="sale-bank-number"
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  required
                />
              </FormField>
              <FormField label={t('salesPortal.bankAccountName')} htmlFor="sale-bank-account-name">
                <Input
                  id="sale-bank-account-name"
                  value={bankAccountName}
                  onChange={(e) => setBankAccountName(e.target.value)}
                  required
                />
              </FormField>
              <Button type="submit" disabled={saving}>
                {t('salesPortal.saveBank')}
              </Button>
            </Stack>
          </form>
        </Section>

        <Section title={t('salesPortal.withdraw')}>
          <form onSubmit={requestWithdraw}>
            <Stack spacing={MIP_STACK.form}>
              <FormField label={t('salesPortal.amount')} htmlFor="sale-withdraw-amount">
                <Input
                  id="sale-withdraw-amount"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  required
                />
              </FormField>
              <Button type="submit" disabled={saving}>
                {t('salesPortal.requestWithdraw')}
              </Button>
            </Stack>
          </form>
          <Table>
            <thead>
              <tr>
                <th>{t('salesPortal.colRequest')}</th>
                <th>{t('salesPortal.colAmount')}</th>
                <th>{t('salesPortal.colStatus')}</th>
                <th>{t('salesPortal.colAction')}</th>
              </tr>
            </thead>
            <tbody>
              {withdrawals.map((row) => (
                <tr key={row.id}>
                  <td>{row.requestNumber}</td>
                  <td>{row.amountThb}</td>
                  <td>{row.status}</td>
                  <td>
                    {row.status === 'PENDING' ? (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => void cancelWithdraw(row.id)}
                      >
                        {t('salesPortal.cancel')}
                      </Button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Section>

        <Section title={t('salesPortal.shops')}>
          <Table>
            <thead>
              <tr>
                <th>{t('salesPortal.colShop')}</th>
                <th>{t('salesPortal.colBoundAt')}</th>
                <th>{t('salesPortal.colAction')}</th>
              </tr>
            </thead>
            <tbody>
              {shops.map((row) => (
                <tr key={row.tenantId}>
                  <td>{row.tenantName}</td>
                  <td>{new Date(row.boundAt).toLocaleString('th-TH')}</td>
                  <td>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => void requestBackfill(row.tenantId)}
                    >
                      {t('salesPortal.requestBackfill')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Section>

        <Section title={t('salesPortal.commissions')}>
          <Table>
            <thead>
              <tr>
                <th>{t('salesPortal.colShop')}</th>
                <th>{t('salesPortal.colPrice')}</th>
                <th>{t('salesPortal.colRate')}</th>
                <th>{t('salesPortal.colCommission')}</th>
                <th>{t('salesPortal.colSource')}</th>
              </tr>
            </thead>
            <tbody>
              {commissions.map((row, index) => (
                <tr key={`${row.createdAt}-${index}`}>
                  <td>{row.tenantName}</td>
                  <td>{row.purchasePriceThb}</td>
                  <td>{row.ratePercent}%</td>
                  <td>{row.commissionThb}</td>
                  <td>{row.sourceType}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Section>
      </Stack>
    </Page>
  );
}
