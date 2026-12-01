import { useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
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
type StaffRow = {
  id: string;
  email: string;
  fullName: string;
  status: 'ACTIVE' | 'DISABLED';
  branches: BranchRow[];
};

function branchLabel(b: BranchRow): string {
  return `${b.code} — ${b.name}`;
}

export function StaffPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<StaffRow[]>([]);
  const [allBranches, setAllBranches] = useState<BranchRow[]>([]);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [resetForId, setResetForId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [editBranchesForId, setEditBranchesForId] = useState<string | null>(null);
  const [editBranchIds, setEditBranchIds] = useState<string[]>([]);
  const [editNameForId, setEditNameForId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [staff, me] = await Promise.all([
        apiRequest<StaffRow[]>('/api/v1/staff'),
        apiRequest<TenantMe>('/api/v1/tenants/me'),
      ]);
      setRows(staff);
      setAllBranches(me.branches ?? []);
      if (branchIds.length === 0 && me.branches?.[0]) {
        setBranchIds([me.branches[0].id]);
      }
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('staff.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [apiError, branchIds.length, onError, t]);

  useEffect(() => {
    void reload();
  }, [reload]);

  function toggleBranch(id: string, current: string[], set: (next: string[]) => void) {
    set(current.includes(id) ? current.filter((x) => x !== id) : [...current, id]);
  }

  async function createStaff(event: React.FormEvent) {
    event.preventDefault();
    if (branchIds.length < 1) {
      onError(t('staff.branchRequired'));
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/v1/staff', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          fullName: fullName.trim(),
          password,
          branchIds,
        }),
      });
      setEmail('');
      setFullName('');
      setPassword('');
      onError(null);
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('staff.createFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function setStatus(userId: string, status: 'ACTIVE' | 'DISABLED') {
    setSaving(true);
    try {
      await apiRequest(`/api/v1/staff/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onError(null);
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('staff.patchFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function saveName(userId: string) {
    setSaving(true);
    try {
      await apiRequest(`/api/v1/staff/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ fullName: editName.trim() }),
      });
      setEditNameForId(null);
      setEditName('');
      onError(null);
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('staff.patchFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function saveBranches(userId: string) {
    if (editBranchIds.length < 1) {
      onError(t('staff.branchRequired'));
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/api/v1/staff/${userId}/branches`, {
        method: 'PUT',
        body: JSON.stringify({ branchIds: editBranchIds }),
      });
      setEditBranchesForId(null);
      onError(null);
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('staff.branchesFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function doResetPassword(userId: string) {
    setSaving(true);
    try {
      await apiRequest(`/api/v1/staff/${userId}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ password: resetPassword }),
      });
      setResetForId(null);
      setResetPassword('');
      onError(null);
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('staff.resetFailed'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Page title={t('staff.title')}>
      <Section title={t('staff.new')}>
        <Box
          component="form"
          onSubmit={(e) => void createStaff(e)}
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 2,
            maxWidth: MIP_TOKENS.formMax,
          }}
        >
          <FormField label={t('staff.email')} htmlFor="staff-email" required>
            <Input
              id="staff-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </FormField>
          <FormField label={t('staff.fullName')} htmlFor="staff-name" required>
            <Input
              id="staff-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </FormField>
          <FormField label={t('staff.password')} htmlFor="staff-password" required>
            <Input
              id="staff-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
            />
          </FormField>
          <Box sx={{ gridColumn: '1 / -1' }}>
            <Typography variant="body2" sx={{ mb: 1, fontWeight: 600 }}>
              {t('staff.branches')}
            </Typography>
            <Stack spacing={MIP_STACK.form}>
              {allBranches.map((b) => (
                <label key={b.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={branchIds.includes(b.id)}
                    onChange={() => toggleBranch(b.id, branchIds, setBranchIds)}
                  />
                  <span>{branchLabel(b)}</span>
                </label>
              ))}
            </Stack>
          </Box>
          <Stack direction="row" spacing={MIP_STACK.actions} sx={{ gridColumn: '1 / -1' }}>
            <Button type="submit" variant="primary" disabled={saving}>
              {t('staff.create')}
            </Button>
          </Stack>
        </Box>
      </Section>

      <Section title={t('staff.list')}>
        {loading ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState>{t('staff.empty')}</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>{t('staff.colName')}</th>
                <th>{t('staff.colEmail')}</th>
                <th>{t('staff.colStatus')}</th>
                <th>{t('staff.colBranches')}</th>
                <th>{t('staff.colAction')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    {editNameForId === row.id ? (
                      <Stack spacing={MIP_STACK.actions}>
                        <Input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          aria-label={t('staff.fullName')}
                        />
                        <Stack direction="row" spacing={MIP_STACK.actions}>
                          <Button
                            type="button"
                            variant="primary"
                            disabled={saving || !editName.trim()}
                            onClick={() => void saveName(row.id)}
                          >
                            {t('staff.save')}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setEditNameForId(null)}
                          >
                            {t('staff.cancel')}
                          </Button>
                        </Stack>
                      </Stack>
                    ) : (
                      row.fullName
                    )}
                  </td>
                  <td>{row.email}</td>
                  <td>
                    {row.status === 'ACTIVE'
                      ? t('staff.status.active')
                      : t('staff.status.disabled')}
                  </td>
                  <td>
                    {editBranchesForId === row.id ? (
                      <Stack spacing={MIP_STACK.form}>
                        {allBranches.map((b) => (
                          <label
                            key={b.id}
                            style={{ display: 'flex', gap: 8, alignItems: 'center' }}
                          >
                            <input
                              type="checkbox"
                              checked={editBranchIds.includes(b.id)}
                              onChange={() =>
                                toggleBranch(b.id, editBranchIds, setEditBranchIds)
                              }
                            />
                            <span>{branchLabel(b)}</span>
                          </label>
                        ))}
                        <Stack direction="row" spacing={MIP_STACK.actions}>
                          <Button
                            type="button"
                            variant="primary"
                            disabled={saving}
                            onClick={() => void saveBranches(row.id)}
                          >
                            {t('staff.save')}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setEditBranchesForId(null)}
                          >
                            {t('staff.cancel')}
                          </Button>
                        </Stack>
                      </Stack>
                    ) : row.branches.length === 0 ? (
                      '—'
                    ) : (
                      row.branches.map((b) => b.code).join(', ')
                    )}
                  </td>
                  <td>
                    <Stack spacing={MIP_STACK.actions}>
                      {editNameForId !== row.id ? (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setEditNameForId(row.id);
                            setEditName(row.fullName);
                          }}
                        >
                          {t('staff.rename')}
                        </Button>
                      ) : null}
                      {editBranchesForId !== row.id ? (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setEditBranchesForId(row.id);
                            setEditBranchIds(row.branches.map((b) => b.id));
                          }}
                        >
                          {t('staff.editBranches')}
                        </Button>
                      ) : null}
                      {row.status === 'ACTIVE' ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={saving}
                          onClick={() => void setStatus(row.id, 'DISABLED')}
                        >
                          {t('staff.disable')}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={saving}
                          onClick={() => void setStatus(row.id, 'ACTIVE')}
                        >
                          {t('staff.enable')}
                        </Button>
                      )}
                      {resetForId === row.id ? (
                        <Stack spacing={MIP_STACK.actions}>
                          <Input
                            type="password"
                            value={resetPassword}
                            onChange={(e) => setResetPassword(e.target.value)}
                            minLength={8}
                            placeholder={t('staff.newPassword')}
                            aria-label={t('staff.newPassword')}
                          />
                          <Stack direction="row" spacing={MIP_STACK.actions}>
                            <Button
                              type="button"
                              variant="primary"
                              disabled={saving || resetPassword.length < 8}
                              onClick={() => void doResetPassword(row.id)}
                            >
                              {t('staff.save')}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => {
                                setResetForId(null);
                                setResetPassword('');
                              }}
                            >
                              {t('staff.cancel')}
                            </Button>
                          </Stack>
                        </Stack>
                      ) : (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setResetForId(row.id);
                            setResetPassword('');
                          }}
                        >
                          {t('staff.resetPassword')}
                        </Button>
                      )}
                    </Stack>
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
