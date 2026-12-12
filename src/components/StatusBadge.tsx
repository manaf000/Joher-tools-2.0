import { useLanguage } from '../contexts/LanguageContext';
import type {
  InvoiceStatus,
  OrderStatus,
  QuoteStatus,
  SaleType,
  UrgencyLevel,
} from '../types/database';

export function isInvoiceOverdue(status: InvoiceStatus, dueDate: string, todayYmd: string): boolean {
  return (status === 'unpaid' || status === 'partial') && Boolean(dueDate) && dueDate < todayYmd;
}

export function isQuoteExpired(status: QuoteStatus, validUntil: string, todayYmd: string): boolean {
  return status === 'open' && Boolean(validUntil) && validUntil < todayYmd;
}

export function UrgencyBadge({ urgency }: { urgency?: UrgencyLevel | null }) {
  const { t } = useLanguage();
  if (!urgency || urgency === 'normal') return null;

  const isVeryUrgent = urgency === 'very_urgent';
  return (
    <span
      className="status-badge"
      style={{
        background: isVeryUrgent ? 'var(--red-pastel)' : 'var(--amber-pastel)',
        color: isVeryUrgent ? 'var(--red-text)' : 'var(--amber-text)',
      }}
    >
      {isVeryUrgent ? t.urgency.very_urgent : t.urgency.urgent}
    </span>
  );
}

export function SaleTypeBadge({ saleType }: { saleType: SaleType }) {
  const { t } = useLanguage();
  return (
    <span className={`status-badge ${saleType === 'direct' ? 'status-direct' : 'status-credit'}`}>
      {saleType === 'direct' ? t.sales.statusDirect : t.sales.statusCredit}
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
  const { t } = useLanguage();
  const expired = validUntil && today ? isQuoteExpired(status, validUntil, today) : false;

  const label =
    status === 'accepted'
      ? t.sales.statusAccepted
      : status === 'rejected'
        ? t.sales.statusRejected
        : status === 'converted'
          ? t.sales.statusConverted
          : t.sales.statusOpen;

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
      {expired && <span className="status-badge status-overdue">{t.sales.statusExpired}</span>}
    </span>
  );
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const { t } = useLanguage();
  const label =
    status === 'invoiced'
      ? t.sales.statusInvoiced
      : status === 'cancelled'
        ? t.sales.statusCancelled
        : t.sales.statusOpen;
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
  const { t } = useLanguage();
  const overdue = dueDate && today ? isInvoiceOverdue(status, dueDate, today) : false;

  const statusLabel =
    status === 'paid'
      ? t.sales.statusPaid
      : status === 'partial'
        ? t.sales.statusPartial
        : status === 'void'
          ? t.sales.statusVoid
          : t.sales.statusUnpaid;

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
      {overdue && <span className="status-badge status-overdue">{t.sales.statusOverdue}</span>}
    </span>
  );
}
