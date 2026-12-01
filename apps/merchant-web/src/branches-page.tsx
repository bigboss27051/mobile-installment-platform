import { useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest } from './api';
import { useI18n } from './i18n-context';
import {
  Button,
  EmptyState,
  FormField,
  Input,
  Page,
  Section,
  Spinner,
  Table,
} from './ui';
import { MIP_STACK, MIP_TOKENS } from './ui/theme';

type BranchRow = { id: string; code: string; name: string };
type TenantMe = { branches: BranchRow[] };

export function BranchesPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<BranchRow[]>([]);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameName, setRenameName] = useState('');
  const [saving, setSaving] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const me = await apiRequest<TenantMe>('/api/v1/tenants/me');
      setRows(me.branches ?? []);
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('branches.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [apiError, onError, t]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function createBranch(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/v1/branches', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim(), name: name.trim() }),
      });
      setCode('');
      setName('');
      onError(null);
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('branches.createFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function saveRename(branchId: string) {
    setSaving(true);
    try {
      await apiRequest(`/api/v1/branches/${branchId}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: renameName.trim() }),
      });
      setRenameId(null);
      setRenameName('');
      onError(null);
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('branches.renameFailed'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Page title={t('branches.title')}>
      <Section title={t('branches.new')}>
        <Box
          component="form"
          onSubmit={(e) => void createBranch(e)}
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 2,
            maxWidth: MIP_TOKENS.formMax,
          }}
        >
          <FormField label={t('branches.code')} htmlFor="branch-code" required>
            <Input
              id="branch-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
          </FormField>
          <FormField label={t('branches.name')} htmlFor="branch-name" required>
            <Input
              id="branch-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </FormField>
          <Stack direction="row" spacing={MIP_STACK.actions} sx={{ gridColumn: '1 / -1' }}>
            <Button type="submit" variant="primary" disabled={saving}>
              {t('branches.create')}
            </Button>
          </Stack>
        </Box>
      </Section>

      <Section title={t('branches.list')}>
        {loading ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState>{t('branches.empty')}</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>{t('branches.colCode')}</th>
                <th>{t('branches.colName')}</th>
                <th>{t('branches.colAction')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.code}</td>
                  <td>
                    {renameId === row.id ? (
                      <Input
                        value={renameName}
                        onChange={(e) => setRenameName(e.target.value)}
                        aria-label={t('branches.name')}
                      />
                    ) : (
                      row.name
                    )}
                  </td>
                  <td>
                    {renameId === row.id ? (
                      <Stack direction="row" spacing={MIP_STACK.actions}>
                        <Button
                          type="button"
                          variant="primary"
                          disabled={saving || !renameName.trim()}
                          onClick={() => void saveRename(row.id)}
                        >
                          {t('branches.save')}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setRenameId(null);
                            setRenameName('');
                          }}
                        >
                          {t('branches.cancel')}
                        </Button>
                      </Stack>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          setRenameId(row.id);
                          setRenameName(row.name);
                        }}
                      >
                        {t('branches.rename')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>
    </Page>
  );
}
