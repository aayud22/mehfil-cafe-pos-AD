'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { CafeTable, Order } from '@/types/database';
import { formatMoney, formatTime } from '@/lib/format';
import { getTableState, TABLE_STATE_META } from '@/lib/table-state';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { getOrderDisplayLabel } from '@/lib/order-label';
import { QrOrderRequests } from '@/components/qr/QrOrderRequests';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Receipt, CheckCircle, Clock, ArrowRight, ChefHat, Layers, ShoppingBag, Truck, Search, X } from 'lucide-react';

type QuickFilter = 'all' | 'bill_requested' | 'ready' | 'dine_in' | 'takeaway' | 'delivery';

const FILTERS: { key: QuickFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'bill_requested', label: 'Bill asked' },
  { key: 'ready', label: 'Ready to bill' },
  { key: 'dine_in', label: 'Dine-in' },
  { key: 'takeaway', label: 'Takeaway' },
  { key: 'delivery', label: 'Delivery' },
];

const norm = (v: unknown) => String(v ?? '').toLowerCase();

// Text a cashier might type to find this order: token, customer, note, items
function orderSearchText(o: Order): string {
  const items = (o.order_items || [])
    .filter((i) => !i.voided_at)
    .map((i) => i.menu_item?.name || '')
    .join(' ');
  return norm([getOrderDisplayLabel(o), o.token_number, o.customer_name, o.note, items].join(' '));
}

interface TableBillingData {
  table: CafeTable;
  orders: Order[];
  grandTotal: number;
  hasActiveKitchenOrders: boolean; // new, preparing, or ready
}

