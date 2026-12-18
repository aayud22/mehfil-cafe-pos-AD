'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createOrderAction } from '@/app/actions/orders';
import {
  flushQueue,
  getQueuedOrders,
  QueuedOrder,
  QUEUE_EVENT,
  removeQueuedOrder,
} from '@/lib/offline-queue';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { CloudOff, RefreshCw, Trash2, Wifi } from 'lucide-react';

/**
 * Registers the service worker, shows an offline banner, and sends orders
 * that were saved while offline as soon as the connection is back.
 */
export function OfflineSync() {
  const router = useRouter();
  const [online, setOnline] = useState(true);
  const [queue, setQueue] = useState<QueuedOrder[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [open, setOpen] = useState(false);

  const refreshQueue = useCallback(() => setQueue(getQueuedOrders()), []);

  const sync = useCallback(async () => {
    if (!navigator.onLine || getQueuedOrders().filter((q) => !q.last_error).length === 0) return;
    setSyncing(true);
    const { sent, failed } = await flushQueue((p) => createOrderAction(p));
    setSyncing(false);
    refreshQueue();
    if (sent > 0) {
      toast.success(`${sent} offline order${sent > 1 ? 's' : ''} sent to the kitchen`);
      router.refresh();
    }
    if (failed > 0) {
      toast.error(`${failed} offline order${failed > 1 ? 's' : ''} could not be sent`, {
        description: 'Open the offline orders list to see why.',
      });
    }
  }, [refreshQueue, router]);

  useEffect(() => {
    setOnline(navigator.onLine);
    refreshQueue();

    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    const goOnline = () => {
      setOnline(true);
      sync();
    };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    window.addEventListener(QUEUE_EVENT, refreshQueue);
    window.addEventListener('storage', refreshQueue);

    sync();
    const timer = setInterval(sync, 30000);

    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener(QUEUE_EVENT, refreshQueue);
      window.removeEventListener('storage', refreshQueue);
      clearInterval(timer);
    };
  }, [refreshQueue, sync]);

  if (online && queue.length === 0) return null;

  const savedAt = (iso: string) =>
    new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="fixed inset-x-0 bottom-16 z-50 mx-auto w-full max-w-md px-3 md:bottom-4 print:hidden">
      <div
        className={`rounded-xl border p-3 shadow-lg backdrop-blur ${
          online ? 'border-amber-500/50 bg-amber-500/15' : 'border-destructive/50 bg-destructive/15'
        }`}
      >
        <div className="flex items-center gap-2 text-xs">
          {online ? <Wifi className="h-4 w-4 text-amber-500" /> : <CloudOff className="h-4 w-4 text-destructive" />}
          <p className="flex-1 font-semibold">
            {online
              ? `${queue.length} offline order${queue.length > 1 ? 's' : ''} waiting`
              : queue.length > 0
                ? `Offline · ${queue.length} order${queue.length > 1 ? 's' : ''} saved on this device`
                : 'You are offline. New orders will be saved and sent automatically.'}
          </p>
          {queue.length > 0 && (
            <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => setOpen((o) => !o)}>
              {open ? 'Hide' : 'View'}
            </Button>
          )}
          {online && queue.some((q) => !q.last_error) && (
            <Button size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={sync} disabled={syncing}>
              <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} /> Send now
            </Button>
          )}
        </div>

        {open && queue.length > 0 && (
          <ul className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
            {queue.map((q) => (
              <li key={q.client_ref} className="flex items-center gap-2 rounded-lg bg-background/70 px-2 py-1.5 text-[11px]">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {q.label} · {q.payload.items.reduce((s, i) => s + i.quantity, 0)} items
                  </p>
                  <p className={`truncate ${q.last_error ? 'text-destructive' : 'text-muted-foreground'}`}>
                    {q.last_error ? `Not sent: ${q.last_error}` : `Saved ${savedAt(q.queued_at)}`}
                  </p>
                </div>
                {q.last_error && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    title="Remove this order"
                    onClick={() => removeQueuedOrder(q.client_ref)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
