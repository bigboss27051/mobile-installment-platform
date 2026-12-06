import { useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest } from './api';
import { useI18n } from './i18n-context';
import {
  Alert,
  Button,
  EmptyState,
  FormField,
  Input,
  Page,
  Section,
  Select,
  Spinner,
  Table,
} from './ui';
import { MIP_STACK, MIP_TOKENS } from './ui/theme';

type PlanRow = {
  id: string;
  code: string;
  name: string;
  interestMethod: 'FLAT' | 'REDUCING';
  annualRate: string;
  termMonths: number;
  active: boolean;
  inUse: boolean;
};

export function PlansPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<PlanRow[]>([]);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [interestMethod, setInterestMethod] = useState<'FLAT' | 'REDUCING'>('FLAT');
  const [annualRate, setAnnualRate] = useState('12.00');
  const [termMonths, setTermMonths] = useState('6');
  const [editId, setEditId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [editMethod, setEditMethod] = useState<'FLAT' | 'REDUCING'>('FLAT');
  const [editRate, setEditRate] = useState('');
  const [editMonths, setEditMonths] = useState('');
  const [editActive, setEditActive] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<PlanRow[]>('/api/v1/installment-plans');
      setRows(data);
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('plans.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [apiError, onError, t]);

  useEffect(() => {
    void reload();
  }, [reload]);

  function methodLabel(method: 'FLAT' | 'REDUCING') {
    return method === 'REDUCING' ? t('plans.methodReducing') : t('plans.methodFlat');
  }

  async function onCreate(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/v1/installment-plans', {
        method: 'POST',
        body: JSON.stringify({
          code: code.trim(),
          name: name.trim(),
          interestMethod,
          annualRate: annualRate.trim(),
          termMonths: Number(termMonths),
        }),
      });
      setCode('');
      setName('');
      setInterestMethod('FLAT');
      setAnnualRate('12.00');
      setTermMonths('6');
      onError(null);
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('plans.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  function startEdit(row: PlanRow) {
    setEditId(row.id);
    setEditCode(row.code);
    setEditName(row.name);
    setEditMethod(row.interestMethod);
    setEditRate(row.annualRate);
    setEditMonths(String(row.termMonths));
    setEditActive(row.active);
  }

  async function onSaveEdit() {
    if (!editId) return;
    const current = rows.find((r) => r.id === editId);
    if (!current) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        name: editName.trim(),
        active: editActive,
      };
      if (!current.inUse) {
        body.code = editCode.trim();
        body.interestMethod = editMethod;
        body.annualRate = editRate.trim();
        body.termMonths = Number(editMonths);
      }
      await apiRequest(`/api/v1/installment-plans/${editId}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setEditId(null);
      onError(null);
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('plans.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  const editing = rows.find((r) => r.id === editId) ?? null;

  return (
    <Page title={t('nav.plans')}>
      <Section title={t('plans.createSection')}>
        <Box
          component="form"
          onSubmit={(e) => void onCreate(e)}
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 2,
            maxWidth: MIP_TOKENS.formMax,
          }}
        >
          <FormField label={t('plans.code')} htmlFor="plan-code" required>
            <Input id="plan-code" value={code} onChange={(e) => setCode(e.target.value)} required />
          </FormField>
          <FormField label={t('plans.name')} htmlFor="plan-name" required>
            <Input id="plan-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </FormField>
          <FormField label={t('plans.method')} htmlFor="plan-method" required>
            <Select
              id="plan-method"
              value={interestMethod}
              onChange={(e) =>
                setInterestMethod(e.target.value === 'REDUCING' ? 'REDUCING' : 'FLAT')
              }
            >
              <option value="FLAT">{t('plans.methodFlat')}</option>
              <option value="REDUCING">{t('plans.methodReducing')}</option>
            </Select>
          </FormField>
          <FormField label={t('plans.annualRate')} htmlFor="plan-rate" required>
            <Input
              id="plan-rate"
              value={annualRate}
              onChange={(e) => setAnnualRate(e.target.value)}
              required
            />
          </FormField>
          <FormField label={t('plans.termMonths')} htmlFor="plan-months" required>
            <Input
              id="plan-months"
              type="number"
              min={1}
              max={36}
              value={termMonths}
              onChange={(e) => setTermMonths(e.target.value)}
              required
            />
          </FormField>
          <Stack direction="row" spacing={MIP_STACK.actions} sx={{ gridColumn: '1 / -1' }}>
            <Button type="submit" variant="primary" disabled={saving}>
              {t('plans.create')}
            </Button>
          </Stack>
        </Box>
      </Section>

      <Section title={t('plans.listSection')}>
        {loading ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState>{t('plans.empty')}</EmptyState>
        ) : (
          <Stack spacing={MIP_STACK.section}>
            <Table>
              <thead>
                <tr>
                  <th>{t('plans.name')}</th>
                  <th>{t('plans.code')}</th>
                  <th>{t('plans.method')}</th>
                  <th>{t('plans.annualRate')}</th>
                  <th>{t('plans.termMonths')}</th>
                  <th>{t('plans.active')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.name}</td>
                    <td>{row.code}</td>
                    <td>{methodLabel(row.interestMethod)}</td>
                    <td>{row.annualRate}</td>
                    <td>{row.termMonths}</td>
                    <td>{row.active ? t('plans.activeYes') : t('plans.activeNo')}</td>
                    <td>
                      <Button type="button" variant="secondary" onClick={() => startEdit(row)}>
                        {t('plans.edit')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>

            {editing ? (
              <Stack spacing={MIP_STACK.form} sx={{ maxWidth: MIP_TOKENS.formMax }}>
                {editing.inUse ? <Alert tone="info">{t('plans.inUseHint')}</Alert> : null}
                <FormField label={t('plans.code')} htmlFor="edit-plan-code" required>
                  <Input
                    id="edit-plan-code"
                    value={editCode}
                    disabled={editing.inUse}
                    onChange={(e) => setEditCode(e.target.value)}
                  />
                </FormField>
                <FormField label={t('plans.name')} htmlFor="edit-plan-name" required>
                  <Input
                    id="edit-plan-name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                </FormField>
                <FormField label={t('plans.method')} htmlFor="edit-plan-method" required>
                  <Select
                    id="edit-plan-method"
                    value={editMethod}
                    disabled={editing.inUse}
                    onChange={(e) =>
                      setEditMethod(e.target.value === 'REDUCING' ? 'REDUCING' : 'FLAT')
                    }
                  >
                    <option value="FLAT">{t('plans.methodFlat')}</option>
                    <option value="REDUCING">{t('plans.methodReducing')}</option>
                  </Select>
                </FormField>
                <FormField label={t('plans.annualRate')} htmlFor="edit-plan-rate" required>
                  <Input
                    id="edit-plan-rate"
                    value={editRate}
                    disabled={editing.inUse}
                    onChange={(e) => setEditRate(e.target.value)}
                  />
                </FormField>
                <FormField label={t('plans.termMonths')} htmlFor="edit-plan-months" required>
                  <Input
                    id="edit-plan-months"
                    type="number"
                    min={1}
                    max={36}
                    value={editMonths}
                    disabled={editing.inUse}
                    onChange={(e) => setEditMonths(e.target.value)}
                  />
                </FormField>
                <label>
                  <input
                    type="checkbox"
                    checked={editActive}
                    onChange={(e) => setEditActive(e.target.checked)}
                  />{' '}
                  {t('plans.active')}
                </label>
                <Stack direction="row" spacing={MIP_STACK.actions}>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={saving}
                    onClick={() => void onSaveEdit()}
                  >
                    {t('plans.save')}
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setEditId(null)}>
                    {t('plans.cancel')}
                  </Button>
                </Stack>
              </Stack>
            ) : null}
          </Stack>
        )}
      </Section>
    </Page>
  );
}