export default function CashierPage() {
  const [tableData, setTableData] = useState<TableBillingData[]>([]);
  const [offPremiseOrders, setOffPremiseOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const supabase = useMemo(() => createClient(), []);
  const { t } = useLanguage();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<QuickFilter>('all');
  const searchRef = useRef<HTMLInputElement>(null);

  // Press "/" anywhere on the page to jump to the search box
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (e.key === '/' && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    async function loadOccupiedTables() {
      setLoading(true);

      // Fetch all tables with unbilled orders
      const { data: orders, error } = await supabase
        .from('orders')
        .select(`
          *,
          table:cafe_tables(*),
          order_items(*, menu_item:menu_items(*))
        `)
        .in('status', ['new', 'preparing', 'ready', 'served'])
        .order('created_at', { ascending: true });

      if (!error && orders) {
        // Group dine-in orders by table_id, keep takeaway/delivery separate
        const groups: Record<string, { table: CafeTable; orders: Order[] }> = {};
        const offPremise: Order[] = [];

        orders.forEach((o) => {
          if (o.order_type === 'takeaway' || o.order_type === 'delivery') {
            offPremise.push(o as Order);
            return;
          }
          if (!o.table || !o.table_id) return;
          if (!groups[o.table_id]) {
            groups[o.table_id] = { table: o.table as CafeTable, orders: [] };
          }
          groups[o.table_id].orders.push(o as Order);
        });
        setOffPremiseOrders(offPremise);

        const billingList: TableBillingData[] = Object.values(groups).map((group) => {
          const subtotal = group.orders.reduce((sum, order) => {
            const orderSum = (order.order_items || [])
              .filter((item) => !item.voided_at)
              .reduce(
                (s, item) => s + Number(item.unit_price) * item.quantity,
                0
              );
            return sum + orderSum;
          }, 0);

          const cgst = Math.round(subtotal * 0.025);
          const sgst = Math.round(subtotal * 0.025);
          const grandTotal = subtotal + cgst + sgst;

          const hasActiveKitchenOrders = group.orders.some(
            (o) => o.status === 'new' || o.status === 'preparing' || o.status === 'ready'
          );

          return {
            table: group.table,
            orders: group.orders,
            grandTotal,
            hasActiveKitchenOrders,
          };
        });

        // Sort: bill_requested first, then by table label
        billingList.sort((a, b) => {
          const aReq = a.table.bill_requested_at ? 1 : 0;
          const bReq = b.table.bill_requested_at ? 1 : 0;
          if (aReq !== bReq) return bReq - aReq;
          return a.table.label.localeCompare(b.table.label);
        });
        setTableData(billingList);
      }

      setLoading(false);
    }

    loadOccupiedTables();

    // Subscribe to realtime changes on orders, order_items, tables & payments
    const channel = supabase
      .channel('cashier-tables-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        loadOccupiedTables();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, () => {
        loadOccupiedTables();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cafe_tables' }, () => {
        loadOccupiedTables();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => {
        loadOccupiedTables();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase]);

  const q = norm(query).trim();
  const terms = q.split(/\s+/).filter(Boolean);
  const matches = (text: string) => terms.every((term) => text.includes(term));

  const visibleTables = tableData.filter(({ table, orders, hasActiveKitchenOrders }) => {
    if (filter === 'takeaway' || filter === 'delivery') return false;
    if (filter === 'bill_requested' && !table.bill_requested_at) return false;
    if (filter === 'ready' && hasActiveKitchenOrders) return false;
    if (!terms.length) return true;
    const text = norm(`table ${table.label} t${table.label}`) + ' ' + orders.map(orderSearchText).join(' ');
    return matches(text);
  });

  const visibleOffPremise = offPremiseOrders.filter((o) => {
    if (filter === 'dine_in' || filter === 'bill_requested') return false;
    if (filter === 'takeaway' && o.order_type !== 'takeaway') return false;
    if (filter === 'delivery' && o.order_type !== 'delivery') return false;
    if (filter === 'ready' && o.status !== 'served') return false;
    if (!terms.length) return true;
    return matches(norm(o.order_type) + ' ' + orderSearchText(o));
  });

  const isFiltering = terms.length > 0 || filter !== 'all';
  const totalVisible = visibleTables.length + visibleOffPremise.length;

  // Enter opens the first match
  const openFirstMatch = () => {
    if (visibleTables[0]) router.push(`/cashier/table/${visibleTables[0].table.id}`);
    else if (visibleOffPremise[0]) router.push(`/cashier/order/${visibleOffPremise[0].id}`);
  };

  const countFor = (key: QuickFilter) => {
    switch (key) {
      case 'all':
        return tableData.length + offPremiseOrders.length;
      case 'bill_requested':
        return tableData.filter((d) => d.table.bill_requested_at).length;
      case 'ready':
        return (
          tableData.filter((d) => !d.hasActiveKitchenOrders).length +
          offPremiseOrders.filter((o) => o.status === 'served').length
        );
      case 'dine_in':
        return tableData.length;
      case 'takeaway':
        return offPremiseOrders.filter((o) => o.order_type === 'takeaway').length;
      case 'delivery':
        return offPremiseOrders.filter((o) => o.order_type === 'delivery').length;
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-4">
        <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-foreground">
          {t('cashier_title')}
        </h1>
        <p className="text-xs md:text-sm text-muted-foreground">
          {t('cashier_subtitle')}
        </p>
      </div>

      {!loading && (tableData.length > 0 || offPremiseOrders.length > 0) && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') openFirstMatch();
                if (e.key === 'Escape') setQuery('');
              }}
              placeholder="Search table, token, customer or item…  (press / to search, Enter to open)"
              className="h-11 pl-9 pr-9 text-base"
              aria-label="Quick search"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  searchRef.current?.focus();
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <Button
                key={f.key}
                type="button"
                size="sm"
                variant={filter === f.key ? 'default' : 'outline'}
                onClick={() => setFilter(f.key)}
                className="h-8 rounded-full"
              >
                {f.label}
                <span className="ml-1.5 text-xs opacity-70">{countFor(f.key)}</span>
              </Button>
            ))}
          </div>
        </div>
      )}
      <QrOrderRequests />

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading occupied dining tables...</p>
      ) : tableData.length === 0 && offPremiseOrders.length === 0 ? (
        <Card className="flex flex-col items-center justify-center border-dashed py-16 text-center">
          <CheckCircle className="h-12 w-12 text-emerald-500" />
          <h3 className="mt-4 text-base font-semibold text-foreground">
            {t('cashier_settled_title')}
          </h3>
          <p className="mt-1 text-xs md:text-sm text-muted-foreground">
            {t('cashier_settled_desc')}
          </p>
        </Card>
      ) : isFiltering && totalVisible === 0 ? (
        <Card className="flex flex-col items-center justify-center border-dashed py-12 text-center">
          <Search className="h-10 w-10 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">Nothing matches your search.</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => {
              setQuery('');
              setFilter('all');
            }}
          >
            Clear search
          </Button>
        </Card>
      ) : (
        <div className="space-y-8">
          {visibleTables.length > 0 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleTables.map(({ table, orders, grandTotal, hasActiveKitchenOrders }) => {
            const tableState = getTableState(table, orders);
            const stateMeta = TABLE_STATE_META[tableState];

            return (
            <Card
              key={table.id}
              className={`flex flex-col justify-between p-5 shadow-lg transition hover:border-primary/60 ${
                tableState === 'bill_requested'
                  ? 'border-rose-500/60 bg-rose-500/5 ring-1 ring-rose-500/30'
                  : hasActiveKitchenOrders
                  ? 'bg-card'
                  : 'border-primary/40 bg-primary/5'
              }`}
            >
              <div>
                <div className="flex items-center justify-between border-b border-border pb-3 gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xl md:text-2xl font-black text-primary">
                      Table {table.label}
                    </span>
                    <Badge variant="secondary" className="text-xs font-bold gap-1">
                      <Layers className="h-3 w-3" />
                      <span>{orders.length} {orders.length === 1 ? 'Round' : 'Rounds'}</span>
                    </Badge>
                  </div>

                  <div className="flex flex-col items-end gap-0.5">
                    <Badge variant="outline" className={`text-[11px] font-bold ${stateMeta.badgeClass}`}>
                      {stateMeta.label}
                    </Badge>
                    {table.bill_requested_at && (
                      <span className="text-[10px] text-rose-400 font-mono">
                        {formatTime(table.bill_requested_at)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Summary of rounds */}
                <div className="mt-3 space-y-2 text-xs">
                  {orders.map((ord, idx) => {
                    const activeItems = (ord.order_items || []).filter((i) => !i.voided_at);
                    const roundSum = activeItems.reduce(
                      (s, i) => s + Number(i.unit_price) * i.quantity,
                      0
                    );
                    return (
                      <div
                        key={ord.id}
                        className="flex items-center justify-between py-1 border-b border-border/40 last:border-none text-muted-foreground"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-foreground">
                            Round {idx + 1}:
                          </span>
                          <span>
                            {activeItems.length} items
                          </span>
                          <span className={`capitalize ${ord.held_at ? 'text-orange-400 font-semibold' : ''}`}>({ord.held_at ? 'on hold' : ord.status})</span>
                        </div>
                        <span className="font-semibold text-foreground">
                          {formatMoney(roundSum)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-6 border-t border-border pt-4">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                      Total Payable:
                    </span>
                    <span className="text-[10px] text-muted-foreground/80">
                      Incl. 5% GST (CGST + SGST)
                    </span>
                  </div>
                  <span className="text-2xl md:text-3xl font-black text-emerald-500">
                    {formatMoney(grandTotal)}
                  </span>
                </div>

                <Link href={`/cashier/table/${table.id}`} className="block">
                  <Button className="w-full h-11 text-base font-semibold justify-between shadow-lg">
                    <span className="flex items-center gap-2">
                      <Receipt className="h-4 w-4" />
                      <span>Open Table Bill</span>
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              </div>
            </Card>
            );
          })}
            </div>
          )}

          {/* Takeaway & Delivery Orders Section */}
          {visibleOffPremise.length > 0 && (
            <div className="space-y-4">
              <h2 className="text-lg font-extrabold text-foreground flex items-center gap-2">
                <ShoppingBag className="h-5 w-5 text-primary" />
                <span>Takeaway &amp; Delivery ({visibleOffPremise.length})</span>
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {visibleOffPremise.map((ord) => {
                  const activeItems = (ord.order_items || []).filter((i) => !i.voided_at);
                  const sub = activeItems.reduce((s, i) => s + Number(i.unit_price) * i.quantity, 0);
                  const total = sub + Math.round(sub * 0.025) * 2;
                  const isCooking = ord.status !== 'served';

                  return (
                    <Card key={ord.id} className="flex flex-col justify-between p-5 shadow-lg border-border">
                      <div>
                        <div className="flex items-center justify-between border-b border-border pb-3">
                          <div className="flex items-center gap-2">
                            {ord.order_type === 'delivery' ? (
                              <Truck className="h-4 w-4 text-sky-400" />
                            ) : (
                              <ShoppingBag className="h-4 w-4 text-purple-400" />
                            )}
                            <span className="text-lg font-black text-primary">
                              {getOrderDisplayLabel(ord)}
                            </span>
                          </div>
                          <Badge variant={isCooking ? 'warning' : 'success'} className="text-[11px] font-semibold">
                            {isCooking ? ord.status : 'Ready to Bill'}
                          </Badge>
                        </div>
                        {ord.customer_name && (
                          <p className="text-xs text-muted-foreground mt-2">
                            Customer: <strong className="text-foreground">{ord.customer_name}</strong>
                          </p>
                        )}
                        <p className="text-xs text-muted-foreground mt-1">
                          {activeItems.length} items
                        </p>
                      </div>

                      <div className="mt-5 border-t border-border pt-4">
                        <div className="mb-3 flex items-center justify-between">
                          <span className="text-xs font-semibold text-muted-foreground uppercase">Est. Total:</span>
                          <span className="text-xl font-black text-emerald-500">{formatMoney(total)}</span>
                        </div>
                        <Link href={`/cashier/order/${ord.id}`} className="block">
                          <Button className="w-full h-11 text-sm font-semibold justify-between">
                            <span className="flex items-center gap-2">
                              <Receipt className="h-4 w-4" />
                              Proceed to Bill
                            </span>
                            <ArrowRight className="h-4 w-4" />
                          </Button>
                        </Link>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
