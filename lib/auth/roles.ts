export type Role = 'owner' | 'manager' | 'cashier' | 'kitchen' | 'waiter';

export type UserRole = Role; // Alias for backward compatibility

export interface NavItem {
  href: string;
  label: string;
  iconName: 'dashboard' | 'reports' | 'settings' | 'menu' | 'modifiers' | 'tables' | 'expenses' | 'stock' | 'vendors' | 'staff' | 'waiter' | 'kitchen' | 'cashier' | 'history' | 'reservations' | 'customers' | 'bestsellers' | 'timemenu' | 'coupons' | 'gst' | 'rewards' | 'feedback' | 'drawer' | 'slowmoving' | 'peakhours';
  roles: Role[];
}

export const HOME_BY_ROLE: Record<Role, string> = {
  owner: '/owner',
  manager: '/owner',
  cashier: '/cashier',
  kitchen: '/kitchen',
  waiter: '/waiter',
};

export const ROLE_HOMES = HOME_BY_ROLE;

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Cafe Owner',
  manager: 'Branch Manager',
  cashier: 'Cashier / POS',
  kitchen: 'Kitchen Display (KDS)',
  waiter: 'Floor Waiter',
};

export const NAV_ITEMS: NavItem[] = [
  {
    href: '/owner',
    label: 'Owner Dashboard',
    iconName: 'dashboard',
    roles: ['owner', 'manager'],
  },
  {
    href: '/owner/reports',
    label: 'Monthly Report',
    iconName: 'reports',
    roles: ['owner', 'manager'],
  },
  {
    href: '/owner/best-sellers',
    label: 'Best Sellers',
    iconName: 'bestsellers',
    roles: ['owner', 'manager'],
  },
  {
    href: '/owner/gst-report',
    label: 'GST Report',
    iconName: 'gst',
    roles: ['owner', 'manager'],
  },
  {
    href: '/owner/peak-hours',
    label: 'Peak Hours',
    iconName: 'peakhours',
    roles: ['owner', 'manager'],
  },
  {
    href: '/owner/slow-moving',
    label: 'Slow-moving Items',
    iconName: 'slowmoving',
    roles: ['owner', 'manager'],
  },
  {
    href: '/owner/feedback',
    label: 'Feedback',
    iconName: 'feedback',
    roles: ['owner', 'manager'],
  },
  {
    href: '/owner/settings',
    label: 'Settings',
    iconName: 'settings',
    roles: ['owner'],
  },
  {
    href: '/manager/menu',
    label: 'Menu Catalog',
    iconName: 'menu',
    roles: ['owner', 'manager'],
  },
  {
    href: '/manager/menu-timings',
    label: 'Menu Timings',
    iconName: 'timemenu',
    roles: ['owner', 'manager'],
  },
  {
    href: '/manager/modifiers',
    label: 'Modifiers',
    iconName: 'modifiers',
    roles: ['owner', 'manager'],
  },
  {
    href: '/manager/tables',
    label: 'Tables Layout',
    iconName: 'tables',
    roles: ['owner', 'manager'],
  },
  {
    href: '/manager/expenses',
    label: 'Daily Expenses',
    iconName: 'expenses',
    roles: ['owner', 'manager'],
  },
  {
    href: '/manager/stock',
    label: 'Stock & Inventory',
    iconName: 'stock',
    roles: ['owner', 'manager'],
  },
  {
    href: '/manager/vendors',
    label: 'Vendor Dues',
    iconName: 'vendors',
    roles: ['owner', 'manager'],
  },
  {
    href: '/manager/customers',
    label: 'Customers',
    iconName: 'customers',
    roles: ['owner', 'manager'],
  },
  {
    href: '/manager/coupons',
    label: 'Coupons',
    iconName: 'coupons',
    roles: ['owner', 'manager'],
  },
  {
    href: '/manager/rewards',
    label: 'Rewards',
    iconName: 'rewards',
    roles: ['owner', 'manager'],
  },
  {
    href: '/manager/staff',
    label: 'Staff & Payroll',
    iconName: 'staff',
    roles: ['owner', 'manager'],
  },
  {
    href: '/waiter',
    label: 'Floor POS',
    iconName: 'waiter',
    roles: ['waiter', 'owner', 'manager'],
  },
  {
    href: '/kitchen',
    label: 'Kitchen Display (KDS)',
    iconName: 'kitchen',
    roles: ['kitchen', 'owner', 'manager'],
  },
  {
    href: '/cashier',
    label: 'Cashier Billing',
    iconName: 'cashier',
    roles: ['cashier', 'owner', 'manager'],
  },
  {
    href: '/drawer',
    label: 'Cash Drawer',
    iconName: 'drawer',
    roles: ['cashier', 'owner', 'manager'],
  },
  {
    href: '/reservations',
    label: 'Reservations',
    iconName: 'reservations',
    roles: ['waiter', 'cashier', 'owner', 'manager'],
  },
  {
    href: '/history',
    label: 'Bill History',
    iconName: 'history',
    roles: ['owner', 'manager', 'cashier'],
  },
];

export function navForRole(role: Role): NavItem[] {
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}

export function canAccessRoute(role: Role, pathname: string): boolean {
  if (role === 'owner' || role === 'manager') return true;

  if (pathname.startsWith('/owner')) {
    return false;
  }

  if (pathname.startsWith('/manager')) {
    return false;
  }

  if (pathname.startsWith('/kitchen')) {
    return role === 'kitchen';
  }

  if (pathname.startsWith('/cashier')) {
    return role === 'cashier';
  }

  if (pathname.startsWith('/drawer')) {
    return role === 'cashier';
  }

  if (pathname.startsWith('/history')) {
    return role === 'cashier';
  }

  if (pathname.startsWith('/waiter')) {
    return role === 'waiter';
  }

  return true;
}
