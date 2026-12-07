import { FormEvent, useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest } from './api';
import { useI18n } from './i18n-context';
import {
  Button,
  FormField,
  Input,
  Page,
  Section,
  Spinner,
  Table,
} from './ui';
import { MIP_STACK } from './ui/theme';

type AgentRow = {
  userId: string;
  agentNumber: string;
  email: string;
  fullName: string;
  applicationStatus: string;
  commissionRatePercent: string | null;
  inviteCode: string | null;
  suspended: boolean;
  availableThb: string;
};

type WithdrawRow = {
  id: string;
  requestNumber: string;
  amountThb: string;
  bankName: string;
  bankAccountNumberMasked: string;
  bankAccountName: string;
};

type BackfillRow = {
  id: string;
  tenant: { name: string; slug: string };
  salesAgent: { salesAgentProfile: { agentNumber: string } | null };
};

export function SalesAdminPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawRow[]>([]);
  const [backfills, setBackfills] = useState<BackfillRow[]>([]);
  const [approveRates, setApproveRates] = useState<Record<string, string>>({});
  const [reassignTenantId, setReassignTenantId] = useState('');
  const [reassignAgentUserId, setReassignAgentUserId] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [agentRows, wd, bf] = await Promise.all([
        apiRequest<AgentRow[]>('/api/v1/admin/sales/agents'),
        apiRequest<WithdrawRow[]>('/api/v1/admin/sales/withdrawals'),
        apiRequest<BackfillRow[]>('/api/v1/admin/sales/backfills'),
      ]);
      setAgents(agentRows);
      setWithdrawals(wd);
      setBackfills(bf);
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('salesAdmin.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [apiError, onError, t]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('salesAdmin.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function onReassign(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      await apiRequest(
        `/api/v1/admin/sales/attributions/${reassignTenantId}/reassign`,
        {
          method: 'POST',
          body: JSON.stringify({ salesAgentUserId: reassignAgentUserId }),
        },
      );
    });
  }

  if (loading && agents.length === 0) {
    return (
      <Page title={t('salesAdmin.title')}>
        <Spinner />
      </Page>
    );
  }

  return (
    <Page title={t('salesAdmin.title')}>
      <Stack spacing={MIP_STACK.section}>
        <Section title={t('salesAdmin.agents')}>
          <Table>
            <thead>
              <tr>
                <th>{t('salesAdmin.colAgent')}</th>
                <th>{t('salesAdmin.colName')}</th>
                <th>{t('salesAdmin.colStatus')}</th>
                <th>{t('salesAdmin.colRate')}</th>
                <th>{t('salesAdmin.colInvite')}</th>
                <th>{t('salesAdmin.colAction')}</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((row) => (
                <tr key={row.userId}>
                  <td>{row.agentNumber}</td>
                  <td>
                    {row.fullName} ({row.email})
                  </td>
                  <td>
                    {row.applicationStatus}
                    {row.suspended ? ' / suspended' : ''}
                  </td>
                  <td>{row.commissionRatePercent ?? '—'}</td>
                  <td>{row.inviteCode ?? '—'}</td>
                  <td>
                    <Stack
                      direction="row"
                      spacing={MIP_STACK.actions}
                      alignItems="center"
                      sx={{ flexWrap: 'wrap' }}
                    >
                      {row.applicationStatus === 'PENDING' ? (
                        <>
                          <Box sx={{ width: 72, flexShrink: 0 }}>
                            <Input
                              aria-label={`rate-${row.agentNumber}`}
                              inputMode="decimal"
                              value={approveRates[row.userId] ?? '10'}
                              onChange={(e) =>
                                setApproveRates((prev) => ({
                                  ...prev,
                                  [row.userId]: e.target.value,
                                }))
                              }
                            />
                          </Box>
                          <Button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                await apiRequest(
                                  `/api/v1/admin/sales/agents/${row.userId}/approve`,
                                  {
                                    method: 'POST',
                                    body: JSON.stringify({
                                      ratePercent: approveRates[row.userId] ?? '10',
                                    }),
                                  },
                                );
                              })
                            }
                          >
                            {t('salesAdmin.approve')}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                await apiRequest(
                                  `/api/v1/admin/sales/agents/${row.userId}/reject`,
                                  { method: 'POST', body: JSON.stringify({}) },
                                );
                              })
                            }
                          >
                            {t('salesAdmin.reject')}
                          </Button>
                        </>
                      ) : null}
                      {row.applicationStatus === 'APPROVED' ? (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                await apiRequest(
                                  `/api/v1/admin/sales/agents/${row.userId}/${
                                    row.suspended ? 'unsuspend' : 'suspend'
                                  }`,
                                  { method: 'POST' },
                                );
                              })
                            }
                          >
                            {row.suspended
                              ? t('salesAdmin.unsuspend')
                              : t('salesAdmin.suspend')}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                await apiRequest(
                                  `/api/v1/admin/sales/agents/${row.userId}/rotate-invite`,
                                  { method: 'POST' },
                                );
                              })
                            }
                          >
                            {t('salesAdmin.rotate')}
                          </Button>
                        </>
                      ) : null}
                    </Stack>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Section>

        <Section title={t('salesAdmin.withdrawals')}>
          <Table>
            <thead>
              <tr>
                <th>{t('salesAdmin.colRequest')}</th>
                <th>{t('salesAdmin.colAmount')}</th>
                <th>{t('salesAdmin.colBank')}</th>
                <th>{t('salesAdmin.colAction')}</th>
              </tr>
            </thead>
            <tbody>
              {withdrawals.map((row) => (
                <tr key={row.id}>
                  <td>{row.requestNumber}</td>
                  <td>{row.amountThb}</td>
                  <td>
                    {row.bankName} {row.bankAccountNumberMasked} ({row.bankAccountName})
                  </td>
                  <td>
                    <Stack direction="row" spacing={1}>
                      <Button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await apiRequest(
                              `/api/v1/admin/sales/withdrawals/${row.id}/pay`,
                              {
                                method: 'POST',
                                body: JSON.stringify({ paymentRef: 'MANUAL' }),
                              },
                            );
                          })
                        }
                      >
                        {t('salesAdmin.markPaid')}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await apiRequest(
                              `/api/v1/admin/sales/withdrawals/${row.id}/reject`,
                              { method: 'POST', body: JSON.stringify({}) },
                            );
                          })
                        }
                      >
                        {t('salesAdmin.reject')}
                      </Button>
                    </Stack>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Section>

        <Section title={t('salesAdmin.backfills')}>
          <Table>
            <thead>
              <tr>
                <th>{t('salesAdmin.colShop')}</th>
                <th>{t('salesAdmin.colAgent')}</th>
                <th>{t('salesAdmin.colAction')}</th>
              </tr>
            </thead>
            <tbody>
              {backfills.map((row) => (
                <tr key={row.id}>
                  <td>{row.tenant.name}</td>
                  <td>{row.salesAgent.salesAgentProfile?.agentNumber ?? '—'}</td>
                  <td>
                    <Stack direction="row" spacing={1}>
                      <Button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await apiRequest(
                              `/api/v1/admin/sales/backfills/${row.id}/approve`,
                              { method: 'POST' },
                            );
                          })
                        }
                      >
                        {t('salesAdmin.approve')}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await apiRequest(
                              `/api/v1/admin/sales/backfills/${row.id}/reject`,
                              { method: 'POST', body: JSON.stringify({}) },
                            );
                          })
                        }
                      >
                        {t('salesAdmin.reject')}
                      </Button>
                    </Stack>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Section>

        <Section title={t('salesAdmin.reassign')}>
          <form onSubmit={onReassign}>
            <Stack spacing={MIP_STACK.form}>
              <FormField label={t('salesAdmin.tenantId')} htmlFor="sa-reassign-tenant">
                <Input
                  id="sa-reassign-tenant"
                  value={reassignTenantId}
                  onChange={(e) => setReassignTenantId(e.target.value)}
                  required
                />
              </FormField>
              <FormField label={t('salesAdmin.agentUserId')} htmlFor="sa-reassign-agent">
                <Input
                  id="sa-reassign-agent"
                  value={reassignAgentUserId}
                  onChange={(e) => setReassignAgentUserId(e.target.value)}
                  required
                />
              </FormField>
              <Button type="submit" disabled={busy}>
                {t('salesAdmin.reassignSubmit')}
              </Button>
            </Stack>
          </form>
        </Section>
      </Stack>
    </Page>
  );
}
