import { requireRole } from '@/lib/auth/require-role';
import { createClient } from '@/lib/supabase/server';
import Link from 'next/link';
import { formatDateTime, formatMoney } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ArrowLeft, AlertCircle, Receipt as ReceiptIcon, History } from 'lucide-react';
import PrintReceiptButton from './PrintReceiptButton';
import RefundButton from './RefundButton';
import WhatsAppShareButton from './WhatsAppShareButton';
import FeedbackQr from './FeedbackQr';
import { headers } from 'next/headers';

interface PageProps {
  params: Promise<{ receiptId: string }>;
}

export default async function ReceiptPage({ params }: PageProps) {
  const { role } = await requireRole(['cashier', 'owner', 'manager']);

  const { receiptId } = await params;
  const supabase = await createClient();

  // 1. Load bill by id, its items, its payments, and app_settings
  const [billRes, itemsRes, paymentsRes, settingsRes] = await Promise.all([
    supabase
      .from('bills')
      .select(`*, table:cafe_tables(label), customer:customers(name, phone, points, cashback_balance)`)
      .eq('id', receiptId)
      .single(),
    supabase
      .from('order_items')
      .select(`id, quantity, unit_price, voided_at, modifiers, menu_item:menu_items(name), order:orders(token_number, customer_name, order_type)`)
      .eq('bill_id', receiptId)
      .is('voided_at', null),
    supabase
      .from('payments')
      .select(`id, mode, amount, paid_at, received_by`)
      .eq('bill_id', receiptId)
      .order('paid_at', { ascending: true }),
    supabase.from('app_settings').select('*').eq('id', 1).single(),
  ]);

  const bill: any = billRes.data;
  const requestHeaders = await headers();
  const host = requestHeaders.get('x-forwarded-host') || requestHeaders.get('host');
  const proto = requestHeaders.get('x-forwarded-proto') || 'https';
  const feedbackUrl = bill?.feedback_token && host ? `${proto}://${host}/feedback/${bill.feedback_token}` : null;
  const items: any[] = itemsRes.data || [];
  const payments: any[] = paymentsRes.data || [];
  const settings: any = settingsRes.data;

  const { data: refundRows } = await supabase
    .from('refunds')
    .select('id, amount, mode, reason, created_at')
    .eq('bill_id', receiptId)
    .order('created_at', { ascending: true });
  const refunds: any[] = refundRows || [];

  if (!bill) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center p-4">
        <Card className="max-w-md w-full p-8 text-center border-border shadow-md">
          <AlertCircle className="mx-auto h-12 w-12 text-muted-foreground/60" />
          <h2 className="mt-4 text-xl font-bold text-foreground">Receipt not found</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            No bill matched ID #{receiptId.slice(0, 8).toUpperCase()}.
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button asChild className="h-11 font-bold">
              <Link href="/cashier">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to billing
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-11 font-bold border-border">
              <Link href="/history">
                <History className="mr-2 h-4 w-4" />
                Back to history
              </Link>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // 2. Cashier name
  let cashierName = 'Staff';
  const staffId = bill.created_by || payments[0]?.received_by;
  if (staffId) {
    const { data: cashierProfile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', staffId)
      .single();
    if (cashierProfile?.full_name) {
      cashierName = cashierProfile.full_name;
    }
  }

  // 3. Merge identical items (same name, unit_price, and modifiers)
  interface MergedItem {
    name: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    modifiersText: string;
  }
  const itemMap: Record<string, MergedItem> = {};
  items.forEach((item: any) => {
    const menuItemObj = Array.isArray(item.menu_item) ? item.menu_item[0] : item.menu_item;
    const name = menuItemObj?.name || 'Item';
    const unitPrice = Number(item.unit_price);
    const mods: Array<{ group: string; option: string; price_delta: number }> = Array.isArray(
      item.modifiers
    )
      ? item.modifiers
      : [];
    const modifiersText = mods.map((m) => m.option).join(', ');
    const key = `${name}__${unitPrice}__${modifiersText}`;

    if (!itemMap[key]) {
      itemMap[key] = { name, unitPrice, quantity: 0, lineTotal: 0, modifiersText };
    }
    itemMap[key].quantity += item.quantity;
    itemMap[key].lineTotal += unitPrice * item.quantity;
  });

  const mergedItems = Object.values(itemMap);

  const tableObj = Array.isArray(bill.table) ? bill.table[0] : bill.table;
  const firstOrderObj = items[0]?.order
    ? Array.isArray(items[0].order)
      ? items[0].order[0]
      : items[0].order
    : null;
  const billOrderType = bill.order_type || firstOrderObj?.order_type || 'dine_in';
  const orderTargetLabel =
    billOrderType === 'takeaway'
      ? `Takeaway #${firstOrderObj?.token_number ?? '?'}`
      : billOrderType === 'delivery'
      ? `Delivery #${firstOrderObj?.token_number ?? '?'}`
      : `Table ${tableObj?.label || 'Table'}`;
  const billNumber = receiptId.slice(0, 8).toUpperCase();
  const billDate = bill.created_at || payments[0]?.paid_at || new Date().toISOString();

  const subtotal = Number(bill.subtotal || 0);
  const discountAmount = Number(bill.discount_amount || 0);
  const taxRate = Number(bill.tax_rate || 0);
  const taxAmount = Number(bill.tax_amount || 0);
  const roundOff = Number(bill.round_off || 0);
  const total = Number(bill.total || 0);

  const halfTaxRate = taxRate / 2;
  const cgstAmount = taxAmount / 2;
  const sgstAmount = taxAmount - cgstAmount;

  const cafeName = settings?.cafe_name || 'Mehfil Cafe';
  const cafeAddress = settings?.cafe_address;
  const gstin = settings?.gstin;

  const formatModeLabel = (mode: string) =>
    mode === 'upi' ? 'UPI' : mode === 'card' ? 'Card' : 'Cash';

  // Plain-text bill for WhatsApp (*text* is bold in WhatsApp)
  const rupees = (n: number) => `Rs ${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const whatsappMessage = [
    `*${cafeName}*`,
    `Bill #${billNumber} · ${orderTargetLabel}`,
    formatDateTime(billDate),
    '',
    ...mergedItems.map(
      (it) => `${it.quantity} x ${it.name}${it.modifiersText ? ` (${it.modifiersText})` : ''} = ${rupees(it.lineTotal)}`
    ),
    '',
    `Subtotal: ${rupees(subtotal)}`,
    ...(discountAmount > 0 ? [`Discount: -${rupees(discountAmount)}`] : []),
    ...(taxAmount > 0 ? [`GST (${taxRate}%): ${rupees(taxAmount)}`] : []),
    ...(Math.abs(roundOff) >= 0.01 ? [`Round off: ${rupees(roundOff)}`] : []),
    `*Total: ${rupees(total)}*`,
    ...(payments.length > 0
      ? [`Paid by: ${payments.map((p: any) => `${formatModeLabel(p.mode)} ${rupees(Number(p.amount))}`).join(', ')}`]
      : []),
    ...(gstin ? [`GSTIN: ${gstin}`] : []),
    '',
    'Thank you for visiting! 🙏',
    ...(feedbackUrl ? [`Rate your visit: ${feedbackUrl}`] : []),
  ].join('\n');

  return (
    <div className="flex flex-col items-center justify-center py-6 px-4 print:p-0 print:m-0 print:bg-white">
      {/* Top Action Bar (hidden when printed) */}
      <div className="w-full max-w-sm mb-4 flex flex-wrap items-center justify-between print:hidden gap-2">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild className="h-11 text-xs border-border px-3">
            <Link href="/cashier">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Billing
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild className="h-11 text-xs border-border px-3">
            <Link href="/history">
              <History className="mr-1.5 h-3.5 w-3.5" />
              History
            </Link>
          </Button>
        </div>
        <div className="flex items-center gap-2">
          {(role === 'owner' || role === 'manager') && bill && (
            <RefundButton
              billId={receiptId}
              remaining={Math.max(0, Number(bill.total || 0) - Number(bill.refunded_amount || 0))}
            />
          )}
          <WhatsAppShareButton message={whatsappMessage} />
          <PrintReceiptButton />
        </div>
      </div>

      {/* Thermal Receipt Card */}
      <div className="w-full max-w-sm bg-card border border-border rounded-xl p-6 shadow-xl text-card-foreground font-mono text-sm print:max-w-none print:w-full print:border-none print:shadow-none print:bg-white print:text-black print:p-0 print:rounded-none">
        {/* Header */}
        <div className="text-center space-y-1 pb-4 border-b border-dashed border-border/80 print:border-black">
          <div className="flex items-center justify-center gap-1.5 font-sans font-black text-xl tracking-tight text-foreground print:text-black">
            <ReceiptIcon className="h-5 w-5 text-primary print:text-black print:hidden" />
            <span>{cafeName}</span>
          </div>
          {cafeAddress && (
            <p className="text-[11px] font-sans text-muted-foreground print:text-black">
              {cafeAddress}
            </p>
          )}
          {gstin && (
            <p className="text-[11px] font-mono font-semibold text-muted-foreground print:text-black">
              GSTIN: {gstin}
            </p>
          )}
        </div>

        {/* Metadata */}
        <div className="py-3 text-xs space-y-1 border-b border-dashed border-border/80 print:border-black text-muted-foreground print:text-black">
          <div className="flex justify-between">
            <span>Bill #:</span>
            <span className="font-bold tracking-wider text-foreground print:text-black">
              {billNumber}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Order:</span>
            <span className="font-bold text-foreground print:text-black">
              {orderTargetLabel}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Date & Time:</span>
            <span>{formatDateTime(billDate)}</span>
          </div>
          <div className="flex justify-between">
            <span>Cashier:</span>
            <span>{cashierName}</span>
          </div>
        </div>

        {/* Items List */}
        <div className="py-3 text-xs space-y-2 border-b border-dashed border-border/80 print:border-black">
          <div className="flex justify-between font-bold text-[11px] uppercase tracking-wider text-muted-foreground print:text-black pb-1">
            <span>Item (Qty x Price)</span>
            <span>Total</span>
          </div>

          {mergedItems.map((item, idx) => (
            <div key={idx} className="flex justify-between items-baseline gap-2">
              <div className="truncate">
                <span className="font-medium text-foreground print:text-black">
                  {item.name}
                </span>
                {item.modifiersText && (
                  <span className="text-muted-foreground print:text-black text-[10px] block">
                    {item.modifiersText}
                  </span>
                )}
                <span className="text-muted-foreground print:text-black text-[11px] block">
                  {item.quantity} × {formatMoney(item.unitPrice)}
                </span>
              </div>
              <span className="font-bold text-foreground print:text-black whitespace-nowrap">
                {formatMoney(item.lineTotal)}
              </span>
            </div>
          ))}
        </div>

        {/* Totals, Discount, GST, Round Off */}
        <div className="py-3 text-xs space-y-1.5 border-b border-dashed border-border/80 print:border-black">
          <div className="flex justify-between text-muted-foreground print:text-black">
            <span>Subtotal:</span>
            <span>{formatMoney(subtotal)}</span>
          </div>

          {discountAmount > 0 && (
            <div className="flex justify-between text-amber-400 print:text-black">
              <span>
                Discount{bill.discount_reason ? ` (${bill.discount_reason})` : ''}:
              </span>
              <span>-{formatMoney(discountAmount)}</span>
            </div>
          )}

          {taxAmount > 0 && (
            <>
              <div className="flex justify-between text-muted-foreground print:text-black">
                <span>CGST ({halfTaxRate}%):</span>
                <span>{formatMoney(cgstAmount)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground print:text-black">
                <span>SGST ({halfTaxRate}%):</span>
                <span>{formatMoney(sgstAmount)}</span>
              </div>
            </>
          )}

          {Math.abs(roundOff) > 0.001 && (
            <div className="flex justify-between text-muted-foreground print:text-black">
              <span>Round off:</span>
              <span>
                {roundOff > 0 ? '+' : ''}
                {roundOff.toFixed(2)}
              </span>
            </div>
          )}

          <div className="flex justify-between items-baseline text-base font-black text-foreground print:text-black pt-1.5 border-t border-border/40 print:border-black">
            <span>Grand Total:</span>
            <span className="text-lg text-primary print:text-black">
              {formatMoney(total)}
            </span>
          </div>
        </div>

        {/* Payment Lines */}
        {payments.length > 0 && (
          <div className="py-3 text-xs space-y-1 border-b border-dashed border-border/80 print:border-black">
            <div className="font-bold text-[11px] uppercase tracking-wider text-muted-foreground print:text-black pb-0.5">
              Payments
            </div>
            {payments.map((p: any) => (
              <div key={p.id} className="flex justify-between text-muted-foreground print:text-black">
                <span className="font-semibold text-foreground print:text-black">
                  {formatModeLabel(p.mode)}
                </span>
                <span>{formatMoney(Number(p.amount))}</span>
              </div>
            ))}
          </div>
        )}

        {/* Refunds */}
        {refunds.length > 0 && (
          <div className="border-t border-dashed border-border pt-3 text-xs space-y-1 print:border-black">
            <p className="font-bold text-destructive print:text-black">REFUNDED</p>
            {refunds.map((r) => (
              <div key={r.id} className="flex justify-between gap-2">
                <span className="text-muted-foreground print:text-black">
                  {formatDateTime(r.created_at)} · {formatModeLabel(r.mode)} · {r.reason}
                </span>
                <span className="shrink-0">-{formatMoney(Number(r.amount))}</span>
              </div>
            ))}
            <div className="flex justify-between font-semibold">
              <span>Net paid</span>
              <span>{formatMoney(total - refunds.reduce((s, r) => s + Number(r.amount), 0))}</span>
              </div>
            </div>
          )}

        {/* Loyalty */}
        {bill.customer && (
          <div className="border-t border-dashed border-border pt-3 text-xs space-y-1 print:border-black">
            <div className="flex justify-between">
              <span className="text-muted-foreground print:text-black">Customer</span>
              <span className="font-semibold">
                {(Array.isArray(bill.customer) ? bill.customer[0] : bill.customer)?.name} (xxxxxx
                {String((Array.isArray(bill.customer) ? bill.customer[0] : bill.customer)?.phone || '').slice(-4)})
              </span>
            </div>
            {Number(bill.points_redeemed || 0) > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground print:text-black">Points redeemed</span>
                <span>-{bill.points_redeemed}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-muted-foreground print:text-black">Points earned</span>
              <span>+{bill.points_earned || 0}</span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>Points balance</span>
              <span>{(Array.isArray(bill.customer) ? bill.customer[0] : bill.customer)?.points ?? 0}</span>
            </div>
            {Number(bill.cashback_earned || 0) > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground print:text-black">Cashback earned</span>
                <span>+{formatMoney(Number(bill.cashback_earned))}</span>
              </div>
            )}
            {Number((Array.isArray(bill.customer) ? bill.customer[0] : bill.customer)?.cashback_balance || 0) > 0 && (
              <div className="flex justify-between font-semibold">
                <span>Cashback wallet</span>
                <span>{formatMoney(Number((Array.isArray(bill.customer) ? bill.customer[0] : bill.customer)?.cashback_balance))}</span>
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="pt-4 text-center text-xs text-muted-foreground print:text-black space-y-1">
          <p className="font-semibold">Thank you for visiting</p>
          <p className="text-[10px]">Please visit us again!</p>
          {feedbackUrl && <FeedbackQr url={feedbackUrl} />}
        </div>
      </div>
    </div>
  );
}
