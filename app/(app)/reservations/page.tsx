'use client';

import { useEffect, useMemo, useState } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { createClient } from '@/lib/supabase/client';
import { CafeTable, Reservation, ReservationStatus } from '@/types/database';
import { saveReservationAction, setReservationStatusAction } from '@/app/actions/reservations';
import { formatDate, formatTime, todayInIndia } from '@/lib/format';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CalendarClock, ChevronLeft, ChevronRight, Loader2, Phone, Plus, Users } from 'lucide-react';

const STATUS_META: Record<ReservationStatus, { label: string; className: string }> = {
  booked: { label: 'Booked', className: 'bg-teal-500/15 text-teal-500 border-teal-500/30' },
  seated: { label: 'Seated', className: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
  completed: { label: 'Completed', className: 'bg-muted text-muted-foreground' },
  cancelled: { label: 'Cancelled', className: 'bg-muted text-muted-foreground line-through' },
  no_show: { label: 'No-show', className: 'bg-destructive/15 text-destructive border-destructive/30' },
};

type Draft = {
  id: string | null;
  customer_name: string;
  phone: string;
  party_size: string;
  date: string;
  time: string;
  duration_min: string;
  table_id: string;
  notes: string;
};

const emptyDraft = (date: string): Draft => ({
  id: null,
  customer_name: '',
  phone: '',
  party_size: '2',
  date,
  time: '19:30',
  duration_min: '90',
  table_id: '',
  notes: '',
});

// IST wall-clock date + time -> ISO instant (the cafe runs on India time, whatever the device says)
const istToIso = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`).toISOString();
const isoToIst = (iso: string) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour').replace('24', '00')}:${get('minute')}` };
};

