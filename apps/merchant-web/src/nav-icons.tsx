import type { ReactElement } from 'react';
import type { NavGroupId } from './nav-groups';

const svgProps = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
};

function CatalogIcon() {
  return (
    <svg {...svgProps}>
      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
      <path d="M3.3 7 12 12l8.7-5" />
      <path d="M12 22V12" />
    </svg>
  );
}

function ContractsIcon() {
  return (
    <svg {...svgProps}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M8 13h8" />
      <path d="M8 17h5" />
    </svg>
  );
}

function DevicesIcon() {
  return (
    <svg {...svgProps}>
      <rect x="7" y="2" width="10" height="20" rx="2" />
      <path d="M11 18h2" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg {...svgProps}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
    </svg>
  );
}

function HomeIcon() {
  return (
    <svg {...svgProps}>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V20h14V9.5" />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg {...svgProps}>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </svg>
  );
}

function SupportIcon() {
  return (
    <svg {...svgProps}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 3.5" />
      <path d="M12 17h.01" />
    </svg>
  );
}

function SalesIcon() {
  return (
    <svg {...svgProps}>
      <path d="M12 3v18" />
      <path d="M17 8c0-2-2-3.5-5-3.5S7 6 7 8s2 3 5 3.5 5 1.5 5 3.5-2 3.5-5 3.5-5-1.5-5-3.5" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg {...svgProps}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  );
}

const GROUP_ICONS: Record<NavGroupId, () => ReactElement> = {
  catalog: CatalogIcon,
  contracts: ContractsIcon,
  devices: DevicesIcon,
  settings: SettingsIcon,
};

const PAGE_ICONS: Record<string, () => ReactElement> = {
  products: CatalogIcon,
  inventory: GridIcon,
  customers: ContractsIcon,
  applications: ContractsIcon,
  contracts: ContractsIcon,
  devices: DevicesIcon,
  enroll: DevicesIcon,
  credits: SalesIcon,
  policy: SettingsIcon,
  shopSetup: SettingsIcon,
  paymentAccount: SalesIcon,
  plans: ContractsIcon,
  staff: HomeIcon,
  branches: HomeIcon,
  line: SupportIcon,
  platformCredits: SalesIcon,
  support: SupportIcon,
  salesPortal: SalesIcon,
  salesAdmin: SalesIcon,
};

export function NavGroupIcon({ id }: { id: NavGroupId }) {
  const Icon = GROUP_ICONS[id] ?? SettingsIcon;
  return <Icon />;
}

export function NavPageIcon({ page }: { page: string }) {
  const Icon = PAGE_ICONS[page] ?? HomeIcon;
  return <Icon />;
}

export function NavLogoutIcon() {
  return <LogoutIcon />;
}

export function NavChevron({ open }: { open: boolean }) {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{
        transform: open ? 'rotate(0deg)' : 'rotate(-90deg)',
        transition: 'transform 120ms ease',
      }}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}
