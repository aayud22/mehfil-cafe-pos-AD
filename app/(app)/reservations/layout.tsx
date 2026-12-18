import { requireRole } from '@/lib/auth/require-role';

export default async function ReservationsLayout({ children }: { children: React.ReactNode }) {
  await requireRole(['waiter', 'cashier', 'owner', 'manager']);
  return <>{children}</>;
}