export default function ReservationsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [day, setDay] = useState(todayInIndia());
  const [rows, setRows] = useState<Reservation[]>([]);
  const [tables, setTables] = useState<CafeTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async () => {
    const start = istToIso(day, '00:00');
    const end = istToIso(format(addDays(parseISO(day), 1), 'yyyy-MM-dd'), '00:00');
    const [resRes, tabRes] = await Promise.all([
      supabase
        .from('reservations')
        .select('*, table:cafe_tables(id, label, seats)')
        .gte('reserved_for', start)
        .lt('reserved_for', end)
        .order('reserved_for'),
      supabase.from('cafe_tables').select('*').order('label'),
    ]);
    if (resRes.error) toast.error('Could not load reservations', { description: resRes.error.message });
    setRows((resRes.data as Reservation[]) || []);
    setTables((tabRes.data as CafeTable[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    setLoading(true);
    load();
    const ch = supabase
      .channel('reservations-page')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reservations' }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day]);

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    const res = await saveReservationAction({
      id: draft.id,
      customer_name: draft.customer_name,
      phone: draft.phone,
      party_size: Number(draft.party_size),
      reserved_for: istToIso(draft.date, draft.time),
      duration_min: Number(draft.duration_min),
      table_id: draft.table_id || null,
      notes: draft.notes,
    });
    setSaving(false);
    if (res?.error) return toast.error('Could not save booking', { description: res.error });
    toast.success(draft.id ? 'Booking updated' : 'Table booked');
    setDraft(null);
    if (draft.date !== day) setDay(draft.date);
    else load();
  };

  const setStatus = async (r: Reservation, status: ReservationStatus) => {
    setBusyId(r.id);
    const res = await setReservationStatusAction(r.id, status);
    setBusyId(null);
    if (res?.error) return toast.error('Could not update', { description: res.error });
    toast.success(`${r.customer_name}: ${STATUS_META[status].label}`);
    load();
  };

  const active = rows.filter((r) => r.status === 'booked' || r.status === 'seated');
  const guests = active.reduce((s, r) => s + r.party_size, 0);
  const isToday = day === todayInIndia();

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight md:text-3xl">
            <CalendarClock className="h-6 w-6 text-teal-400" /> Table Reservations
          </h1>
          <p className="text-xs text-muted-foreground md:text-sm">
            Book tables ahead. The same table can&apos;t be double-booked for overlapping times.
          </p>
        </div>
        <Button className="h-11 gap-2 font-bold" onClick={() => setDraft(emptyDraft(day))}>
          <Plus className="h-4 w-4" /> New booking
        </Button>
      </div>

      <Card className="flex flex-wrap items-center gap-2 border-border bg-card/60 p-3">
        <Button size="icon" variant="outline" className="h-9 w-9" onClick={() => setDay(format(addDays(parseISO(day), -1), 'yyyy-MM-dd'))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="h-9 w-[160px] text-xs" />
        <Button size="icon" variant="outline" className="h-9 w-9" onClick={() => setDay(format(addDays(parseISO(day), 1), 'yyyy-MM-dd'))}>
          <ChevronRight className="h-4 w-4" />
        </Button>
        {!isToday && (
          <Button size="sm" variant="ghost" onClick={() => setDay(todayInIndia())}>
            Today
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {formatDate(istToIso(day, '12:00'))} · {active.length} active booking{active.length === 1 ? '' : 's'} · {guests} guests
        </span>
      </Card>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading bookings...
        </div>
      ) : rows.length === 0 ? (
        <Card className="flex flex-col items-center justify-center border-dashed p-12 text-center">
          <CalendarClock className="h-10 w-10 text-muted-foreground/60" />
          <p className="mt-3 text-sm font-semibold">No bookings for this day</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => {
            const meta = STATUS_META[r.status];
            const table = Array.isArray(r.table) ? r.table[0] : r.table;
            const open = r.status === 'booked' || r.status === 'seated';
            const busy = busyId === r.id;
            return (
              <Card key={r.id} className={`border-border bg-card/60 p-4 ${open ? '' : 'opacity-70'}`}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="w-20 shrink-0">
                    <p className="text-lg font-black">{formatTime(r.reserved_for)}</p>
                    <p className="text-[11px] text-muted-foreground">{r.duration_min} min</p>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{r.customer_name}</p>
                      <Badge variant="outline" className={`text-[10px] ${meta.className}`}>
                        {meta.label}
                      </Badge>
                      <Badge variant="secondary" className="gap-1 text-[10px]">
                        <Users className="h-3 w-3" /> {r.party_size}
                      </Badge>
                      <Badge variant="outline" className="text-[10px]">
                        {table ? `Table ${table.label}` : 'No table yet'}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {r.phone && (
                        <a href={`tel:${r.phone}`} className="mr-2 inline-flex items-center gap-1 hover:underline">
                          <Phone className="h-3 w-3" /> {r.phone}
                        </a>
                      )}
                      {r.notes}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {r.status === 'booked' && (
                      <>
                        <Button size="sm" disabled={busy} onClick={() => setStatus(r, 'seated')}>
                          Seat
                        </Button>
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus(r, 'no_show')}>
                          No-show
                        </Button>
                      </>
                    )}
                    {r.status === 'seated' && (
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus(r, 'completed')}>
                        Done
                      </Button>
                    )}
                    {open && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => {
                            const ist = isoToIst(r.reserved_for);
                            setDraft({
                              id: r.id,
                              customer_name: r.customer_name,
                              phone: r.phone || '',
                              party_size: String(r.party_size),
                              date: ist.date,
                              time: ist.time,
                              duration_min: String(r.duration_min),
                              table_id: r.table_id || '',
                              notes: r.notes || '',
                            });
                          }}
                        >
                          Edit
                        </Button>
                        <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => setStatus(r, 'cancelled')}>
                          Cancel
                        </Button>
                      </>
                    )}
                    {!open && (
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setStatus(r, 'booked')}>
                        Reopen
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Edit booking' : 'New booking'}</DialogTitle>
            <DialogDescription>Times are in India time.</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1">
                <Label className="text-xs">Customer name</Label>
                <Input value={draft.customer_name} maxLength={60} onChange={(e) => setDraft({ ...draft, customer_name: e.target.value })} className="h-10" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Phone (optional)</Label>
                <Input type="tel" inputMode="numeric" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} className="h-10" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Guests</Label>
                <Input type="number" min={1} max={50} value={draft.party_size} onChange={(e) => setDraft({ ...draft, party_size: e.target.value })} className="h-10" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Date</Label>
                <Input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} className="h-10" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Time</Label>
                <Input type="time" step={300} value={draft.time} onChange={(e) => setDraft({ ...draft, time: e.target.value })} className="h-10" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Table</Label>
                <Select value={draft.table_id || 'none'} onValueChange={(v) => setDraft({ ...draft, table_id: v === 'none' ? '' : v })}>
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Decide later</SelectItem>
                    {tables.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.label} ({t.seats} seats){t.seats < Number(draft.party_size) ? ' · small' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Duration</Label>
                <Select value={draft.duration_min} onValueChange={(v) => setDraft({ ...draft, duration_min: v })}>
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {['45', '60', '90', '120', '180'].map((m) => (
                      <SelectItem key={m} value={m}>
                        {m} min
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2 space-y-1">
                <Label className="text-xs">Notes</Label>
                <Input
                  value={draft.notes}
                  maxLength={200}
                  placeholder="e.g. birthday, window seat"
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  className="h-10"
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving || !draft?.customer_name.trim()} className="gap-2">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save booking
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
