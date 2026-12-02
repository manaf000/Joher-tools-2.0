import { strings } from '../constants/strings.en';
import type { InvoiceStatus, OrderStatus, QuoteStatus, SaleType } from '../types/database';

export function isInvoiceOverdue(status: InvoiceStatus, dueDate: string, todayYmd: string): boolean {
  return (status === 'unpaid' || status === 'partial') && Boolean(dueDate) && dueDate < todayYmd;
}

export function isQuoteExpired(status: QuoteStatus, validUntil: string, todayYmd: string): boolean {
  return status === 'open' && Boolean(validUntil) && validUntil < todayYmd;
}

export function SaleTypeBadge({ saleType }: { saleType: SaleType }) {
  return (
    <span className={`status-badge ${saleType === 'direct' ? 'status-direct' : 'status-credit'}`}>
      {saleType === 'direct' ? strings.sales.statusDirect : strings.sales.statusCredit}
    </span>
  );
}

export function QuoteStatusBadge({
  status,
  validUntil,
  today,
}: {
  status: QuoteStatus;
  validUntil?: string;
  today?: string;
}) {
  const expired = validUntil && today ? isQuoteExpired(status, validUntil, today) : false;

  const label =
    status === 'accepted'
      ? strings.sales.statusAccepted
      : status === 'rejected'
        ? strings.sales.statusRejected
        : status === 'converted'
          ? strings.sales.statusConverted
          : strings.sales.statusOpen;

  const cls =
    status === 'accepted'
      ? 'status-accepted'
      : status === 'rejected'
        ? 'status-rejected'
        : status === 'converted'
          ? 'status-converted'
          : 'status-open';

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <span className={`status-badge ${cls}`}>{label}</span>
      {expired && <span className="status-badge status-overdue">{strings.sales.statusExpired}</span>}
    </span>
  );
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const label =
    status === 'invoiced'
      ? strings.sales.statusInvoiced
      : status === 'cancelled'
        ? strings.sales.statusCancelled
        : strings.sales.statusOpen;
  const cls =
    status === 'invoiced'
      ? 'status-invoiced'
      : status === 'cancelled'
        ? 'status-cancelled'
        : 'status-open';
  return <span className={`status-badge ${cls}`}>{label}</span>;
}

export function StatusBadge({
  status,
  dueDate,
  today,
  saleType,
}: {
  status: InvoiceStatus;
  dueDate?: string;
  today?: string;
  saleType?: SaleType;
}) {
  const overdue = dueDate && today ? isInvoiceOverdue(status, dueDate, today) : false;

  const statusLabel =
    status === 'paid'
      ? strings.sales.statusPaid
      : status === 'partial'
        ? strings.sales.statusPartial
        : status === 'void'
          ? strings.sales.statusVoid
          : strings.sales.statusUnpaid;

  const statusClass =
    status === 'paid'
      ? 'status-paid'
      : status === 'partial'
        ? 'status-partial'
        : status === 'void'
          ? 'status-void'
          : 'status-unpaid';

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      {saleType && <SaleTypeBadge saleType={saleType} />}
      <span className={`status-badge ${statusClass}`}>{statusLabel}</span>
      {overdue && <span className="status-badge status-overdue">{strings.sales.statusOverdue}</span>}
    </span>
  );
}
