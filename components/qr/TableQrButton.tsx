'use client';

import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { regenerateTableQrAction } from '@/app/actions/qr';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Printer, QrCode, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

interface TableQrButtonProps {
  tableLabel: string;
  tableId: string;
  token: string | null | undefined;
  onChanged?: () => void;
}

// Shows and prints the self-ordering QR code for one table
export function TableQrButton({ tableLabel, tableId, token, onChanged }: TableQrButtonProps) {
  const [open, setOpen] = useState(false);
  const [origin, setOrigin] = useState('');
  const [current, setCurrent] = useState(token || '');
  const [busy, setBusy] = useState(false);

  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => setCurrent(token || ''), [token]);

  const url = current ? `${origin}/order/${current}` : '';

  const regenerate = async () => {
    setBusy(true);
    const res = await regenerateTableQrAction(tableId);
    setBusy(false);
    if (res?.error || !res.token) {
      toast.error('Could not make a new QR', { description: res?.error });
      return;
    }
    setCurrent(res.token);
    toast.success('New QR made. Print it again; the old one stops working.');
    onChanged?.();
  };

  const print = () => {
    const svg = document.getElementById(`table-qr-${tableId}`)?.outerHTML || '';
    const win = window.open('', '_blank', 'width=400,height=600');
    if (!win) return;
    win.document.write(
      `<html><head><title>Table ${tableLabel} QR</title></head><body style="font-family:sans-serif;text-align:center;padding:24px">` +
        `<h2 style="margin:0">Scan to order</h2><p style="margin:4px 0 16px">Table ${tableLabel}</p>${svg}` +
        `<p style="font-size:12px;color:#555;margin-top:16px">Your order is confirmed by our staff.</p>` +
        `<script>window.onload=function(){window.print()}</script></body></html>`
    );
    win.document.close();
  };

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => setOpen(true)}
        className="h-9 w-9 p-0"
        title="Table QR for self-ordering"
      >
        <QrCode className="h-3.5 w-3.5" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Table {tableLabel} QR</DialogTitle>
            <DialogDescription>Customers scan this to see the menu and send an order.</DialogDescription>
          </DialogHeader>
          {url ? (
            <div className="flex flex-col items-center gap-3">
              <div className="rounded-xl bg-white p-4">
                <QRCodeSVG id={`table-qr-${tableId}`} value={url} size={220} includeMargin />
              </div>
              <p className="break-all text-center text-[11px] text-muted-foreground">{url}</p>
              <div className="flex w-full gap-2">
                <Button onClick={print} className="flex-1 gap-2">
                  <Printer className="h-4 w-4" /> Print
                </Button>
                <Button variant="outline" onClick={regenerate} disabled={busy} className="gap-2">
                  <RefreshCw className="h-4 w-4" /> New QR
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Run the latest database migration to get table QR codes.</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
