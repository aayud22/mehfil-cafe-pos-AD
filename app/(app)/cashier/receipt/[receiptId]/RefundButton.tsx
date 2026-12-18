'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { refundBillAction } from '@/app/actions/refunds';
import { REFUND_REASONS } from '@/schemas/refund';
import { formatMoney } from '@/lib/format';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Undo2 } from 'lucide-react';

/** Owner/manager: refund all or part of this bill. */
export default function RefundButton({ billId, remaining }: { billId: string; remaining: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(remaining));
  const [mode, setMode] = useState<'cash' | 'upi' | 'card'>('cash');
  const [reasonSel, setReasonSel] = useState('');
  const [reasonOther, setReasonOther] = useState('');
  const [busy, setBusy] = useState(false);

  if (remaining <= 0) return null;

  const reason = reasonSel === 'Other' ? reasonOther.trim() : reasonSel;
  const num = Number(amount);
  const invalid = !num || num <= 0 || num > remaining || !reason;

  const submit = async () => {
    setBusy(true);
    const res = await refundBillAction({ bill_id: billId, amount: num, mode, reason });
    setBusy(false);
    if (res?.error) {
      toast.error('Refund failed', { description: res.error });
      return;
    }
    toast.success(`Refunded ${formatMoney(num)} by ${mode.toUpperCase()}`);
    setOpen(false);
    router.refresh();
  };

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className="h-11 px-3 text-sm font-bold gap-2 border-destructive/40 text-destructive hover:text-destructive"
      >
        <Undo2 className="h-4 w-4" />
        <span>Refund</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Refund this bill</DialogTitle>
            <DialogDescription>
              Up to {formatMoney(remaining)} can be refunded. The original bill stays as it is, and the refund
              is taken off today&apos;s sales.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Amount (₹)</Label>
              <Input
                type="number"
                step="0.01"
                min={0}
                max={remaining}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="h-11 font-bold"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Paid back by</Label>
              <div className="grid grid-cols-3 gap-2">
                {(['cash', 'upi', 'card'] as const).map((m) => (
                  <Button key={m} type="button" variant={mode === m ? 'default' : 'outline'} onClick={() => setMode(m)} className="h-10 uppercase text-xs font-bold">
                    {m}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Reason</Label>
              <Select value={reasonSel} onValueChange={setReasonSel}>
                <SelectTrigger className="h-11">
                  <SelectValue placeholder="Select a reason" />
                </SelectTrigger>
                <SelectContent>
                  {REFUND_REASONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {reasonSel === 'Other' && (
                <Input
                  placeholder="Type the reason"
                  maxLength={200}
                  value={reasonOther}
                  onChange={(e) => setReasonOther(e.target.value)}
                  className="h-11"
                />
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={submit} disabled={busy || invalid} className="gap-2">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Refund {num > 0 ? formatMoney(num) : ''}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
