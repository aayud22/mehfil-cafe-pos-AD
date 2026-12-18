'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { MessageCircle } from 'lucide-react';
import { toast } from 'sonner';

/** Opens WhatsApp (app or web) with the bill as a ready-to-send message. */
export default function WhatsAppShareButton({ message, defaultPhone }: { message: string; defaultPhone?: string | null }) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState(defaultPhone || '');

  const send = () => {
    const digits = phone.replace(/\D/g, '');
    let target = '';
    if (digits) {
      const ten = digits.slice(-10);
      if (ten.length !== 10) {
        toast.error('Enter a 10 digit mobile number, or leave it empty to pick a contact in WhatsApp');
        return;
      }
      target = `91${ten}`;
    }
    const url = `https://wa.me/${target}?text=${encodeURIComponent(message)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    setOpen(false);
  };

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className="h-11 px-3 text-sm font-bold gap-2 border-emerald-500/40 text-emerald-600 hover:text-emerald-500"
      >
        <MessageCircle className="h-4 w-4" />
        <span>WhatsApp</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Send bill on WhatsApp</DialogTitle>
            <DialogDescription>
              WhatsApp opens with the bill typed in. You press send there.
            </DialogDescription>
          </DialogHeader>
          <Input
            type="tel"
            inputMode="numeric"
            placeholder="Customer mobile (10 digits, optional)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
            className="h-11"
            autoFocus
          />
          <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted/40 p-3 text-[11px] leading-relaxed">
            {message}
          </pre>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={send} className="gap-2 bg-emerald-600 hover:bg-emerald-500 text-white">
              <MessageCircle className="h-4 w-4" /> Open WhatsApp
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
