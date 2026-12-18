'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { mergeTablesAction } from '@/app/actions/tables';
import { CafeTable } from '@/types/database';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Combine, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

interface MergeTablesButtonProps {
  tableId: string;
  tableLabel: string;
  onMerged?: () => void;
}

// Pulls another occupied table's open orders onto this table, so both are paid as one bill.
export function MergeTablesButton({ tableId, tableLabel, onMerged }: MergeTablesButtonProps) {
  const supabase = createClient();
  const [open, setOpen] = useState(false);
  const [tables, setTables] = useState<CafeTable[]>([]);
  const [loading, setLoading] = useState(false);
  const [mergingId, setMergingId] = useState<string | null>(null);

  const openDialog = async () => {
    setOpen(true);
    setLoading(true);
    const { data } = await supabase
      .from('cafe_tables')
      .select('*')
      .eq('status', 'occupied')
      .neq('id', tableId)
      .order('label', { ascending: true });
    setTables((data as CafeTable[]) || []);
    setLoading(false);
  };

  const merge = async (other: CafeTable) => {
    setMergingId(other.id);
    const res = await mergeTablesAction({ from_table_id: other.id, to_table_id: tableId });
    setMergingId(null);
    if (!res.ok) {
      toast.error('Merge failed', { description: res.error });
      return;
    }
    toast.success(`Table ${other.label} merged into Table ${tableLabel}. One bill now.`);
    setOpen(false);
    onMerged?.();
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={openDialog} className="h-10 gap-1.5 text-xs font-semibold">
        <Combine className="h-4 w-4" />
        <span>Merge table</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Merge another table into Table {tableLabel}</DialogTitle>
            <DialogDescription>
              The chosen table&apos;s rounds move here and both are paid as one bill. That table becomes free.
            </DialogDescription>
          </DialogHeader>
          {loading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : tables.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No other occupied tables right now.</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {tables.map((t) => (
                <Button
                  key={t.id}
                  variant="outline"
                  disabled={Boolean(mergingId)}
                  onClick={() => merge(t)}
                  className="h-14 flex flex-col items-center justify-center gap-0.5 font-bold"
                >
                  {mergingId === t.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <span className="text-base">{t.label}</span>
                      <span className="text-[11px] text-muted-foreground font-normal">{t.seats} Seats</span>
                    </>
                  )}
                </Button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
