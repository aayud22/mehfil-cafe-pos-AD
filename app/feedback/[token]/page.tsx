'use client';

import { use, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { formatDate, formatMoney } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { CheckCircle2, Loader2, Star, XCircle } from 'lucide-react';

interface FeedbackContext {
  cafe_name: string;
  bill_date: string;
  total: number;
  already_given: boolean;
}

const LABELS = ['', 'Bad', 'Not good', 'Okay', 'Good', 'Loved it'];

// Customer rates a visit from the link on the bill. No login needed.
export default function FeedbackPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const supabase = useMemo(() => createClient(), []);
  const [ctx, setCtx] = useState<FeedbackContext | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    supabase.rpc('get_feedback_context', { p_token: token }).then(({ data, error: e }) => {
      if (e) setError(e.message);
      else setCtx(data as FeedbackContext);
    });
  }, [supabase, token]);

  const send = async () => {
    setSending(true);
    setError(null);
    const { error: e } = await supabase.rpc('submit_feedback', {
      p_token: token,
      p_rating: rating,
      p_comment: comment.trim() || null,
    });
    setSending(false);
    if (e) {
      setError(e.message);
      return;
    }
    setDone(true);
  };

  if (!ctx) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center p-6 text-center">
        {error ? (
          <>
            <XCircle className="h-12 w-12 text-destructive" />
            <p className="mt-3 font-semibold">{error}</p>
          </>
        ) : (
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        )}
      </main>
    );
  }

  if (done || ctx.already_given) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
        <CheckCircle2 className="h-14 w-14 text-emerald-400" />
        <h1 className="text-xl font-black">Thank you!</h1>
        <p className="text-sm text-muted-foreground">Your feedback helps {ctx.cafe_name} get better.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <div className="text-center">
        <h1 className="text-2xl font-black text-primary">{ctx.cafe_name}</h1>
        <p className="text-sm text-muted-foreground">
          How was your visit on {formatDate(ctx.bill_date)}? (Bill {formatMoney(ctx.total)})
        </p>
      </div>

      <div className="flex flex-col items-center gap-2">
        <div className="flex gap-2" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} star${n > 1 ? 's' : ''}`}
              onClick={() => setRating(n)}
              className="p-1 transition active:scale-90"
            >
              <Star className={`h-10 w-10 ${n <= rating ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground'}`} />
            </button>
          ))}
        </div>
        <p className="h-5 text-sm font-semibold text-amber-300">{LABELS[rating]}</p>
      </div>

      <Textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="Tell us more (optional)"
        maxLength={500}
        rows={4}
        className="text-base"
      />

      {error && <p className="text-sm text-destructive">{error}</p>}

      <Button onClick={send} disabled={rating === 0 || sending} className="h-12 text-base font-bold">
        {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Send feedback'}
      </Button>
    </main>
  );
}
