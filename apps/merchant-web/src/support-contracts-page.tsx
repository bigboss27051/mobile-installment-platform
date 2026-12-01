import { useEffect, useState } from 'react';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest } from './api';
import { displayStatus } from './i18n';
import { useI18n } from './i18n-context';
import { Alert, Button, EmptyState, Page, Section, Spinner, Table } from './ui';
import { MIP_STACK } from './ui/theme';

type ContractRow = {
  id: string;
  contractNumber: string;
  status: string;
};

type ScheduleItem = {
  seq: number;
  totalDue: string;
  amountPaid: string;
  status: string;
};

type ContractDetail = {
  id: string;
  contractNumber: string;
  status: string;
  scheduleItems: ScheduleItem[];
};

export function SupportContractsPage({
  onError,
  apiError,
  hasSession,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
  hasSession: boolean;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<ContractRow[] | null>(null);
  const [selected, setSelected] = useState<ContractDetail | null>(null);

  useEffect(() => {
    if (!hasSession) {
      setRows([]);
      setSelected(null);
      return;
    }
    void (async () => {
      try {
        const data = await apiRequest<ContractRow[]>('/api/v1/contracts');
        setRows(data);
        onError(null);
      } catch (err) {
        onError(
          err instanceof ApiError ? apiError(err.message) : t('contracts.loadFailed'),
        );
        setRows([]);
      }
    })();
  }, [apiError, hasSession, onError, t]);

  async function openDetail(id: string) {
    try {
      const detail = await apiRequest<ContractDetail>(`/api/v1/contracts/${id}`);
      setSelected(detail);
      onError(null);
    } catch (err) {
      onError(
        err instanceof ApiError ? apiError(err.message) : t('contracts.loadFailed'),
      );
    }
  }

  if (!hasSession) {
    return (
      <Page title={t('nav.contracts')}>
        <Alert tone="info">{t('support.needSession')}</Alert>
      </Page>
    );
  }

  return (
    <Page title={t('nav.contracts')}>
      <Stack spacing={MIP_STACK.section}>
        <Alert tone="info">{t('support.contractsReadOnly')}</Alert>
        <Section>
          {rows === null ? (
            <Spinner />
          ) : rows.length === 0 ? (
            <EmptyState>{t('contracts.empty')}</EmptyState>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>{t('contracts.colId')}</th>
                  <th>{t('contracts.colStatus')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.contractNumber}</td>
                    <td>{displayStatus(t, 'contract', row.status)}</td>
                    <td>
                      <Button type="button" onClick={() => void openDetail(row.id)}>
                        {t('contracts.open')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Section>
        {selected ? (
          <Section title={selected.contractNumber}>
            <Stack spacing={MIP_STACK.form}>
              <div>
                {t('contracts.colStatus')}:{' '}
                {displayStatus(t, 'contract', selected.status)}
              </div>
              <Table>
                <thead>
                  <tr>
                    <th>{t('contracts.colSeq')}</th>
                    <th>{t('contracts.colDue')}</th>
                    <th>{t('contracts.colPaid')}</th>
                    <th>{t('contracts.colStatus')}</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.scheduleItems.map((item) => (
                    <tr key={item.seq}>
                      <td>{item.seq}</td>
                      <td>{item.totalDue}</td>
                      <td>{item.amountPaid}</td>
                      <td>{displayStatus(t, 'scheduleItem', item.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Stack>
          </Section>
        ) : null}
      </Stack>
    </Page>
  );
}
