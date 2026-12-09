import { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Drawer from '@mui/material/Drawer';
import Stack from '@mui/material/Stack';
import QRCode from 'qrcode';
import {
  ApiError,
  apiRequest,
  getAccessToken,
  getSupportSessionId,
  setAccessToken,
  setSupportSessionId,
  subscribeAuthExpired,
} from './api';
import { INITIAL_PAGE_KEY } from './marketing/initial-page';
import {
  canConfirmCollection,
  collectionAmountIssue,
  collectionIdempotencyKey,
  contractOutstanding,
  isScheduleItemReceived,
  markCollectionSettled,
  remainingDue,
  scheduleCollectAction,
  type CollectionMethod,
} from './collect-payment';
import { BranchesPage } from './branches-page';
import { CreditsPage } from './credits-page';
import { DevicesPage } from './devices-page';
import { EnrollPage } from './enroll-page';
import { KycPanel } from './kyc-panel';
import { LineLinkPanel } from './line-link-panel';
import { LineSettingsPage } from './line-settings-page';
import { PaymentSettingsPage } from './payment-settings-page';
import { PlansPage } from './plans-page';
import { PlatformMdmCreditsPage } from './platform-mdm-credits-page';
import { PolicyPage } from './policy-page';
import { SalesAdminPage } from './sales-admin-page';
import { SalesPortalPage } from './sales-portal-page';
import { ShopSetupPage } from './shop-setup-page';
import { StaffPage } from './staff-page';
import {
  SupportHubPage,
  type SupportSessionActive,
} from './support-hub-page';
import { SupportContractsPage } from './support-contracts-page';
import { displayStatus } from './i18n';
import { LanguageSwitch, useI18n } from './i18n-context';
import {
  isGroupExpanded,
  prefersGroupedNav,
  readNavGroupExpanded,
  type NavGroupId,
  visibleNavGroups,
  writeNavGroupExpanded,
} from './nav-groups';
import {
  NavChevron,
  NavGroupIcon,
  NavLogoutIcon,
  NavPageIcon,
} from './nav-icons';
import { ReturnToStockPanel } from './return-to-stock-panel';
import {
  Alert,
  Button,
  CollectPaymentDialog,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  Page,
  Section,
  Select,
  Spinner,
  Table,
} from './ui';
import { MIP_TOKENS } from './ui/theme';

type AppPage =
  | 'products'
  | 'inventory'
  | 'customers'
  | 'applications'
  | 'contracts'
  | 'devices'
  | 'policy'
  | 'shopSetup'
  | 'paymentAccount'
  | 'plans'
  | 'staff'
  | 'branches'
  | 'enroll'
  | 'line'
  | 'credits'
  | 'platformCredits'
  | 'support'
  | 'salesPortal'
  | 'salesAdmin';

const OWNER_PAGES: AppPage[] = ['paymentAccount', 'plans', 'staff', 'branches'];

const SUPER_ADMIN_PAGES: AppPage[] = [
  'support',
  'devices',
  'contracts',
  'platformCredits',
  'salesAdmin',
];

const SALES_AGENT_PAGES: AppPage[] = ['salesPortal'];

type TenantMe = {
  name: string;
  slug: string;
  branches: { id: string; code: string; name: string }[];
};

const BASE_PAGES: AppPage[] = [
  'products',
  'inventory',
  'customers',
  'applications',
  'contracts',
  'devices',
  'policy',
  'shopSetup',
  'enroll',
  'line',
  'credits',
];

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

const DRAWER_WIDTH = 248;

const drawerPaperSx = {
  width: DRAWER_WIDTH,
  boxSizing: 'border-box',
  bgcolor: MIP_TOKENS.sidebar,
  color: MIP_TOKENS.text,
  border: 'none',
  borderRight: `1px solid ${MIP_TOKENS.border}`,
} as const;

function navRowSx(active: boolean) {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 1.25,
    width: '100%',
    m: 0,
    px: 1.25,
    py: 1,
    minHeight: 40,
    border: 0,
    borderRadius: '10px',
    cursor: 'pointer',
    textAlign: 'left',
    fontFamily: 'inherit',
    fontSize: 'var(--mip-font-size-md)',
    fontWeight: active ? 600 : 500,
    lineHeight: 'var(--mip-leading-normal)',
    letterSpacing: '0.005em',
    color: active ? MIP_TOKENS.text : MIP_TOKENS.sidebarMuted,
    bgcolor: active ? MIP_TOKENS.sidebarActive : 'transparent',
    '&:hover': {
      bgcolor: active ? MIP_TOKENS.sidebarActive : MIP_TOKENS.sidebarHover,
      color: MIP_TOKENS.text,
    },
  } as const;
}

function navChildSx(active: boolean) {
  return {
    display: 'flex',
    alignItems: 'center',
    width: '100%',
    m: 0,
    pl: 2,
    pr: 1.25,
    py: 0.85,
    minHeight: 36,
    border: 0,
    borderRadius: 0,
    borderLeft: `2px solid ${active ? MIP_TOKENS.sidebarRailActive : 'transparent'}`,
    cursor: 'pointer',
    textAlign: 'left',
    fontFamily: 'inherit',
    fontSize: 'var(--mip-font-size-md)',
    fontWeight: active ? 600 : 500,
    lineHeight: 'var(--mip-leading-normal)',
    color: active ? MIP_TOKENS.text : MIP_TOKENS.sidebarMuted,
    bgcolor: 'transparent',
    '&:hover': {
      color: MIP_TOKENS.text,
    },
  } as const;
}

async function runAction(
  action: () => Promise<void>,
  onError: (message: string | null) => void,
  apiError: (message: string) => string,
  fallback: string,
) {
  try {
    await action();
  } catch (err) {
    onError(err instanceof ApiError ? apiError(err.message) : fallback);
  }
}

