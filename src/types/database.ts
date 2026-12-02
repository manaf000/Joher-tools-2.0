export type UserRole = 'owner' | 'manager' | 'accountant' | 'staff';

export type SaleType = 'direct' | 'credit';

export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'void';

export type QuoteStatus = 'open' | 'accepted' | 'rejected' | 'converted';

export type OrderStatus = 'open' | 'invoiced' | 'cancelled';

export type PaymentMethod = 'cash' | 'bank_transfer' | 'cheque' | 'card' | 'other';

export type ExpenseCategory =
  | 'purchases'
  | 'rent'
  | 'salaries'
  | 'utilities'
  | 'transport'
  | 'maintenance'
  | 'marketing'
  | 'tax_fees'
  | 'other';

export interface RoleRow {
  user_id: string;
  role: UserRole;
  full_name: string | null;
  created_at?: string;
}

export interface Settings {
  id: number;
  business_name: string;
  legal_name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  tax_number: string | null;
  currency: string;
  vat_rate: number;
  timezone: string;
  invoice_prefix: string;
  payment_terms_days: number;
  bank_details: string | null;
  invoice_footer: string | null;
  monthly_sales_target: number;
}

export interface Customer {
  id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  tax_number: string | null;
  credit_limit: number;
  payment_terms_days: number | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
}

export interface Tool {
  id: string;
  sku: string | null;
  name: string;
  category: string | null;
  brand: string | null;
  unit: string | null;
  cost_price: number | null;
  sell_price: number;
  notes: string | null;
  is_active: boolean;
}

export interface LineItemRecord {
  id: string;
  line_no: number;
  tool_id: string | null;
  description: string;
  quantity: number;
  unit: string | null;
  unit_price: number;
  line_total: number;
}

export interface Quote {
  id: string;
  quote_number: string;
  customer_id: string;
  quote_date: string;
  valid_until: string;
  status: QuoteStatus;
  subtotal: number;
  discount_amount: number;
  vat_rate: number;
  vat_amount: number;
  total: number;
  notes: string | null;
  converted_invoice_id: string | null;
  created_at: string;
  customers?: {
    id?: string;
    name: string;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    tax_number?: string | null;
  } | null;
}

export interface Order {
  id: string;
  order_number: string;
  customer_id: string;
  order_date: string;
  expected_date: string | null;
  status: OrderStatus;
  subtotal: number;
  discount_amount: number;
  vat_rate: number;
  vat_amount: number;
  total: number;
  customer_po_reference: string | null;
  notes: string | null;
  invoice_id: string | null;
  cancel_reason: string | null;
  created_at: string;
  customers?: {
    id?: string;
    name: string;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    tax_number?: string | null;
  } | null;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  customer_id: string;
  invoice_date: string;
  due_date: string;
  sale_type: SaleType;
  status: InvoiceStatus;
  subtotal: number;
  discount_amount: number;
  vat_rate: number;
  vat_amount: number;
  total: number;
  amount_paid: number;
  po_reference: string | null;
  notes: string | null;
  void_reason: string | null;
  quote_id: string | null;
  order_id: string | null;
  created_at: string;
  customers?: {
    id?: string;
    name: string;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    tax_number?: string | null;
  } | null;
}

export interface Payment {
  id: string;
  invoice_id: string;
  customer_id: string;
  amount: number;
  paid_on: string;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  reversed_at: string | null;
  reversal_reason: string | null;
  created_at: string;
  invoices?: { invoice_number: string } | null;
  customers?: { name: string } | null;
}

export interface CustomerPaymentAllocationResult {
  allocated: number;
  invoices_paid: number;
  allocations: { invoice_number: string; amount: number }[];
}

export interface Expense {
  id: string;
  expense_date: string;
  category: ExpenseCategory;
  description: string;
  supplier: string | null;
  amount: number;
  vat_amount: number;
  paid_via: string | null;
  reference: string | null;
}

export interface AuditLog {
  id: string;
  table_name: string;
  row_id: string | null;
  action: string;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  changed_by: string | null;
  changed_at: string;
}

export interface DashboardDailyPoint {
  date: string;
  sales_direct: number;
  sales_credit: number;
  collected: number;
  expenses: number;
}

export interface DashboardTopCustomer {
  customer_id: string;
  name: string;
  sales: number;
  invoices: number;
  outstanding: number;
}

export interface DashboardAgeing {
  not_due: number;
  d1_30: number;
  d31_60: number;
  d61_90: number;
  d90_plus: number;
}

export interface DashboardData {
  from: string;
  to: string;
  today: string;
  sales_total: number;
  sales_direct: number;
  sales_credit: number;
  sales_ex_vat: number;
  vat_total: number;
  sale_count: number;
  avg_sale_value: number;
  previous_sales_total: number;
  sales_change_pct: number | null;
  month_to_date_sales: number;
  monthly_target: number;
  cash_in_total: number;
  cash_in_direct: number;
  cash_in_on_account: number;
  cash_in_by_method: Record<string, number>;
  expenses_total: number;
  net_estimate: number;
  cash_position: number;
  receivables_total: number;
  receivables_count: number;
  overdue_total: number;
  overdue_count: number;
  ageing: DashboardAgeing;
  open_quotes_count: number;
  open_quotes_value: number;
  open_orders_count: number;
  open_orders_value: number;
  daily: DashboardDailyPoint[];
  top_customers: DashboardTopCustomer[];
}

export interface DailyReportData {
  date: string;
  sales_total: number;
  sales_direct: number;
  sales_credit: number;
  sales_ex_vat: number;
  vat_total: number;
  sale_count: number;
  cash_in_total: number;
  cash_in_by_method: Record<string, number>;
  cash_in_on_account: number;
  expenses_total: number;
  cash_position: number;
  quotes_created: number;
  orders_received: number;
  orders_value: number;
  receivables_total: number;
  overdue_total: number;
  overdue_count: number;
  sales: {
    id?: string;
    invoice_number: string;
    customer: string;
    type: SaleType;
    total: number;
    status: InvoiceStatus;
  }[];
  payments: {
    id?: string;
    invoice_number: string;
    customer: string;
    amount: number;
    method: PaymentMethod;
  }[];
  expenses: {
    id?: string;
    category: ExpenseCategory;
    description: string;
    amount: number;
  }[];
}

export interface CustomerStatementLine {
  date: string;
  type: 'invoice' | 'payment';
  reference: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface CustomerStatementData {
  customer: {
    id: string;
    name: string;
    phone: string | null;
    credit_limit: number;
  };
  from: string | null;
  to: string | null;
  opening_balance: number;
  lines: CustomerStatementLine[];
  closing_balance: number;
}
