export type UserRole = 'owner' | 'manager' | 'cashier' | 'kitchen' | 'waiter';

export interface Profile {
  id: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export type KitchenStation = 'kitchen' | 'barista';

export interface MenuCategory {
  id: string;
  name: string;
  sort_order: number;
  station?: KitchenStation;
}

export interface ModifierOption {
  id: string;
  group_id: string;
  name: string;
  price_delta: number;
  is_available: boolean;
  sort_order: number;
}

export interface ModifierGroup {
  id: string;
  name: string;
  selection_type: 'single' | 'multiple';
  is_required: boolean;
  max_select: number | null;
  options?: ModifierOption[];
}

export interface OrderItemModifierSnapshot {
  group: string;
  option: string;
  price_delta: number;
}

export interface MenuItem {
  id: string;
  category_id: string;
  name: string;
  price: number;
  is_available: boolean;
  is_combo?: boolean;
  created_at: string;
  // Set on the ordering screen during a happy hour: the price before the discount
  regular_price?: number;
  category?: MenuCategory;
  modifier_groups?: Array<{ group_id: string; sort_order: number; group?: ModifierGroup }>;
}

export type TableStatus = 'free' | 'occupied';

export interface CafeTable {
  id: string;
  label: string;
  seats: number;
  status: TableStatus;
  bill_requested_at?: string | null;
  qr_token?: string | null;
}

export type OrderStatus = 'new' | 'preparing' | 'ready' | 'served' | 'billed' | 'cancelled';
export type OrderType = 'dine_in' | 'takeaway' | 'delivery';

export interface Order {
  id: string;
  table_id: string | null;
  waiter_id: string | null;
  status: OrderStatus;
  order_type?: OrderType;
  token_number?: number | null;
  customer_name?: string | null;
  note: string | null;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  cancel_reason?: string | null;
  preparing_at?: string | null;
  ready_at?: string | null;
  served_at?: string | null;
  held_at?: string | null;
  held_by?: string | null;
  created_at: string;
  updated_at: string;
  table?: CafeTable;
  waiter?: Profile;
  order_items?: OrderItem[];
  payments?: Payment[];
}

export interface OrderItem {
  id: string;
  order_id: string;
  menu_item_id: string;
  quantity: number;
  unit_price: number;
  note: string | null;
  modifiers?: OrderItemModifierSnapshot[];
  voided_at?: string | null;
  voided_by?: string | null;
  void_reason?: string | null;
  station?: KitchenStation;
  ready_at?: string | null;
  menu_item?: MenuItem;
}

export type PaymentMode = 'cash' | 'upi' | 'card';

export interface Payment {
  id: string;
  order_id: string;
  mode: PaymentMode;
  amount: number;
  received_by: string | null;
  receipt_id?: string | null;
  paid_at: string;
}

export interface Expense {
  id: string;
  expense_date: string;
  category: string;
  amount: number;
  note: string | null;
  created_by: string | null;
}

export interface DashboardStats {
  date: string;
  today_sales: number;
  gst_collected_today?: number;
  discounts_today?: number;
  refunds_today?: number;
  net_sales_today?: number;
  today_expenses: number;
  today_profit: number;
  orders_count: number;
  orders_by_type?: {
    dine_in: number;
    takeaway: number;
    delivery: number;
  };
  mode_breakdown: {
    cash: number;
    upi: number;
    card: number;
  };
}

export interface BillRow {
  receipt_id: string;
  table_label: string;
  order_type?: OrderType;
  paid_at: string;
  mode: string;
  total: number;
  orders_count: number;
  cashier_name: string;
  discount_amount?: number;
  total_rows: number | string;
  grand_total: number | string;
}

export interface AppSettings {
  id: number;
  cafe_name: string;
  cafe_address: string | null;
  gstin: string | null;
  gst_enabled: boolean;
  gst_rate: number;
  cashier_max_discount_percent: number;
  manager_max_discount_percent: number;
  upi_id?: string | null;
  upi_payee_name?: string | null;
  loyalty_enabled?: boolean;
  loyalty_points_per_100?: number;
  loyalty_point_value?: number;
  loyalty_min_redeem_points?: number;
  loyalty_max_redeem_percent?: number;
  cashback_percent?: number;
  cashback_min_bill?: number;
  qr_ordering_enabled?: boolean;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  notes: string | null;
  points: number;
  visits: number;
  total_spent: number;
  cashback_balance?: number;
  last_visit_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface LoyaltyTransaction {
  id: string;
  customer_id: string;
  bill_id: string | null;
  type: 'earn' | 'redeem' | 'adjust';
  points: number;
  note: string | null;
  created_at: string;
}

export interface Bill {
  id: string;
  table_id: string | null;
  subtotal: number;
  discount_type: 'none' | 'percent' | 'flat';
  discount_value: number;
  discount_amount: number;
  discount_reason: string | null;
  tax_rate: number;
  tax_amount: number;
  round_off: number;
  total: number;
  created_by: string | null;
  created_at: string;
  refunded_amount?: number;
  customer_id?: string | null;
  points_earned?: number;
  points_redeemed?: number;
}

export interface Refund {
  id: string;
  bill_id: string;
  amount: number;
  mode: 'cash' | 'upi' | 'card';
  reason: string;
  created_by: string | null;
  created_at: string;
}

export interface BillPreview {
  subtotal: number;
  discount_amount: number;
  tax_rate: number;
  tax_amount: number;
  round_off: number;
  total: number;
}

export interface CancelledOrderRow {
  order_id: string;
  table_label: string;
  cancelled_at: string;
  cancelled_by_name: string;
  cancel_reason: string;
  items_summary: string;
  total_amount: number;
  total_rows: number | string;
  grand_total: number | string;
}

export interface Vendor {
  id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  category: string;
  created_at: string;
  updated_at: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  category: string;
  current_stock: number;
  unit: string;
  min_threshold: number;
  cost_per_unit: number;
  vendor_id: string | null;
  created_at: string;
  updated_at: string;
  vendor?: Vendor;
}

export interface VendorInvoice {
  id: string;
  vendor_id: string;
  invoice_number: string | null;
  invoice_date: string;
  total_amount: number;
  paid_amount: number;
  status: 'pending' | 'partial' | 'paid';
  notes: string | null;
  created_by: string | null;
  created_at: string;
  vendor?: Vendor;
}

export interface VendorPayment {
  id: string;
  invoice_id: string;
  vendor_id: string;
  amount: number;
  mode: 'cash' | 'upi' | 'bank_transfer' | 'cheque';
  paid_at: string;
  notes: string | null;
  created_by: string | null;
}

export interface InventoryLog {
  id: string;
  item_id: string;
  type: 'restock' | 'usage' | 'waste' | 'adjustment';
  quantity: number;
  unit_cost: number | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  order_id?: string | null;
  order_item_id?: string | null;
  item?: Pick<InventoryItem, 'id' | 'name' | 'unit'>;
}

export interface MenuItemRecipeLine {
  menu_item_id: string;
  inventory_item_id: string;
  quantity: number;
  inventory_item?: Pick<InventoryItem, 'id' | 'name' | 'unit' | 'cost_per_unit'>;
}

export type ShiftType = 'morning' | 'evening' | 'full_day';
export type AttendanceStatus = 'present' | 'half_day' | 'absent' | 'leave';

export interface StaffMember {
  id: string;
  profile_id: string | null;
  full_name: string;
  role_title: string;
  phone: string | null;
  monthly_salary: number;
  shift_type: ShiftType;
  joined_date: string;
  is_active: boolean;
  created_at: string;
}

export interface StaffAttendance {
  id: string;
  staff_id: string;
  attendance_date: string;
  status: AttendanceStatus;
  shift: ShiftType;
  clock_in: string | null;
  clock_out: string | null;
  notes: string | null;
  marked_by: string | null;
  created_at: string;
}

export interface StaffSalaryPayment {
  id: string;
  staff_id: string;
  payment_month: string;
  amount: number;
  payment_type: 'salary' | 'advance' | 'bonus';
  mode: 'cash' | 'upi' | 'bank_transfer';
  paid_at: string;
  notes: string | null;
  created_by: string | null;
}

export interface MonthlyDailyBreakdown {
  date: string;
  label: string;
  day: number;
  sales: number;
  expenses: number;
}

export interface MonthlyBusinessReport {
  month: string;
  start_date: string;
  end_date: string;
  total_sales: number;
  cash_sales: number;
  upi_sales: number;
  card_sales: number;
  orders_count: number;
  cancelled_count: number;
  operating_expenses: number;
  salary_expenses: number;
  total_expenses: number;
  net_profit: number;
  vendor_dues_pending: number;
  daily_breakdown: MonthlyDailyBreakdown[];
}

export interface ItemSalesRow {
  menu_item_id: string;
  name: string;
  category: string;
  quantity: number;
  revenue: number;
  orders: number;
  revenue_share_pct: number | null;
}

export interface ItemSalesReport {
  from: string;
  to: string;
  days: number;
  total_quantity: number;
  total_revenue: number;
  items: ItemSalesRow[];
  categories: Array<{ category: string; quantity: number; revenue: number }>;
  not_sold: Array<{ menu_item_id: string; name: string; category: string; is_available: boolean }>;
}

export interface KitchenPerformanceReport {
  month: string;
  target_minutes: number;
  orders_timed: number;
  avg_wait_min: number | null;
  avg_cook_min: number | null;
  avg_total_min: number | null;
  avg_serve_min: number | null;
  p90_total_min: number | null;
  within_target_pct: number | null;
  by_day: Array<{ day: string; orders: number; avg_total_min: number }>;
  by_hour: Array<{ hour: number; orders: number; avg_total_min: number }>;
  slowest: Array<{
    id: string;
    order_type: OrderType | null;
    token_number: number | null;
    table_label: string | null;
    created_at: string;
    total_min: number;
    items: string;
  }>;
}

export type ReservationStatus = 'booked' | 'seated' | 'completed' | 'cancelled' | 'no_show';

export interface Reservation {
  id: string;
  customer_name: string;
  phone: string | null;
  party_size: number;
  reserved_for: string;
  duration_min: number;
  table_id: string | null;
  status: ReservationStatus;
  notes: string | null;
  created_at: string;
  table?: Pick<CafeTable, 'id' | 'label' | 'seats'> | null;
}

export interface QrOrderRequestItem {
  menu_item_id: string;
  quantity: number;
  note: string | null;
  modifier_option_ids: string[];
}

export interface QrOrderRequest {
  id: string;
  table_id: string;
  items: QrOrderRequestItem[];
  note: string | null;
  customer_name: string | null;
  estimated_total: number;
  status: 'pending' | 'accepted' | 'rejected';
  reject_reason: string | null;
  order_id: string | null;
  created_at: string;
  table?: { label: string } | null;
}

export interface MenuTimeSlot {
  id: string;
  name: string;
  kind: 'menu' | 'happy_hour';
  start_time: string;
  end_time: string;
  days: number[];
  category_ids: string[];
  discount_percent: number;
  is_active: boolean;
  created_at: string;
}

export interface Coupon {
  id: string;
  code: string;
  description: string | null;
  discount_type: 'percent' | 'flat';
  discount_value: number;
  min_bill: number;
  max_discount: number | null;
  valid_from: string | null;
  valid_to: string | null;
  usage_limit: number | null;
  used_count: number;
  is_active: boolean;
  created_at: string;
}

export interface GstSummary {
  bills: number;
  taxable: number;
  cgst: number;
  sgst: number;
  tax: number;
  round_off: number;
  total: number;
  discount: number;
  zero_tax_bills: number;
  refunds: number;
  refund_amount: number;
  refund_tax: number;
  refund_cgst: number;
  refund_sgst: number;
  net_taxable: number;
  net_tax: number;
  net_cgst: number;
  net_sgst: number;
}

export interface GstReport {
  from: string;
  to: string;
  cafe_name: string;
  gstin: string | null;
  summary: GstSummary;
  by_rate: Array<{ tax_rate: number; bills: number; taxable: number; cgst: number; sgst: number; tax: number; total: number }>;
  daily: Array<{
    day: string;
    bills: number;
    taxable: number;
    cgst: number;
    sgst: number;
    tax: number;
    total: number;
    refund_amount: number;
    refund_tax: number;
  }>;
  bills:
    | Array<{
        id: string;
        created_at: string;
        order_type: string;
        tax_rate: number;
        taxable: number;
        cgst: number;
        sgst: number;
        round_off: number;
        total: number;
      }>
    | null;
}

export interface PeakHourRow {
  hr: number;
  bills: number;
  sales: number;
  items: number;
  avg_bill: number;
  dine_in: number;
  takeaway: number;
  delivery: number;
}

export interface PeakHoursReport {
  from: string;
  to: string;
  days: number;
  total_bills: number;
  total_sales: number;
  hours: PeakHourRow[];
  heatmap: Array<{ dow: number; hr: number; bills: number; sales: number }>;
  weekdays: Array<{ dow: number; days: number; bills: number; sales: number; avg_sales: number }>;
}

export interface SlowMovingMenuItem {
  menu_item_id: string;
  name: string;
  category: string;
  price: number;
  is_available: boolean;
  is_new: boolean;
  quantity: number;
  revenue: number;
  last_sold_at: string | null;
  days_since_sale: number | null;
  status: 'never' | 'not_in_period' | 'slow';
}

export interface SlowMovingStockItem {
  item_id: string;
  name: string;
  category: string;
  unit: string;
  current_stock: number;
  cost_per_unit: number;
  value: number;
  last_used_at: string | null;
  days_since_use: number | null;
}

export interface SlowMovingReport {
  from: string;
  to: string;
  days: number;
  min_per_week: number;
  min_qty: number;
  ok_count: number;
  menu_items: SlowMovingMenuItem[];
  stock_items: SlowMovingStockItem[];
}

export interface ExpiringBatch {
  batch_id: string;
  item_id: string;
  item_name: string;
  unit: string;
  expiry_date: string;
  received_at: string;
  received_qty: number;
  remaining: number;
  days_left: number;
  value: number;
}

export interface CashShift {
  id: string;
  opened_by: string | null;
  opened_at: string;
  opening_cash: number;
  opening_note: string | null;
  closed_by: string | null;
  closed_at: string | null;
  cash_sales: number | null;
  cash_refunds: number | null;
  cash_in: number | null;
  cash_out: number | null;
  expected_cash: number | null;
  counted_cash: number | null;
  difference: number | null;
  closing_note: string | null;
  status: 'open' | 'closed';
}

export interface CashMovement {
  id: string;
  shift_id: string;
  kind: 'in' | 'out';
  amount: number;
  reason: string;
  created_by: string | null;
  created_at: string;
}

export interface CurrentCashShift {
  id: string;
  opened_at: string;
  opened_by_name: string | null;
  opening_note: string | null;
  opening_cash: number;
  cash_sales: number;
  cash_refunds: number;
  cash_in: number;
  cash_out: number;
  expected_cash: number;
}

export interface StampCard {
  id: string;
  name: string;
  category_ids: string[];
  stamps_needed: number;
  max_reward_value: number | null;
  is_active: boolean;
  created_at: string;
}
