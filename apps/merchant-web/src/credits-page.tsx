import { useCallback, useEffect, useState } from 'react';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { ApiError, apiRequest, getAccessToken, withIdempotency } from './api';
import { useI18n } from './i18n-context';
import { Alert, Button, Page, Section, Spinner, Table } from './ui';
import { MIP_STACK } from './ui/theme';

type Wallet = {
  availableCredits: number;
  reservedCredits: number;
  lowBalance: boolean;
};

type PackageRow = {
  id: string;
  code: string;
  nameTh: string;
  baseCredits: number;
  bonusPercent: number;
  totalCredits: number;
  priceThb: string;
};

type Purchase = {
  id: string;
  packageNameTh: string;
  totalCredits: number;
  priceThb: string;
  status: string;
  qrPayload: { type?: string; amount?: string } | null;
  expiresAt: string;
};

type Txn = {
  type: string;
  availableDelta: number;
  reservedDelta: number;
  displayRef: string | null;
  reason: string | null;
  createdAt: string;
};

function readStaffRole(): string | null {
  const token = getAccessToken();
  if (!token) return null;
  try {
    const payload = JSON.parse(
      atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')),
    ) as { role?: string };
    return payload.role ?? null;
  } catch {
    return null;
  }
}

export function CreditsPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const role = readStaffRole();
  const canBuy = role === 'MERCHANT_OWNER';
  const [loading, setLoading] = useState(true);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [txns, setTxns] = useState<Txn[]>([]);
  const [pending, setPending] = useState<Purchase | null>(null);
  const [buyingId, setBuyingId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [w, pkgs, history, pend] = await Promise.all([
        apiRequest<Wallet>('/api/v1/mdm-credits/wallet'),
        apiRequest<PackageRow[]>('/api/v1/mdm-credits/packages'),
        apiRequest<Txn[]>('/api/v1/mdm-credits/wallet/txns?take=30'),
        apiRequest<Purchase | null>('/api/v1/mdm-credits/purchases/pending'),
      ]);
      setWallet(w);
      setPackages(pkgs);
      setTxns(history);
      setPending(pend);
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('credits.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [apiError, onError, t]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!pending || pending.status !== 'AWAITING_PROVIDER') return;
    const timer = window.setInterval(() => {
      void reload();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [pending, reload]);

  async function buy(packageId: string) {
    setBuyingId(packageId);
    onError(null);
    try {
      const purchase = await apiRequest<Purchase>(
        '/api/v1/mdm-credits/purchases',
        withIdempotency({
          method: 'POST',
          body: JSON.stringify({ packageId }),
        }),
      );
      setPending(purchase);
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('credits.buyFailed'));
    } finally {
      setBuyingId(null);
    }
  }

  if (loading && !wallet) {
    return (
      <Page title={t('credits.title')}>
        <Spinner />
      </Page>
    );
  }

  return (
    <Page title={t('credits.title')}>
      <Stack spacing={MIP_STACK.section}>
        {wallet?.lowBalance ? (
          <Alert tone="info">{t('credits.lowBalance')}</Alert>
        ) : null}

        <Section title={t('credits.balanceSection')}>
          <Typography>
            {t('credits.available')}: <strong>{wallet?.availableCredits ?? 0}</strong>
          </Typography>
          <Typography>
            {t('credits.reserved')}: <strong>{wallet?.reservedCredits ?? 0}</strong>
          </Typography>
        </Section>

        {pending ? (
          <Section title={t('credits.pendingSection')}>
            <Typography>
              {pending.packageNameTh} — {pending.priceThb} THB ({pending.totalCredits}{' '}
              {t('credits.creditsUnit')})
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t('credits.pendingHint')}
            </Typography>
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>
              {JSON.stringify(pending.qrPayload, null, 2)}
            </pre>
          </Section>
        ) : null}

        <Section title={t('credits.packagesSection')}>
          <Table>
            <thead>
              <tr>
                <th>{t('credits.colName')}</th>
                <th>{t('credits.colTotal')}</th>
                <th>{t('credits.colPrice')}</th>
                <th>{t('credits.colAction')}</th>
              </tr>
            </thead>
            <tbody>
              {packages.map((pkg) => (
                <tr key={pkg.id}>
                  <td>{pkg.nameTh}</td>
                  <td>{pkg.totalCredits}</td>
                  <td>{pkg.priceThb} THB</td>
                  <td>
                    {canBuy ? (
                      <Button
                        disabled={Boolean(pending) || buyingId === pkg.id}
                        onClick={() => void buy(pkg.id)}
                      >
                        {buyingId === pkg.id ? t('credits.buying') : t('credits.buy')}
                      </Button>
                    ) : (
                      t('credits.ownerOnly')
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Section>

        <Section title={t('credits.historySection')}>
          <Table>
            <thead>
              <tr>
                <th>{t('credits.colType')}</th>
                <th>{t('credits.colDelta')}</th>
                <th>{t('credits.colRef')}</th>
                <th>{t('credits.colWhen')}</th>
              </tr>
            </thead>
            <tbody>
              {txns.map((txn, idx) => (
                <tr key={`${txn.type}-${txn.createdAt}-${idx}`}>
                  <td>{txn.type}</td>
                  <td>
                    {txn.availableDelta}/{txn.reservedDelta}
                  </td>
                  <td>{txn.displayRef ?? txn.reason ?? '—'}</td>
                  <td>{new Date(txn.createdAt).toLocaleString('th-TH')}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Section>
      </Stack>
    </Page>
  );
}