export function App() {
  const { t, apiError } = useI18n();
  const [token, setToken] = useState<string | null>(getAccessToken());
  const [sessionExpired, setSessionExpired] = useState(false);
  const staffRole = token ? readStaffRole() : null;
  const isSuperAdmin = staffRole === 'SUPER_ADMIN';
  const isSalesAgent = staffRole === 'SALES_AGENT';
  const [page, setPage] = useState<AppPage>(() => {
    try {
      const initial = sessionStorage.getItem(INITIAL_PAGE_KEY);
      if (initial === 'shopSetup') {
        sessionStorage.removeItem(INITIAL_PAGE_KEY);
        return 'shopSetup';
      }
    } catch {
      /* ignore */
    }
    if (isSalesAgent) return 'salesPortal';
    return isSuperAdmin ? 'support' : 'contracts';
  });
  const [error, setError] = useState<string | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [supportSession, setSupportSession] = useState<SupportSessionActive | null>(
    null,
  );
  const navPages: AppPage[] = (() => {
    if (isSalesAgent) {
      return [...SALES_AGENT_PAGES];
    }
    if (isSuperAdmin) {
      return [...SUPER_ADMIN_PAGES];
    }
    const pages: AppPage[] = [...BASE_PAGES];
    if (staffRole === 'MERCHANT_OWNER') {
      const insertAt = pages.indexOf('shopSetup') + 1;
      pages.splice(insertAt, 0, ...OWNER_PAGES);
    }
    return pages;
  })();
  const [groupExpanded, setGroupExpanded] = useState(() => readNavGroupExpanded());
  const grouped = prefersGroupedNav(navPages);
  const groups = grouped ? visibleNavGroups(navPages) : [];

  // Expand the group that owns the current page only when the page changes —
  // not when the user collapses that group (avoids flicker / fight with toggle).
  useEffect(() => {
    if (!prefersGroupedNav(navPages)) return;
    const activeGroup = visibleNavGroups(navPages).find((g) =>
      (g.pages as readonly string[]).includes(page),
    );
    if (!activeGroup) return;
    setGroupExpanded((prev) => {
      if (isGroupExpanded(prev, activeGroup.id)) return prev;
      const next = { ...prev, [activeGroup.id]: true };
      writeNavGroupExpanded(next);
      return next;
    });
    // Intentionally depend on `page` only (plus role-derived navPages identity via staffRole).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- collapse must not re-open until navigation
  }, [page, staffRole, isSalesAgent, isSuperAdmin]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    void (async () => {
      try {
        const active = await apiRequest<SupportSessionActive | null>(
          '/api/v1/support/sessions/active',
        );
        if (active) {
          setSupportSessionId(active.id);
          setSupportSession(active);
        } else {
          setSupportSessionId(null);
          setSupportSession(null);
        }
      } catch {
        /* ignore bootstrap errors */
      }
    })();
  }, [isSuperAdmin]);

  useEffect(() => {
    return subscribeAuthExpired(() => {
      setAccessToken(null);
      setToken(null);
      setSessionExpired(true);
      setError(null);
      setLogoutOpen(false);
      window.location.assign('/login?expired=1');
    });
  }, []);

  useEffect(() => {
    if (token) return;
    // Unauthenticated entry is always the marketing landing (or /login).
    const path = window.location.pathname.replace(/\/$/, '') || '/';
    if (
      path === '/login' ||
      path === '/register' ||
      path === '/privacy' ||
      path === '/sales/register'
    ) {
      return;
    }
    if (sessionExpired) {
      window.location.assign('/login?expired=1');
      return;
    }
    window.location.assign('/');
  }, [token, sessionExpired]);

  if (!token) {
    return null;
  }

  function renderSidebar() {
    return (
    <Box
      component="nav"
      aria-label="Main"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 0.75,
        p: 2,
        height: '100%',
        bgcolor: MIP_TOKENS.sidebar,
        '& .lang-switch': {
          display: 'flex',
          gap: 0.5,
          mb: 1,
        },
        '& .lang-switch button': {
          color: MIP_TOKENS.sidebarMuted,
          borderColor: MIP_TOKENS.border,
          backgroundColor: 'transparent',
          minHeight: 32,
          px: 1,
        },
        '& .lang-switch button.active': {
          color: MIP_TOKENS.text,
          bgcolor: MIP_TOKENS.sidebarActive,
          borderColor: MIP_TOKENS.border,
        },
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          mb: 1.5,
          px: 0.5,
          fontSize: 'var(--mip-font-size-lg)',
          fontWeight: 700,
          lineHeight: 'var(--mip-leading-tight)',
          letterSpacing: 'var(--mip-tracking-tight)',
          color: MIP_TOKENS.text,
        }}
      >
        <Box
          aria-hidden
          sx={{
            width: 28,
            height: 28,
            borderRadius: '8px',
            bgcolor: MIP_TOKENS.text,
            color: '#fff',
            display: 'grid',
            placeItems: 'center',
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          M
        </Box>
        {t('nav.brand')}
      </Box>
      <LanguageSwitch />
      {grouped
        ? groups.map((group) => {
            const open = isGroupExpanded(groupExpanded, group.id);
            const panelId = `nav-group-${group.id}`;
            const groupActive = group.pages.includes(page as never);
            return (
              <Box
                key={group.id}
                sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}
              >
                <Box
                  component="button"
                  type="button"
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => {
                    const id: NavGroupId = group.id;
                    setGroupExpanded((prev) => {
                      const next = {
                        ...prev,
                        [id]: !isGroupExpanded(prev, id),
                      };
                      writeNavGroupExpanded(next);
                      return next;
                    });
                  }}
                  sx={{
                    ...navRowSx(groupActive && !open),
                    justifyContent: 'space-between',
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', color: 'inherit', flexShrink: 0 }}>
                      <NavGroupIcon id={group.id} />
                    </Box>
                    <Box
                      component="span"
                      sx={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {t(group.labelKey)}
                    </Box>
                  </Box>
                  <NavChevron open={open} />
                </Box>
                {open ? (
                  <Box
                    id={panelId}
                    role="group"
                    aria-label={t(group.labelKey)}
                    sx={{
                      display: 'flex',
                      flexDirection: 'column',
                      ml: '22px',
                      pl: 1.25,
                      borderLeft: `1px solid ${MIP_TOKENS.sidebarRail}`,
                      gap: 0.15,
                    }}
                  >
                    {group.pages.map((item) => (
                      <Box
                        component="button"
                        key={item}
                        type="button"
                        onClick={() => {
                          setPage(item as AppPage);
                          setError(null);
                          setNavOpen(false);
                        }}
                        sx={navChildSx(page === item)}
                      >
                        {t(`nav.${item}`)}
                      </Box>
                    ))}
                  </Box>
                ) : null}
              </Box>
            );
          })
        : navPages.map((item) => (
            <Box
              component="button"
              key={item}
              type="button"
              onClick={() => {
                setPage(item);
                setError(null);
                setNavOpen(false);
              }}
              sx={navRowSx(page === item)}
            >
              <Box sx={{ display: 'flex', color: 'inherit', flexShrink: 0 }}>
                <NavPageIcon page={item} />
              </Box>
              {t(`nav.${item}`)}
            </Box>
          ))}
      <Box sx={{ flex: 1 }} />
      <Box
        component="button"
        type="button"
        onClick={() => setLogoutOpen(true)}
        sx={navRowSx(false)}
      >
        <Box sx={{ display: 'flex', color: 'inherit', flexShrink: 0 }}>
          <NavLogoutIcon />
        </Box>
        {t('nav.logout')}
      </Box>
    </Box>
    );
  }

  async function endSupportSession() {
    const id = supportSession?.id ?? getSupportSessionId();
    if (!id) return;
    try {
      await apiRequest(`/api/v1/support/sessions/${id}/end`, { method: 'POST' });
      setSupportSessionId(null);
      setSupportSession(null);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? apiError(err.message) : t('support.endFailed'));
    }
  }

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <Drawer
        variant="temporary"
        open={navOpen}
        onClose={() => setNavOpen(false)}
        sx={{
          display: { xs: 'block', md: 'none' },
          '& .MuiDrawer-paper': drawerPaperSx,
        }}
      >
        {renderSidebar()}
      </Drawer>
      <Drawer
        variant="permanent"
        open
        elevation={0}
        sx={{
          display: { xs: 'none', md: 'block' },
          width: DRAWER_WIDTH,
          flexShrink: 0,
          '& .MuiDrawer-paper': drawerPaperSx,
        }}
      >
        {renderSidebar()}
      </Drawer>
      <Box component="main" sx={{ flex: 1, minWidth: 0, p: { xs: 2, md: 3 } }}>
        <Box sx={{ display: { xs: 'flex', md: 'none' }, alignItems: 'center', mb: 2 }}>
          <Button type="button" variant="ghost" onClick={() => setNavOpen(true)}>
            {t('nav.menu')}
          </Button>
        </Box>
        {error ? (
          <Box
            sx={{
              position: 'fixed',
              zIndex: 30,
              top: 2,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 'min(480px, calc(100% - 32px))',
              '& .MuiAlert-root': {
                boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
              },
              '& .MuiAlert-message': {
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: 1.5,
                width: '100%',
              },
            }}
          >
            <Alert tone="error">
              <span>{error}</span>
              <Box
                component="button"
                type="button"
                aria-label={t('common.dismiss')}
                onClick={() => setError(null)}
                sx={{
                  flex: 'none',
                  m: 0,
                  p: 0,
                  border: 0,
                  bgcolor: 'transparent',
                  color: 'inherit',
                  font: 'inherit',
                  fontSize: 'var(--mip-font-size-xl)',
                  fontWeight: 'var(--mip-weight-regular)',
                  lineHeight: 1,
                  cursor: 'pointer',
                }}
              >
                ×
              </Box>
            </Alert>
          </Box>
        ) : null}
        {logoutOpen ? (
          <ConfirmDialog
            title={t('logout.title')}
            body={t('logout.body')}
            confirmLabel={t('logout.confirm')}
            cancelLabel={t('logout.cancel')}
            onCancel={() => setLogoutOpen(false)}
            onConfirm={() => {
              setLogoutOpen(false);
              setSupportSessionId(null);
              setSupportSession(null);
              setAccessToken(null);
              setToken(null);
              window.location.assign('/');
            }}
          />
        ) : null}
        {isSuperAdmin && supportSession ? (
          <Box sx={{ mb: 2 }}>
            <Alert tone="info">
              <Box
                sx={{
                  display: 'flex',
                  flexDirection: { xs: 'column', sm: 'row' },
                  gap: 1,
                  alignItems: { sm: 'center' },
                  justifyContent: 'space-between',
                  width: '100%',
                }}
              >
                <span>
                  {t('support.banner', {
                    shop: `${supportSession.tenantName} (${supportSession.tenantSlug})`,
                  })}
                </span>
                <Button type="button" variant="ghost" onClick={() => void endSupportSession()}>
                  {t('support.endSession')}
                </Button>
              </Box>
            </Alert>
          </Box>
        ) : null}
        {isSalesAgent ? (
          <>
            {page === 'salesPortal' ? (
              <SalesPortalPage onError={setError} apiError={apiError} />
            ) : null}
          </>
        ) : isSuperAdmin ? (
          <>
            {page === 'support' ? (
              <SupportHubPage
                onError={setError}
                apiError={apiError}
                onSessionChange={setSupportSession}
              />
            ) : null}
            {page === 'devices' ? (
              supportSession ? (
                <DevicesPage onError={setError} apiError={apiError} />
              ) : (
                <Page title={t('nav.devices')}>
                  <Alert tone="info">{t('support.needSession')}</Alert>
                </Page>
              )
            ) : null}
            {page === 'contracts' ? (
              <SupportContractsPage
                onError={setError}
                apiError={apiError}
                hasSession={Boolean(supportSession)}
              />
            ) : null}
            {page === 'platformCredits' ? (
              <PlatformMdmCreditsPage
                onError={setError}
                apiError={apiError}
                sessionTenantId={supportSession?.tenantId ?? null}
                sessionTenantLabel={
                  supportSession
                    ? `${supportSession.tenantName} (${supportSession.tenantSlug})`
                    : null
                }
              />
            ) : null}
            {page === 'salesAdmin' ? (
              <SalesAdminPage onError={setError} apiError={apiError} />
            ) : null}
          </>
        ) : (
          <>
            {page === 'products' ? <ProductsPage onError={setError} apiError={apiError} /> : null}
            {page === 'inventory' ? <InventoryPage onError={setError} apiError={apiError} /> : null}
            {page === 'customers' ? <CustomersPage onError={setError} apiError={apiError} /> : null}
            {page === 'applications' ? (
              <ApplicationsPage onError={setError} apiError={apiError} />
            ) : null}
            {page === 'contracts' ? <ContractsPage onError={setError} apiError={apiError} /> : null}
            {page === 'devices' ? <DevicesPage onError={setError} apiError={apiError} /> : null}
            {page === 'policy' ? <PolicyPage onError={setError} apiError={apiError} /> : null}
            {page === 'staff' ? <StaffPage onError={setError} apiError={apiError} /> : null}
            {page === 'branches' ? <BranchesPage onError={setError} apiError={apiError} /> : null}
            {page === 'shopSetup' ? (
              <ShopSetupPage
                onError={setError}
                apiError={apiError}
                onOpenEnroll={() => {
                  setPage('enroll');
                  setError(null);
                }}
              />
            ) : null}
            {page === 'enroll' ? (
              <EnrollPage
                onError={setError}
                apiError={apiError}
                onOpenShopSetup={() => {
                  setPage('shopSetup');
                  setError(null);
                }}
              />
            ) : null}
            {page === 'line' ? <LineSettingsPage onError={setError} apiError={apiError} /> : null}
            {page === 'paymentAccount' ? (
              <PaymentSettingsPage onError={setError} apiError={apiError} />
            ) : null}
            {page === 'plans' ? <PlansPage onError={setError} apiError={apiError} /> : null}
            {page === 'credits' ? (
              <CreditsPage onError={setError} apiError={apiError} />
            ) : null}
          </>
        )}
      </Box>
    </Box>
  );
}

function ProductsPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<{ id: string; name: string; brand: string }[]>([]);
  const [variants, setVariants] = useState<
    { id: string; sku: string; color: string; storage: string; price: string; productName: string }[]
  >([]);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [productId, setProductId] = useState('');
  const [sku, setSku] = useState('');
  const [color, setColor] = useState('');
  const [storage, setStorage] = useState('');
  const [price, setPrice] = useState('');
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    try {
      const products = await apiRequest<{ id: string; name: string; brand: string }[]>(
        '/api/v1/products',
      );
      const listed = (
        await Promise.all(
          products.map(async (product) => {
            const items = await apiRequest<
              { id: string; sku: string; color: string; storage: string; price: string }[]
            >(`/api/v1/products/${product.id}/variants`);
            return items.map((item) => ({ ...item, productName: product.name }));
          }),
        )
      ).flat();
      setRows(products);
      setVariants(listed);
      if (!productId && products[0]) {
        setProductId(products[0].id);
      }
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('products.loadFailed'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <Page title={t('products.title')}>
      <Section title={t('products.new')}>
        <Box
          component="form"
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 2,
            maxWidth: MIP_TOKENS.formMax,
          }}
          onSubmit={async (event) => {
            event.preventDefault();
            try {
              await apiRequest('/api/v1/products', {
                method: 'POST',
                body: JSON.stringify({ name, brand }),
              });
              setName('');
              setBrand('');
              await refresh();
            } catch (err) {
              onError(err instanceof ApiError ? apiError(err.message) : t('common.actionFailed'));
            }
          }}
        >
          <FormField label={t('products.name')} htmlFor="product-name" required>
            <Input id="product-name" value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField label={t('products.brand')} htmlFor="product-brand" required>
            <Input id="product-brand" value={brand} onChange={(e) => setBrand(e.target.value)} />
          </FormField>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={1}
            sx={{ mt: 2, gridColumn: '1 / -1' }}
          >
            <Button type="submit" variant="primary">
              {t('products.create')}
            </Button>
          </Stack>
        </Box>
      </Section>
      <Section title={t('products.variantTitle')}>
        <Box
          component="form"
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 2,
            maxWidth: MIP_TOKENS.formMax,
          }}
          onSubmit={async (event) => {
            event.preventDefault();
            try {
              await apiRequest(`/api/v1/products/${productId}/variants`, {
                method: 'POST',
                body: JSON.stringify({ sku, color, storage, price }),
              });
              setSku('');
              setColor('');
              setStorage('');
              setPrice('');
              await refresh();
            } catch (err) {
              onError(err instanceof ApiError ? apiError(err.message) : t('common.actionFailed'));
            }
          }}
        >
          <FormField label={t('products.colName')} htmlFor="variant-product" required>
            <Select
              id="variant-product"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
            >
              {rows.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t('products.sku')} htmlFor="variant-sku" required>
            <Input id="variant-sku" value={sku} onChange={(e) => setSku(e.target.value)} />
          </FormField>
          <FormField label={t('products.color')} htmlFor="variant-color" required>
            <Input id="variant-color" value={color} onChange={(e) => setColor(e.target.value)} />
          </FormField>
          <FormField label={t('products.storage')} htmlFor="variant-storage" required>
            <Input
              id="variant-storage"
              value={storage}
              onChange={(e) => setStorage(e.target.value)}
            />
          </FormField>
          <FormField label={t('products.price')} htmlFor="variant-price" required>
            <Input id="variant-price" value={price} onChange={(e) => setPrice(e.target.value)} />
          </FormField>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={1}
            sx={{ mt: 2, gridColumn: '1 / -1' }}
          >
            <Button type="submit" variant="primary" disabled={!productId}>
              {t('products.variantCreate')}
            </Button>
          </Stack>
        </Box>
        {variants.length === 0 ? (
          <EmptyState>{t('products.variantsEmpty')}</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>{t('products.colName')}</th>
                <th>{t('products.sku')}</th>
                <th>{t('products.colVariant')}</th>
              </tr>
            </thead>
            <tbody>
              {variants.map((variant) => (
                <tr key={variant.id}>
                  <td>
                    {variant.productName} {variant.color} {variant.storage}
                  </td>
                  <td>{variant.sku}</td>
                  <td>{variant.price}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>
      <Section title={t('products.title')}>
        {loading ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState>{t('products.empty')}</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>{t('products.colName')}</th>
                <th>{t('products.colBrand')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.name}</td>
                  <td>{row.brand}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>
    </Page>
  );
}

function InventoryPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<
    { id: string; imei: string | null; serial: string | null; status: string }[]
  >([]);
  const [variants, setVariants] = useState<{ id: string; label: string }[]>([]);
  const [imei, setImei] = useState('');
  const [serial, setSerial] = useState('');
  const [variantId, setVariantId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState<TenantMe['branches']>([]);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    try {
      const [imeis, me, products] = await Promise.all([
        apiRequest<
          { id: string; imei: string | null; serial: string | null; status: string }[]
        >('/api/v1/inventory/imeis'),
        apiRequest<TenantMe>('/api/v1/tenants/me'),
        apiRequest<{ id: string; name: string }[]>('/api/v1/products'),
      ]);
      const listed = (
        await Promise.all(
          products.map(async (product) => {
            const items = await apiRequest<{ id: string; sku: string; color: string }[]>(
              `/api/v1/products/${product.id}/variants`,
            );
            return items.map((item) => ({
              id: item.id,
              label: `${product.name} ${item.sku} ${item.color}`,
            }));
          }),
        )
      ).flat();
      setRows(imeis);
      setVariants(listed);
      setBranches(me.branches ?? []);
      if (!variantId && listed[0]) {
        setVariantId(listed[0].id);
      }
      const nextBranches = me.branches ?? [];
      if (!branchId || !nextBranches.some((b) => b.id === branchId)) {
        setBranchId(nextBranches[0]?.id ?? '');
      }
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('inventory.loadFailed'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <Page title={t('inventory.title')}>
      <Section title={t('inventory.new')}>
        <Box
          component="form"
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 2,
            maxWidth: MIP_TOKENS.formMax,
          }}
          onSubmit={async (event) => {
            event.preventDefault();
            if (!imei.trim() && !serial.trim()) {
              onError(t('inventory.identityRequired'));
              return;
            }
            if (!variantId) {
              onError(t('inventory.noVariant'));
              return;
            }
            try {
              await apiRequest('/api/v1/inventory/imeis/receive', {
                method: 'POST',
                body: JSON.stringify({
                  branchId,
                  variantId,
                  ...(imei.trim() ? { imei: imei.trim() } : {}),
                  ...(serial.trim() ? { serial: serial.trim() } : {}),
                  reason: t('inventory.receiveReason'),
                }),
              });
              setVariantId(variants[0]?.id ?? '');
              setImei('');
              setSerial('');
              onError(null);
              await refresh();
            } catch (err) {
              onError(
                err instanceof ApiError ? apiError(err.message) : t('inventory.receiveFailed'),
              );
            }
          }}
        >
          <FormField label={t('inventory.variantId')} htmlFor="inventory-variant" required>
            <Select
              id="inventory-variant"
              value={variantId}
              onChange={(e) => setVariantId(e.target.value)}
            >
              {variants.map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {variant.label}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t('inventory.branch')} htmlFor="inventory-branch" required>
            <Select
              id="inventory-branch"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
            >
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.code} — {branch.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t('inventory.imei')} htmlFor="inventory-imei">
            <Input id="inventory-imei" value={imei} onChange={(e) => setImei(e.target.value)} />
          </FormField>
          <FormField label={t('inventory.serial')} htmlFor="inventory-serial">
            <Input
              id="inventory-serial"
              value={serial}
              onChange={(e) => setSerial(e.target.value)}
            />
          </FormField>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={1}
            sx={{ mt: 2, gridColumn: '1 / -1' }}
          >
            <Button type="submit" variant="primary">
              {t('inventory.receive')}
            </Button>
          </Stack>
        </Box>
      </Section>
      <Section title={t('inventory.title')}>
        {loading ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState>{t('inventory.empty')}</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>{t('inventory.colImei')}</th>
                <th>{t('inventory.colSerial')}</th>
                <th>{t('inventory.colStatus')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.imei ?? '—'}</td>
                  <td>{row.serial ?? '—'}</td>
                  <td>{displayStatus(t, 'imei', row.status)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>
    </Page>
  );
}

function CustomersPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<
    { id: string; fullName: string; phone: string; nationalIdMasked: string }[]
  >([]);
  const [kycCases, setKycCases] = useState<{ customerId: string; status: string }[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [loading, setLoading] = useState(true);

  function latestKyc(customerId: string) {
    return kycCases.find((item) => item.customerId === customerId)?.status ?? 'NONE';
  }

  async function refresh() {
    setLoading(true);
    try {
      const [customers, cases] = await Promise.all([
        apiRequest<{ id: string; fullName: string; phone: string; nationalIdMasked: string }[]>(
          '/api/v1/customers',
        ),
        apiRequest<{ customerId: string; status: string }[]>('/api/v1/kyc-cases'),
      ]);
      setRows(customers);
      setKycCases(cases);
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('customers.loadFailed'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <Page title={t('customers.title')}>
      <Section title={t('customers.new')}>
        <Box
          component="form"
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 2,
            maxWidth: MIP_TOKENS.formMax,
          }}
          onSubmit={async (event) => {
            event.preventDefault();
            await runAction(
              async () => {
                await apiRequest('/api/v1/customers', {
                  method: 'POST',
                  body: JSON.stringify({ fullName, phone, nationalId }),
                });
                setFullName('');
                setPhone('');
                setNationalId('');
                await refresh();
              },
              onError,
              apiError,
              t('common.actionFailed'),
            );
          }}
        >
          <FormField label={t('customers.fullName')} htmlFor="customer-name" required>
            <Input
              id="customer-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </FormField>
          <FormField label={t('customers.phone')} htmlFor="customer-phone" required>
            <Input id="customer-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </FormField>
          <Box sx={{ gridColumn: '1 / -1' }}>
            <FormField
              label={t('customers.nationalId')}
              htmlFor="customer-nid"
              required
              helperText={t('customers.nationalIdHelper')}
            >
              <Input
                id="customer-nid"
                value={nationalId}
                onChange={(e) => setNationalId(e.target.value)}
              />
            </FormField>
          </Box>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={1}
            sx={{ mt: 2, gridColumn: '1 / -1' }}
          >
            <Button type="submit" variant="primary">
              {t('customers.create')}
            </Button>
          </Stack>
        </Box>
      </Section>
      <Section title={t('customers.title')}>
        {loading ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState>{t('customers.empty')}</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>{t('customers.colName')}</th>
                <th>{t('customers.colPhone')}</th>
                <th>{t('customers.colNationalId')}</th>
                <th>{t('customers.colKyc')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.fullName}</td>
                  <td>{row.phone}</td>
                  <td>{row.nationalIdMasked}</td>
                  <td>{t(`kyc.status.${latestKyc(row.id)}`)}</td>
                  <td>
                    <Button type="button" variant="secondary" onClick={() => setSelectedId(row.id)}>
                      {t('kyc.open')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>
      {selectedId ? (
        <>
          <KycPanel
            customerId={selectedId}
            customerName={rows.find((row) => row.id === selectedId)?.fullName ?? ''}
            onError={onError}
            apiError={apiError}
            onUpdated={refresh}
          />
          <LineLinkPanel
            customerId={selectedId}
            onError={onError}
            apiError={apiError}
          />
        </>
      ) : null}
    </Page>
  );
}

function ApplicationsPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<{ id: string; status: string; customerId: string }[]>([]);
  const [customerNames, setCustomerNames] = useState<Record<string, string>>({});
  const [customers, setCustomers] = useState<{ id: string; fullName: string; phone: string }[]>([]);
  const [devices, setDevices] = useState<{ id: string; imei: string | null; serial: string | null }[]>(
    [],
  );
  const [plans, setPlans] = useState<
    {
      id: string;
      code: string;
      name: string;
      termMonths: number;
      interestMethod: 'FLAT' | 'REDUCING';
    }[]
  >([]);
  const [customerId, setCustomerId] = useState('');
  const [imeiUnitId, setImeiUnitId] = useState('');
  const [planId, setPlanId] = useState('');
  const [principal, setPrincipal] = useState('12000.00');
  const [downPayment, setDownPayment] = useState('2000.00');
  const [loading, setLoading] = useState(true);

  function keepOrFirst(current: string, ids: string[]) {
    return ids.includes(current) ? current : (ids[0] ?? '');
  }

  async function refresh() {
    setLoading(true);
    try {
      const [apps, planRows, customerRows, kycCases, stock] = await Promise.all([
        apiRequest<{ id: string; status: string; customerId: string }[]>('/api/v1/applications'),
        apiRequest<
          {
            id: string;
            code: string;
            name: string;
            termMonths: number;
            interestMethod: 'FLAT' | 'REDUCING';
          }[]
        >('/api/v1/installment-plans'),
        apiRequest<{ id: string; fullName: string; phone: string }[]>('/api/v1/customers'),
        apiRequest<{ customerId: string; status: string }[]>('/api/v1/kyc-cases'),
        apiRequest<{ id: string; imei: string | null; serial: string | null }[]>(
          '/api/v1/inventory/imeis?status=AVAILABLE',
        ),
      ]);
      const approvedCustomerIds = new Set(
        kycCases.filter((item) => item.status === 'APPROVED').map((item) => item.customerId),
      );
      const eligible = customerRows.filter((customer) => approvedCustomerIds.has(customer.id));
      setRows(apps);
      setCustomerNames(
        Object.fromEntries(customerRows.map((customer) => [customer.id, customer.fullName])),
      );
      setPlans(planRows);
      setCustomers(eligible);
      setDevices(stock);
      setCustomerId((current) => keepOrFirst(current, eligible.map((customer) => customer.id)));
      setImeiUnitId((current) => keepOrFirst(current, stock.map((device) => device.id)));
      setPlanId((current) => keepOrFirst(current, planRows.map((plan) => plan.id)));
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('applications.loadFailed'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <Page title={t('applications.title')}>
      <Section title={t('applications.new')}>
        <Stack
          component="form"
          spacing={2}
          sx={{ maxWidth: MIP_TOKENS.formMax }}
          onSubmit={async (event) => {
            event.preventDefault();
            if (!customerId || !imeiUnitId || !planId) {
              onError(t('applications.choose'));
              return;
            }
            await runAction(
              async () => {
                await apiRequest('/api/v1/applications', {
                  method: 'POST',
                  body: JSON.stringify({
                    customerId,
                    imeiUnitId,
                    planId,
                    principal,
                    downPayment,
                  }),
                });
                await refresh();
              },
              onError,
              apiError,
              t('common.actionFailed'),
            );
          }}
        >
          <FormField label={t('applications.customerId')} htmlFor="app-customer" required>
            <Select
              id="app-customer"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
            >
              {customers.length === 0 ? (
                <option value="">{t('applications.noCustomer')}</option>
              ) : null}
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.fullName} · {customer.phone}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t('applications.imeiUnitId')} htmlFor="app-imei" required>
            <Select id="app-imei" value={imeiUnitId} onChange={(e) => setImeiUnitId(e.target.value)}>
              {devices.length === 0 ? (
                <option value="">{t('applications.noDevice')}</option>
              ) : null}
              {devices.map((device) => (
                <option key={device.id} value={device.id}>
                  {device.imei || device.serial || device.id}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t('applications.plan')} htmlFor="app-plan" required>
            <Select id="app-plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              {plans.length === 0 ? <option value="">{t('applications.noPlan')}</option> : null}
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name} · {plan.code} ·{' '}
                  {plan.interestMethod === 'REDUCING'
                    ? t('plans.methodReducing')
                    : t('plans.methodFlat')}{' '}
                  · {plan.termMonths}
                </option>
              ))}
            </Select>
          </FormField>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
              gap: 2,
              maxWidth: MIP_TOKENS.formMax,
            }}
          >
            <FormField label={t('applications.principal')} htmlFor="app-principal" required>
              <Input
                id="app-principal"
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
              />
            </FormField>
            <FormField label={t('applications.downPayment')} htmlFor="app-down" required>
              <Input
                id="app-down"
                value={downPayment}
                onChange={(e) => setDownPayment(e.target.value)}
              />
            </FormField>
          </Box>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ mt: 2 }}>
            <Button type="submit" variant="primary">
              {t('applications.create')}
            </Button>
          </Stack>
        </Stack>
      </Section>
      <Section title={t('applications.title')}>
        {loading ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState>{t('applications.empty')}</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>{t('applications.colId')}</th>
                <th>{t('applications.colStatus')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{customerNames[row.customerId] ?? '—'}</td>
                  <td>{displayStatus(t, 'application', row.status)}</td>
                  <td>
                    <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={async () => {
                          await runAction(
                            async () => {
                              await apiRequest(`/api/v1/applications/${row.id}/submit`, {
                                method: 'POST',
                              });
                              await refresh();
                            },
                            onError,
                            apiError,
                            t('common.actionFailed'),
                          );
                        }}
                      >
                        {t('applications.submit')}
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        onClick={async () => {
                          await runAction(
                            async () => {
                              await apiRequest(`/api/v1/applications/${row.id}/decision`, {
                                method: 'POST',
                                body: JSON.stringify({
                                  decision: 'APPROVE',
                                  reason: t('applications.approveReason'),
                                }),
                              });
                              await refresh();
                            },
                            onError,
                            apiError,
                            t('common.actionFailed'),
                          );
                        }}
                      >
                        {t('applications.approve')}
                      </Button>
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

type ScheduleItem = {
  id: string;
  seq: number;
  totalDue: string;
  amountPaid: string;
  status: string;
};

type DirectQrView = {
  payload: string;
  amount: string;
  displayName: string;
  mobileMasked: string;
  imageUrl: string | null;
};

type StripeIntentView = {
  id: string;
  amount: string;
  status: string;
  imageUrl: string | null;
};

type CollectRail = 'STRIPE' | 'DIRECT_QR';

async function stripeIntentImageUrl(qrPayload: unknown): Promise<string | null> {
  if (
    qrPayload &&
    typeof qrPayload === 'object' &&
    'imageUrlPng' in qrPayload &&
    typeof (qrPayload as { imageUrlPng?: unknown }).imageUrlPng === 'string'
  ) {
    return (qrPayload as { imageUrlPng: string }).imageUrlPng;
  }
  const raw =
    typeof qrPayload === 'string'
      ? qrPayload
      : qrPayload &&
          typeof qrPayload === 'object' &&
          'data' in qrPayload &&
          typeof (qrPayload as { data?: unknown }).data === 'string'
        ? (qrPayload as { data: string }).data
        : null;
  if (!raw) {
    return null;
  }
  return QRCode.toDataURL(raw, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 240,
  });
}

function paymentTransportMessage(
  err: unknown,
  timeout: string,
  network: string,
): string | null {
  if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    return timeout;
  }
  if (err instanceof TypeError) {
    return network;
  }
  return null;
}

function ContractsPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<
    { id: string; contractNumber: string; status: string; applicationId: string; customerId: string }[]
  >([]);
  const [approvedApps, setApprovedApps] = useState<{ id: string; customerId: string; status: string }[]>(
    [],
  );
  const [customerNames, setCustomerNames] = useState<Record<string, string>>({});
  const [applicationId, setApplicationId] = useState('');
  const [selected, setSelected] = useState<{
    id: string;
    contractNumber: string;
    status: string;
    scheduleItems: ScheduleItem[];
  } | null>(null);
  const [amount, setAmount] = useState('100.00');
  const [loading, setLoading] = useState(true);
  const [collectItem, setCollectItem] = useState<ScheduleItem | null>(null);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectMethod, setCollectMethod] = useState<CollectionMethod | null>(null);
  const [collectError, setCollectError] = useState<string | null>(null);
  const [collectNotice, setCollectNotice] = useState<string | null>(null);
  const [collecting, setCollecting] = useState(false);
  const [collectRail, setCollectRail] = useState<CollectRail>('STRIPE');
  const [directQr, setDirectQr] = useState<DirectQrView | null>(null);
  const [directQrError, setDirectQrError] = useState<string | null>(null);
  const [directQrSubmitting, setDirectQrSubmitting] = useState(false);
  const [directQrConfirming, setDirectQrConfirming] = useState(false);
  const [stripeIntent, setStripeIntent] = useState<StripeIntentView | null>(null);
  const [stripeError, setStripeError] = useState<string | null>(null);
  const [stripeSubmitting, setStripeSubmitting] = useState(false);
  const confirmKey = useRef(crypto.randomUUID());
  const stripeIdempotencyKey = useRef(crypto.randomUUID());

  async function refresh() {
    setLoading(true);
    try {
      const [contracts, applications, customerRows] = await Promise.all([
        apiRequest<
          {
            id: string;
            contractNumber: string;
            status: string;
            applicationId: string;
            customerId: string;
          }[]
        >('/api/v1/contracts'),
        apiRequest<{ id: string; status: string; customerId: string }[]>('/api/v1/applications'),
        apiRequest<{ id: string; fullName: string }[]>('/api/v1/customers'),
      ]);
      setCustomerNames(
        Object.fromEntries(customerRows.map((customer) => [customer.id, customer.fullName])),
      );
      const taken = new Set(
        contracts
          .filter((contract) => contract.status !== 'CANCELLED')
          .map((contract) => contract.applicationId),
      );
      const approved = applications.filter(
        (application) => application.status === 'APPROVED' && !taken.has(application.id),
      );
      setRows(contracts);
      setApprovedApps(approved);
      setApplicationId((current) =>
        approved.some((application) => application.id === current)
          ? current
          : (approved[0]?.id ?? ''),
      );
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('contracts.loadFailed'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  const outstanding = selected ? contractOutstanding(selected.scheduleItems) : '0.00';
  const collectIssue = collectItem ? collectionAmountIssue(collectAmount, outstanding) : null;
  const collectAmountError =
    collectIssue === 'empty'
      ? t('contracts.amountEmpty')
      : collectIssue === 'invalid'
        ? t('contracts.amountInvalid')
        : collectIssue === 'zero'
          ? t('contracts.amountZero')
          : collectIssue === 'exceeds'
            ? t('contracts.amountExceeds', { outstanding })
            : null;
  const collectReady = canConfirmCollection({
    amount: collectAmount,
    outstanding,
    method: collectMethod,
    submitting: collecting,
  });

  async function reloadSelected(contractId: string) {
    const detail = await apiRequest<{
      id: string;
      contractNumber: string;
      status: string;
      scheduleItems: ScheduleItem[];
    }>(`/api/v1/contracts/${contractId}`, {
      cache: 'no-store',
    });
    setSelected(detail);
    return detail;
  }

  // Poll Stripe intent while awaiting webhook / LINE slip settle; refresh schedule on SUCCEEDED.
  useEffect(() => {
    if (!selected || !stripeIntent || stripeIntent.status !== 'AWAITING_PROVIDER') {
      return;
    }
    const contractId = selected.id;
    const intentId = stripeIntent.id;
    let cancelled = false;

    async function tick() {
      try {
        const latest = await apiRequest<{
          id: string;
          status: string;
          amount: string;
        }>(`/api/v1/payment-intents/${intentId}`, {
          signal: AbortSignal.timeout(15000),
        });
        if (cancelled) {
          return;
        }
        if (latest.status === 'SUCCEEDED') {
          setStripeIntent((prev) =>
            prev ? { ...prev, status: 'SUCCEEDED' } : prev,
          );
          await reloadSelected(contractId);
          if (!cancelled) {
            setCollectNotice(t('contracts.autoCollected'));
            setStripeIntent(null);
          }
          return;
        }
        if (latest.status === 'FAILED') {
          setStripeIntent((prev) =>
            prev ? { ...prev, status: 'FAILED' } : prev,
          );
          setStripeError(t('contracts.promptPayFailed'));
        }
      } catch {
        // Transient network errors — keep polling.
      }
    }

    void tick();
    const timer = window.setInterval(() => {
      void tick();
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selected?.id, stripeIntent?.id, stripeIntent?.status, t]);

  // Soft-refresh schedule so LINE auto-receive updates rows without a full page reload.
  useEffect(() => {
    if (!selected || selected.status !== 'ACTIVE') {
      return;
    }
    const contractId = selected.id;
    const timer = window.setInterval(() => {
      void reloadSelected(contractId);
    }, 8000);
    return () => {
      window.clearInterval(timer);
    };
  }, [selected?.id, selected?.status]);

  return (
    <Page title={t('contracts.title')}>
      <Section title={t('contracts.new')}>
        <Stack
          component="form"
          spacing={2}
          sx={{ maxWidth: MIP_TOKENS.formMax }}
          onSubmit={async (event) => {
            event.preventDefault();
            if (!applicationId) {
              onError(t('contracts.chooseApplication'));
              return;
            }
            await runAction(
              async () => {
                await apiRequest(`/api/v1/applications/${applicationId}/contracts`, {
                  method: 'POST',
                });
                await refresh();
              },
              onError,
              apiError,
              t('common.actionFailed'),
            );
          }}
        >
          <FormField label={t('contracts.applicationId')} htmlFor="contract-app" required>
            <Select
              id="contract-app"
              value={applicationId}
              onChange={(e) => setApplicationId(e.target.value)}
            >
              {approvedApps.length === 0 ? (
                <option value="">{t('contracts.noApproved')}</option>
              ) : null}
              {approvedApps.map((application) => (
                <option key={application.id} value={application.id}>
                  {customerNames[application.customerId] ?? '—'} ·{' '}
                  {displayStatus(t, 'application', application.status)}
                </option>
              ))}
            </Select>
          </FormField>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ mt: 2 }}>
            <Button type="submit" variant="primary">
              {t('contracts.create')}
            </Button>
          </Stack>
        </Stack>
      </Section>
      <Section title={t('contracts.list')}>
        {loading ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState>{t('contracts.empty')}</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>{t('contracts.colId')}</th>
                <th>{t('contracts.colCustomer')}</th>
                <th>{t('contracts.colStatus')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.contractNumber}</td>
                  <td>{customerNames[row.customerId] ?? '—'}</td>
                  <td>{displayStatus(t, 'contract', row.status)}</td>
                  <td>
                    <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={async () => {
                          await runAction(
                            async () => {
                              setSelected(await apiRequest(`/api/v1/contracts/${row.id}`));
                              onError(null);
                            },
                            onError,
                            apiError,
                            t('common.actionFailed'),
                          );
                        }}
                      >
                        {t('contracts.open')}
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        onClick={async () => {
                          await runAction(
                            async () => {
                              await apiRequest(`/api/v1/contracts/${row.id}/activate`, {
                                method: 'POST',
                              });
                              await refresh();
                            },
                            onError,
                            apiError,
                            t('common.actionFailed'),
                          );
                        }}
                      >
                        {t('contracts.activate')}
                      </Button>
                    </Stack>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>
      {selected ? (
        <Section title={t('contracts.detailTitle', { id: selected.contractNumber })}>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={1}
            sx={{ alignItems: { md: 'center' }, mb: 1 }}
          >
            <p style={{ margin: 0 }}>
              {t('contracts.status', {
                status: displayStatus(t, 'contract', selected.status),
              })}
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                void (async () => {
                  try {
                    const beforePaid = selected.scheduleItems.filter((i) =>
                      isScheduleItemReceived(i.status, i.amountPaid, i.totalDue),
                    ).length;
                    const detail = await reloadSelected(selected.id);
                    const afterPaid = detail.scheduleItems.filter((i) =>
                      isScheduleItemReceived(i.status, i.amountPaid, i.totalDue),
                    ).length;
                    if (afterPaid > beforePaid) {
                      setCollectNotice(t('contracts.autoCollected'));
                    } else {
                      setCollectNotice(
                        t('contracts.scheduleRefreshed', {
                          paid: String(afterPaid),
                          total: String(detail.scheduleItems.length),
                        }),
                      );
                    }
                  } catch (err) {
                    onError(
                      err instanceof Error
                        ? apiError(err.message)
                        : 'รีเฟรชงวดไม่สำเร็จ',
                    );
                  }
                })();
              }}
            >
              {t('contracts.refreshSchedule')}
            </Button>
          </Stack>
          <Table>
            <thead>
              <tr>
                <th>{t('contracts.colSeq')}</th>
                <th>{t('contracts.colDue')}</th>
                <th>{t('contracts.colPaid')}</th>
                <th>{t('contracts.colStatus')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {selected.scheduleItems.map((item) => {
                const received = isScheduleItemReceived(
                  item.status,
                  item.amountPaid,
                  item.totalDue,
                );
                const action = scheduleCollectAction(
                  item.status,
                  item.amountPaid,
                  item.totalDue,
                );
                const actionLabel =
                  action === 'received'
                    ? t('contracts.received')
                    : action === 'collectMore'
                      ? t('contracts.collectMore')
                      : t('contracts.collect');
                return (
                  <tr key={item.id}>
                    <td>{item.seq}</td>
                    <td>{item.totalDue}</td>
                    <td>{item.amountPaid}</td>
                    <td>{displayStatus(t, 'schedule', item.status)}</td>
                    <td>
                      <Button
                        type="button"
                        variant={received ? 'secondary' : 'primary'}
                        disabled={received || selected.status !== 'ACTIVE' || collecting}
                        onClick={() => {
                          setCollectItem(item);
                          setCollectAmount(remainingDue(item.totalDue, item.amountPaid));
                          setCollectMethod(null);
                          setCollectError(null);
                          setCollectNotice(null);
                        }}
                      >
                        {actionLabel}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          {collectNotice ? <Alert tone="success">{collectNotice}</Alert> : null}
          <Stack spacing={2} sx={{ maxWidth: MIP_TOKENS.formMax, mb: 2 }}>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
              <Button
                type="button"
                variant={collectRail === 'STRIPE' ? 'primary' : 'secondary'}
                onClick={() => {
                  setCollectRail('STRIPE');
                  setDirectQr(null);
                  setDirectQrError(null);
                }}
              >
                {t('contracts.railStripe')}
              </Button>
              <Button
                type="button"
                variant={collectRail === 'DIRECT_QR' ? 'primary' : 'secondary'}
                onClick={() => {
                  setCollectRail('DIRECT_QR');
                  setStripeIntent(null);
                  setStripeError(null);
                }}
              >
                {t('contracts.railDirectQr')}
              </Button>
            </Stack>
            <Alert tone="info">
              {collectRail === 'STRIPE'
                ? t('contracts.stripeAutoHint')
                : t('contracts.directPromptPayHint')}
            </Alert>
            {collectRail === 'STRIPE' ? (
              <Stack
                component="form"
                spacing={2}
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (stripeSubmitting || !selected) {
                    return;
                  }
                  setStripeSubmitting(true);
                  setStripeError(null);
                  setStripeIntent(null);
                  try {
                    const intent = await apiRequest<{
                      id: string;
                      amount: string;
                      status: string;
                      qrPayload: unknown;
                    }>(`/api/v1/contracts/${selected.id}/payment-intents`, {
                      method: 'POST',
                      headers: { 'Idempotency-Key': stripeIdempotencyKey.current },
                      body: JSON.stringify({ amount }),
                      signal: AbortSignal.timeout(20000),
                    });
                    const imageUrl = await stripeIntentImageUrl(intent.qrPayload);
                    setStripeIntent({
                      id: intent.id,
                      amount: intent.amount,
                      status: intent.status,
                      imageUrl,
                    });
                    stripeIdempotencyKey.current = crypto.randomUUID();
                    onError(null);
                  } catch (err) {
                    setStripeError(
                      paymentTransportMessage(
                        err,
                        t('contracts.timeout'),
                        t('contracts.network'),
                      ) ??
                        (err instanceof ApiError
                          ? apiError(err.message)
                          : t('common.actionFailed')),
                    );
                  } finally {
                    setStripeSubmitting(false);
                  }
                }}
              >
                <FormField label={t('contracts.amount')} htmlFor="pay-amount-stripe" required>
                  <Input
                    id="pay-amount-stripe"
                    inputMode="decimal"
                    value={amount}
                    disabled={stripeSubmitting}
                    onChange={(e) => {
                      setAmount(e.target.value);
                      setStripeIntent(null);
                      stripeIdempotencyKey.current = crypto.randomUUID();
                    }}
                  />
                </FormField>
                <Button
                  type="submit"
                  variant="primary"
                  loading={stripeSubmitting}
                  disabled={selected.status !== 'ACTIVE' || stripeSubmitting}
                >
                  {t('contracts.createIntent')}
                </Button>
              </Stack>
            ) : (
              <Stack
                component="form"
                spacing={2}
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (directQrSubmitting) {
                    return;
                  }
                  setDirectQrSubmitting(true);
                  setDirectQrError(null);
                  setDirectQr(null);
                  try {
                    const qr = await apiRequest<{
                      payload: string;
                      amount: string;
                      displayName: string;
                      mobileMasked: string;
                    }>(`/api/v1/contracts/${selected.id}/direct-promptpay-qr`, {
                      method: 'POST',
                      body: JSON.stringify({ amount }),
                      signal: AbortSignal.timeout(20000),
                    });
                    const imageUrl = await QRCode.toDataURL(qr.payload, {
                      errorCorrectionLevel: 'M',
                      margin: 1,
                      width: 240,
                    });
                    setDirectQr({ ...qr, imageUrl });
                    confirmKey.current = crypto.randomUUID();
                    onError(null);
                  } catch (err) {
                    setDirectQrError(
                      paymentTransportMessage(
                        err,
                        t('contracts.timeout'),
                        t('contracts.network'),
                      ) ??
                        (err instanceof ApiError
                          ? apiError(err.message)
                          : t('common.actionFailed')),
                    );
                  } finally {
                    setDirectQrSubmitting(false);
                  }
                }}
              >
                <FormField label={t('contracts.amount')} htmlFor="pay-amount" required>
                  <Input
                    id="pay-amount"
                    inputMode="decimal"
                    value={amount}
                    disabled={directQrSubmitting || directQrConfirming}
                    onChange={(e) => {
                      setAmount(e.target.value);
                      setDirectQr(null);
                      confirmKey.current = crypto.randomUUID();
                    }}
                  />
                </FormField>
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
                  <Button
                    type="submit"
                    variant="primary"
                    loading={directQrSubmitting}
                    disabled={
                      selected.status !== 'ACTIVE' ||
                      directQrSubmitting ||
                      directQrConfirming
                    }
                  >
                    {t('contracts.createIntent')}
                  </Button>
                  {directQr ? (
                    <Button
                      type="button"
                      variant="secondary"
                      loading={directQrConfirming}
                      disabled={directQrConfirming || selected.status !== 'ACTIVE'}
                      onClick={() => {
                        if (!selected || !directQr || directQrConfirming) {
                          return;
                        }
                        void (async () => {
                          setDirectQrConfirming(true);
                          setDirectQrError(null);
                          try {
                            await apiRequest(
                              `/api/v1/contracts/${selected.id}/collections`,
                              {
                                method: 'POST',
                                headers: { 'Idempotency-Key': confirmKey.current },
                                body: JSON.stringify({
                                  amount: directQr.amount,
                                  method: 'PROMPTPAY_QR',
                                }),
                                signal: AbortSignal.timeout(20000),
                              },
                            );
                            confirmKey.current = crypto.randomUUID();
                            await reloadSelected(selected.id);
                            setDirectQr(null);
                            setCollectNotice(t('contracts.collected'));
                            onError(null);
                          } catch (err) {
                            setDirectQrError(
                              paymentTransportMessage(
                                err,
                                t('contracts.timeout'),
                                t('contracts.network'),
                              ) ??
                                (err instanceof ApiError
                                  ? apiError(err.message)
                                  : t('common.actionFailed')),
                            );
                          } finally {
                            setDirectQrConfirming(false);
                          }
                        })();
                      }}
                    >
                      {t('contracts.confirmDirectPromptPay')}
                    </Button>
                  ) : null}
                </Stack>
              </Stack>
            )}
            {stripeError ? <Alert tone="error">{stripeError}</Alert> : null}
            {directQrError ? <Alert tone="error">{directQrError}</Alert> : null}
            {stripeIntent ? (
              <Stack spacing={1}>
                <Alert
                  tone={
                    stripeIntent.status === 'SUCCEEDED'
                      ? 'success'
                      : stripeIntent.status === 'FAILED'
                        ? 'error'
                        : 'info'
                  }
                >
                  {stripeIntent.status === 'SUCCEEDED'
                    ? t('contracts.stripeSucceeded')
                    : stripeIntent.status === 'FAILED'
                      ? t('contracts.promptPayFailed')
                      : t('contracts.stripeAwaiting')}
                </Alert>
                {stripeIntent.imageUrl ? (
                  <Box
                    component="img"
                    src={stripeIntent.imageUrl}
                    alt="PromptPay QR"
                    sx={{ width: 240, height: 240, bgcolor: '#fff', p: 1 }}
                  />
                ) : null}
              </Stack>
            ) : null}
            {directQr ? (
              <Stack spacing={1}>
                <Alert tone="info">
                  {t('contracts.directPromptPayFor', {
                    name: directQr.displayName,
                    mobile: directQr.mobileMasked,
                  })}
                </Alert>
                {directQr.imageUrl ? (
                  <Box
                    component="img"
                    src={directQr.imageUrl}
                    alt="PromptPay QR"
                    sx={{ width: 240, height: 240, bgcolor: '#fff', p: 1 }}
                  />
                ) : null}
              </Stack>
            ) : null}
          </Stack>
          {collectItem ? (
            <CollectPaymentDialog
              title={t('contracts.collectTitle')}
              installmentLabel={t('contracts.collectInstallment', {
                seq: String(collectItem.seq),
                remaining: remainingDue(collectItem.totalDue, collectItem.amountPaid),
              })}
              amountLabel={t('contracts.amount')}
              amount={collectAmount}
              amountError={collectAmountError}
              cashLabel={t('contracts.methodCash')}
              transferLabel={t('contracts.methodTransfer')}
              method={collectMethod}
              confirmLabel={t('contracts.confirmCollection')}
              cancelLabel={t('contracts.cancel')}
              submitting={collecting}
              canConfirm={collectReady}
              error={collectError}
              onAmountChange={setCollectAmount}
              onMethodChange={setCollectMethod}
              onCancel={() => {
                if (!collecting) {
                  setCollectItem(null);
                }
              }}
              onConfirm={() => {
                if (!collectReady || !collectMethod || !selected) {
                  return;
                }
                const method = collectMethod;
                const contractId = selected.id;
                const scheduleItemId = collectItem.id;
                const amountToCollect = collectAmount.trim();
                void (async () => {
                  setCollecting(true);
                  setCollectError(null);
                  const idempotencyKey = collectionIdempotencyKey({
                    contractId,
                    scheduleItemId,
                    amount: amountToCollect,
                    method,
                  });
                  try {
                    await apiRequest(`/api/v1/contracts/${contractId}/collections`, {
                      method: 'POST',
                      headers: { 'Idempotency-Key': idempotencyKey },
                      body: JSON.stringify({ amount: amountToCollect, method }),
                      signal: AbortSignal.timeout(20000),
                    });
                    markCollectionSettled(idempotencyKey);
                    await reloadSelected(contractId);
                    setCollectItem(null);
                    setCollectNotice(t('contracts.collected'));
                    onError(null);
                  } catch (err) {
                    setCollectError(
                      paymentTransportMessage(err, t('contracts.timeout'), t('contracts.network')) ??
                        (err instanceof ApiError ? apiError(err.message) : t('common.actionFailed')),
                    );
                  } finally {
                    setCollecting(false);
                  }
                })();
              }}
            />
          ) : null}
          {selected.status === 'ACTIVE' ? (
            <ReturnToStockPanel
              contractId={selected.id}
              onDone={async () => {
                await reloadSelected(selected.id);
                await refresh();
              }}
            />
          ) : null}
        </Section>
      ) : null}
    </Page>
  );
}
