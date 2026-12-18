'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { setQrOrderingAction } from '@/app/actions/qr';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { QrCode } from 'lucide-react';
import { toast } from 'sonner';

// Owner or manager turns table QR self-ordering on or off
export function QrOrderingToggle() {
  const supabase = useMemo(() => createClient(), []);
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    supabase
      .from('app_settings')
      .select('qr_ordering_enabled')
      .eq('id', 1)
      .single()
      .then(({ data }) => setEnabled(Boolean((data as { qr_ordering_enabled?: boolean } | null)?.qr_ordering_enabled)));
  }, [supabase]);

  const change = async (next: boolean) => {
    setEnabled(next);
    const res = await setQrOrderingAction(next);
    if (res?.error) {
      setEnabled(!next);
      toast.error('Could not change QR ordering', { description: res.error });
      return;
    }
    toast.success(next ? 'QR ordering is on' : 'QR ordering is off');
  };

  return (
    <Card className="flex items-center justify-between gap-3 p-4">
      <div className="flex items-start gap-3">
        <QrCode className="mt-0.5 h-5 w-5 text-primary" />
        <div>
          <p className="text-sm font-bold">Table QR self-ordering</p>
          <p className="text-xs text-muted-foreground">
            Customers scan the table QR and send an order. Staff accept it before it goes to the kitchen.
          </p>
        </div>
      </div>
      <Switch checked={Boolean(enabled)} disabled={enabled === null} onCheckedChange={change} />
    </Card>
  );
}
