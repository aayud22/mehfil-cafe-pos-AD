'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRealtimeOrders } from '@/hooks/useRealtimeOrders';
import { useComboContents } from '@/hooks/useComboContents';
import { updateOrderStatusAction, markStationReadyAction } from '@/app/actions/orders';
import { formatTime } from '@/lib/format';
import { playNewTicketBeep } from '@/lib/audio';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ChefHat, Clock, CheckCircle2, Flame, Utensils, Loader2, Volume2, VolumeX, Printer, Coffee, LayoutGrid } from 'lucide-react';
import { KitchenStation, Order, OrderItem, OrderStatus } from '@/types/database';
import { getOrderDisplayLabel } from '@/lib/order-label';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { toast } from 'sonner';

const KDS_SOUND_STORAGE_KEY = 'mehfil_kds_sound_enabled';
const KDS_STATION_STORAGE_KEY = 'mehfil_kds_station';

type StationView = 'all' | KitchenStation;

const STATION_LABEL: Record<KitchenStation, string> = { kitchen: 'Kitchen', barista: 'Barista' };

export default function KitchenPage() {
  const { orders, subscriptionStatus } = useRealtimeOrders();
  const combos = useComboContents();
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [stationView, setStationView] = useState<StationView>('all');
  const seenOrderIdsRef = useRef<Set<string> | null>(null);
  const { t } = useLanguage();

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(KDS_SOUND_STORAGE_KEY);
      if (saved === 'false') {
        setSoundEnabled(false);
      }
      const savedStation = window.localStorage.getItem(KDS_STATION_STORAGE_KEY);
      if (savedStation === 'kitchen' || savedStation === 'barista') {
        setStationView(savedStation);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(KDS_SOUND_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage access errors
      }
      if (next) {
        playNewTicketBeep();
      }
      return next;
    });
  };

  // Group all table orders by created_at ascending to calculate Round N
  const tableOrderPositions = useMemo(() => {
    const map: Record<string, { round: number; totalRounds: number }> = {};
    const ordersByTable: Record<string, typeof orders> = {};

    orders.forEach((o) => {
      if (!o.table_id) return;
      if (!ordersByTable[o.table_id]) {
        ordersByTable[o.table_id] = [];
      }
      ordersByTable[o.table_id].push(o);
    });

    Object.values(ordersByTable).forEach((tableOrders) => {
      // Sort table orders chronologically ascending
      tableOrders.sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );
      const totalRounds = tableOrders.length;
      tableOrders.forEach((o, index) => {
        map[o.id] = { round: index + 1, totalRounds };
      });
    });

    return map;
  }, [orders]);

  const changeStationView = (next: StationView) => {
    setStationView(next);
    try {
      window.localStorage.setItem(KDS_STATION_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  };

  // Items this screen should show for an order
  const visibleItems = (order: Order): OrderItem[] =>
    (order.order_items || []).filter(
      (item) => !item.voided_at && (stationView === 'all' || (item.station || 'kitchen') === stationView)
    );

  // Hide tickets with status 'served'. On a station screen, show only orders that
  // still have that station's items to make. Sort by created_at ascending.
  const openKitchenOrders = useMemo(() => {
    return orders
      .filter((o) => !o.held_at && (o.status === 'new' || o.status === 'preparing' || o.status === 'ready'))
      .filter(
        (o) =>
          stationView === 'all' ||
          (o.order_items || []).some(
            (i) => !i.voided_at && (i.station || 'kitchen') === stationView && !i.ready_at
          )
      )
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }, [orders, stationView]);

  const handleStationReady = async (orderId: string, station: KitchenStation) => {
    setUpdatingId(orderId);
    try {
      const res = await markStationReadyAction(orderId, station);
      if (res?.error) {
        toast.error('Could not mark items ready', { description: res.error });
      }
    } catch {
      toast.error('Error marking items ready.');
    } finally {
      setUpdatingId(null);
    }
  };

  // Update browser tab title with open ticket count
  useEffect(() => {
    const count = openKitchenOrders.length;
    document.title = count > 0 ? `(${count}) Kitchen | Mehfil Cafe` : 'Kitchen | Mehfil Cafe';
  }, [openKitchenOrders.length]);

  // Play a beep when a brand-new ticket arrives after initial load
  useEffect(() => {
    const currentIds = new Set(openKitchenOrders.map((o) => o.id));
    if (seenOrderIdsRef.current === null) {
      seenOrderIdsRef.current = currentIds;
      return;
    }

    const hasBrandNewTicket = openKitchenOrders.some(
      (o) => o.status === 'new' && !seenOrderIdsRef.current?.has(o.id)
    );
    seenOrderIdsRef.current = currentIds;

    if (hasBrandNewTicket && soundEnabled) {
      playNewTicketBeep();
    }
  }, [openKitchenOrders, soundEnabled]);

  const handleUpdateStatus = async (orderId: string, nextStatus: OrderStatus) => {
    setUpdatingId(orderId);
    try {
      const res = await updateOrderStatusAction(orderId, nextStatus);
      if (res?.error) {
        toast.error('Failed to advance order status', { description: res.error });
      }
      // Success toast removed as instructed
    } catch {
      toast.error('Error advancing status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const getStatusBadge = (status: OrderStatus) => {
    switch (status) {
      case 'new':
        return (
          <Badge variant="warning" className="animate-pulse text-xs font-bold">
            {t('kds_status_new')}
          </Badge>
        );
      case 'preparing':
        return (
          <Badge variant="info" className="text-xs font-bold">
            {t('kds_status_preparing')}
          </Badge>
        );
      case 'ready':
        return (
          <Badge variant="success" className="text-xs font-bold">
            {t('kds_status_ready')}
          </Badge>
        );
      default:
        return null;
    }
  };

  const isSubscribed = subscriptionStatus === 'SUBSCRIBED';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 border-b border-border pb-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/20 text-primary">
            <ChefHat className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-foreground">
              {t('kds_title')}
            </h1>
            <p className="text-xs md:text-sm text-muted-foreground">
              {t('kds_subtitle')}
            </p>
          </div>
        </div>

        {/* Station, Sound Toggle & Realtime Subscription Status Indicator */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg border border-border p-0.5" role="group" aria-label="Station">
            {(['all', 'kitchen', 'barista'] as StationView[]).map((s) => (
              <Button
                key={s}
                type="button"
                size="sm"
                variant={stationView === s ? 'default' : 'ghost'}
                onClick={() => changeStationView(s)}
                className="h-10 gap-1.5 px-3 text-xs font-bold"
              >
                {s === 'all' ? (
                  <LayoutGrid className="h-3.5 w-3.5" />
                ) : s === 'barista' ? (
                  <Coffee className="h-3.5 w-3.5" />
                ) : (
                  <ChefHat className="h-3.5 w-3.5" />
                )}
                <span>{s === 'all' ? 'All' : STATION_LABEL[s]}</span>
              </Button>
            ))}
          </div>
          <Button
            type="button"
            variant={soundEnabled ? 'secondary' : 'outline'}
            onClick={toggleSound}
            className="h-11 gap-2 px-3 text-xs font-bold"
            aria-label={soundEnabled ? 'Mute new ticket sound' : 'Enable new ticket sound'}
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4 text-emerald-400" />
            ) : (
              <VolumeX className="h-4 w-4 text-muted-foreground" />
            )}
            <span>{soundEnabled ? 'Sound On' : 'Sound Off'}</span>
          </Button>

          <div className="flex items-center gap-2">
            <span className="flex h-3 w-3 relative">
              {isSubscribed && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              )}
              <span
                className={`relative inline-flex rounded-full h-3 w-3 ${
                  isSubscribed ? 'bg-emerald-500' : 'bg-red-500'
                }`}
              ></span>
            </span>
            <span
              className={`text-xs font-bold uppercase tracking-wider ${
                isSubscribed ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {isSubscribed ? t('kds_live') : t('kds_connecting')}
            </span>
          </div>
        </div>
      </div>

      {/* Orders Grid */}
      {openKitchenOrders.length === 0 ? (
        <Card className="flex flex-col items-center justify-center border-dashed py-16 text-center">
          <Utensils className="h-12 w-12 text-muted-foreground/60" />
          <h3 className="mt-4 text-base font-semibold text-foreground">
            {t('kds_all_caught_up')}
          </h3>
          <p className="mt-1 text-xs md:text-sm text-muted-foreground">
            {t('kds_no_pending')}
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {openKitchenOrders.map((order) => {
            const isProcessing = updatingId === order.id;
            const pos = tableOrderPositions[order.id];

            return (
              <Card
                key={order.id}
                className={`flex flex-col justify-between p-5 shadow-lg transition ${
                  order.status === 'new'
                    ? 'border-primary/80 bg-primary/10'
                    : order.status === 'preparing'
                    ? 'border-blue-500/50 bg-card'
                    : 'bg-card'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between border-b border-border pb-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xl font-black text-primary">
                        {getOrderDisplayLabel(order)}
                      </span>
                      {order.order_type === 'takeaway' && (
                        <Badge className="bg-purple-500/20 text-purple-300 border border-purple-500/40 text-[10px] uppercase font-bold">
                          Takeaway
                        </Badge>
                      )}
                      {order.order_type === 'delivery' && (
                        <Badge className="bg-sky-500/20 text-sky-300 border border-sky-500/40 text-[10px] uppercase font-bold">
                          Delivery
                        </Badge>
                      )}
                      {pos && pos.totalRounds > 1 && (
                        <Badge
                          variant="secondary"
                          className="text-[11px] font-bold border border-primary/30 text-primary"
                        >
                          Round {pos.round}
                        </Badge>
                      )}
                    </div>
                    {getStatusBadge(order.status)}
                  </div>

                  {order.customer_name && (
                    <p className="mt-2 text-xs font-semibold text-foreground">
                      Customer: {order.customer_name}
                    </p>
                  )}

                  <div className="mt-2.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" />
                    <span>{formatTime(order.created_at)}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="ml-auto h-7 gap-1 px-2 text-[11px]"
                      onClick={() =>
                        window.open(
                          `/kot/${order.id}?auto=1${stationView === 'all' ? '' : `&station=${stationView}`}`,
                          '_blank'
                        )
                      }
                      title="Print Kitchen Order Ticket"
                    >
                      <Printer className="h-3.5 w-3.5" /> KOT
                    </Button>
                  </div>

                  {order.note && (
                    <div className="mt-2.5 rounded-lg border border-amber-500/60 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-200 whitespace-normal break-words">
                      <span className="uppercase tracking-wide text-amber-400">Order Note:</span>{' '}
                      {order.note}
                    </div>
                  )}

                  {/* Items list (excluding voided items) */}
                  <div className="mt-4 space-y-2.5">
                    {visibleItems(order).map((item) => (
                        <div
                          key={item.id}
                          className="text-sm py-1.5 border-b border-border/40 last:border-none"
                        >
                          <div className="flex items-start gap-2">
                            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-muted text-xs font-bold text-primary shrink-0">
                              {item.quantity}x
                            </span>
                            <div className="min-w-0 flex-1">
                              <span className="font-semibold text-foreground flex items-center gap-1.5 flex-wrap">
                                <span className={item.ready_at ? 'line-through opacity-60' : ''}>
                                  {item.menu_item?.name || 'Item'}
                                </span>
                                {stationView === 'all' && (
                                  <Badge
                                    variant="outline"
                                    className={`text-[9px] px-1.5 py-0 ${
                                      item.station === 'barista'
                                        ? 'border-amber-600/50 text-amber-400'
                                        : 'border-border text-muted-foreground'
                                    }`}
                                  >
                                    {STATION_LABEL[item.station || 'kitchen']}
                                  </Badge>
                                )}
                                {item.ready_at && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                              </span>
                              {combos[item.menu_item_id] && (
                                <p className="text-xs font-semibold text-fuchsia-300 mt-0.5 whitespace-normal break-words">
                                  Combo: {combos[item.menu_item_id]}
                                </p>
                              )}
                              {Array.isArray(item.modifiers) && item.modifiers.length > 0 && (
                                <p className="text-xs font-bold text-primary/90 mt-0.5 whitespace-normal break-words">
                                  {item.modifiers.map((m) => m.option).join(' · ')}
                                </p>
                              )}
                              {item.note && (
                                <div className="mt-1.5 rounded-md border border-amber-500/60 bg-amber-500/15 px-2.5 py-1.5 text-xs font-bold text-amber-300 whitespace-normal break-words">
                                  Note: {item.note}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Status Advancement Buttons */}
                <div className="mt-6 border-t border-border pt-4">
                  {order.status === 'new' && (
                    <Button
                      onClick={() => handleUpdateStatus(order.id, 'preparing')}
                      disabled={isProcessing}
                      className="w-full h-11 bg-blue-600 hover:bg-blue-500 text-white font-semibold gap-2 shadow"
                    >
                      {isProcessing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Flame className="h-4 w-4" />
                      )}
                      <span>{t('kds_start_preparing')}</span>
                    </Button>
                  )}

                  {order.status === 'preparing' && stationView !== 'all' && (
                    <Button
                      onClick={() => handleStationReady(order.id, stationView)}
                      disabled={isProcessing}
                      className="w-full h-11 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold gap-2 shadow"
                    >
                      {isProcessing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      <span>{STATION_LABEL[stationView]} items ready</span>
                    </Button>
                  )}

                  {order.status === 'preparing' && stationView === 'all' && (
                    <Button
                      onClick={() => handleUpdateStatus(order.id, 'ready')}
                      disabled={isProcessing}
                      className="w-full h-11 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold gap-2 shadow"
                    >
                      {isProcessing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      <span>{t('kds_mark_ready')}</span>
                    </Button>
                  )}

                  {order.status === 'ready' && (
                    <Button
                      onClick={() => handleUpdateStatus(order.id, 'served')}
                      disabled={isProcessing}
                      variant="secondary"
                      className="w-full h-11 font-semibold"
                    >
                      <span>Hand Over to Waiter</span>
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
