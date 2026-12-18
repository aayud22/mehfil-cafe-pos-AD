'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Printer } from 'lucide-react';

interface Props {
  orderId: string;
  auto: boolean;
  alreadyPrinted: number;
}

export default function KotPrintControls({ orderId, auto, alreadyPrinted }: Props) {
  const router = useRouter();
  const [count, setCount] = useState(alreadyPrinted);
  const autoDone = useRef(false);

  const print = async () => {
    // Show the REPRINT mark when this is not the first print
    const mark = document.querySelector('[data-kot-reprint]');
    if (mark) mark.classList.toggle('hidden', count === 0);

    window.print();

    const supabase = createClient();
    const { data } = await supabase.rpc('mark_kot_printed', { p_order_id: orderId });
    if (typeof data === 'number') setCount(data);
  };

  useEffect(() => {
    if (auto && !autoDone.current) {
      autoDone.current = true;
      // Let the ticket render before opening the print dialog
      const t = setTimeout(print, 300);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  return (
    <div className="flex items-center justify-between gap-2 print:hidden">
      <Button variant="outline" className="h-10 gap-2" onClick={() => (window.history.length > 1 ? router.back() : window.close())}>
        <ArrowLeft className="h-4 w-4" /> Back
      </Button>
      <div className="flex items-center gap-2">
        {count > 0 && <span className="text-xs text-muted-foreground">Printed {count}x</span>}
        <Button className="h-10 gap-2 font-bold" onClick={print}>
          <Printer className="h-4 w-4" /> {count > 0 ? 'Reprint KOT' : 'Print KOT'}
        </Button>
      </div>
    </div>
  );
}
