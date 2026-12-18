'use client';

import Link from 'next/link';
import { useLowStockItems } from '@/components/providers/LowStockProvider';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AlertTriangle } from 'lucide-react';

const fmtQty = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(n);

/** Owner dashboard card listing items at or below their alert threshold. Hidden when none. */
export function LowStockCard() {
  const items = useLowStockItems();
  if (items.length === 0) return null;

  return (
    <Card className="border-destructive/40 bg-destructive/5">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base text-destructive">
          <AlertTriangle className="h-4 w-4" /> Low Stock ({items.length})
        </CardTitle>
        <CardDescription className="text-xs">These items are at or below their alert level.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {items.slice(0, 6).map((i) => (
            <li
              key={i.id}
              className="flex items-center justify-between rounded-lg border border-border bg-card/60 px-3 py-2 text-xs"
            >
              <span className="truncate font-medium">{i.name}</span>
              <span className={`shrink-0 font-semibold ${i.current_stock <= 0 ? 'text-destructive' : 'text-amber-600'}`}>
                {i.current_stock <= 0 ? 'Out' : `${fmtQty(i.current_stock)} ${i.unit}`}
              </span>
            </li>
          ))}
        </ul>
        <Button asChild size="sm" variant="outline">
          <Link href="/manager/stock?low=1">View all and restock</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
