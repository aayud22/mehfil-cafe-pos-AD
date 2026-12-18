'use client';

import type { OrderInput } from '@/schemas/order';

/**
 * Orders taken while the device is offline are kept in localStorage and sent
 * when the connection is back. Each one has a client_ref so a retry never
 * creates a duplicate order on the server.
 */

export interface QueuedOrder {
  client_ref: string;
  label: string;
  payload: OrderInput & { client_ref: string };
  queued_at: string;
  last_error?: string;
}

const KEY = 'mehfil-offline-orders';
export const QUEUE_EVENT = 'mehfil-offline-queue-changed';

const read = (): QueuedOrder[] => {
  if (typeof window === 'undefined') return [];
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
};

const write = (list: QueuedOrder[]) => {
  localStorage.setItem(KEY, JSON.stringify(list));
  window.dispatchEvent(new Event(QUEUE_EVENT));
};

export const getQueuedOrders = read;

export function enqueueOrder(payload: OrderInput & { client_ref: string }, label: string) {
  const list = read().filter((q) => q.client_ref !== payload.client_ref);
  list.push({ client_ref: payload.client_ref, label, payload, queued_at: new Date().toISOString() });
  write(list);
}

export function removeQueuedOrder(clientRef: string) {
  write(read().filter((q) => q.client_ref !== clientRef));
}

function markError(clientRef: string, error: string) {
  write(read().map((q) => (q.client_ref === clientRef ? { ...q, last_error: error } : q)));
}

export const newClientRef = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });

/** True when an error looks like "no connection" rather than a real server refusal. */
export function isNetworkError(err: unknown) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /fetch|network|failed to|load failed|connection/i.test(msg);
}

type Sender = (payload: OrderInput) => Promise<{ error?: string } | { success: true; orderId: string } | undefined>;

let flushing = false;

/**
 * Send queued orders one by one. Stops at the first network failure.
 * An order the server refuses (e.g. item sold out) stays in the queue with its
 * error so staff can see it and remove it.
 */
export async function flushQueue(send: Sender): Promise<{ sent: number; failed: number }> {
  if (flushing) return { sent: 0, failed: 0 };
  flushing = true;
  let sent = 0;
  let failed = 0;
  try {
    for (const q of read()) {
      if (q.last_error) continue;
      try {
        const res = await send(q.payload);
        if (res && 'error' in res && res.error) {
          markError(q.client_ref, res.error);
          failed++;
        } else {
          removeQueuedOrder(q.client_ref);
          sent++;
        }
      } catch (err) {
        if (isNetworkError(err)) break;
        markError(q.client_ref, err instanceof Error ? err.message : 'Could not send');
        failed++;
      }
    }
  } finally {
    flushing = false;
  }
  return { sent, failed };
}

/** Keep a copy of read-only data (menu, table) for use while offline. */
export function cacheSet(key: string, value: unknown) {
  try {
    localStorage.setItem(`mehfil-cache:${key}`, JSON.stringify(value));
  } catch {
    /* storage full: ignore */
  }
}

export function cacheGet<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(`mehfil-cache:${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
