import { Copy, Trash2 } from 'lucide-react';
import { useToast } from '../contexts/ToastContext';
import { formatMoney } from '../lib/format';
import { strings } from '../constants/strings.en';
import {
  DELETE_PERMISSION_SQL,
  type SalesDeleteKind,
} from '../lib/salesDelete';
import { ModalSheet } from './ModalSheet';

export interface SalesDeleteTarget {
  kind: SalesDeleteKind;
  id: string;
  docNumber: string;
  customerName: string;
  total: number;
}

interface DeleteSalesModalProps {
  target: SalesDeleteTarget | null;
  currency: string;
  deleting: boolean;
  error: string | null;
  showSqlHelper: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function DeleteSalesModal({
  target,
  currency,
  deleting,
  error,
  showSqlHelper,
  onClose,
  onConfirm,
}: DeleteSalesModalProps) {
  const { showToast } = useToast();

  const title =
    target?.kind === 'quote'
      ? strings.sales.deleteQuoteConfirmTitle
      : target?.kind === 'order'
        ? strings.sales.deleteOrderConfirmTitle
        : strings.sales.deleteSaleConfirmTitle;

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(DELETE_PERMISSION_SQL);
      showToast(strings.settings.sqlCopied, 'success');
    } catch {
      showToast('Could not copy to clipboard', 'error');
    }
  };

  return (
    <ModalSheet
      open={Boolean(target)}
      title={title}
      onClose={() => {
        if (!deleting) onClose();
      }}
    >
      <div className="form-grid">
        <p className="caption" style={{ fontSize: 14, margin: 0 }}>
          {strings.sales.deleteConfirmBody}
        </p>

        {target && (
          <div
            className="nested-tile"
            style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}
          >
            <div>
              <strong>{target.docNumber}</strong>
              <div className="caption">{target.customerName}</div>
            </div>
            <strong className="tabular">{formatMoney(target.total, currency)}</strong>
          </div>
        )}

        {error && (
          <div className="alert-banner alert-error" role="alert">
            {error}
          </div>
        )}

        {showSqlHelper && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <p className="caption" style={{ margin: 0, fontSize: 13 }}>
              Run this once in Supabase (SQL Editor) to enable deleting invoices, sales, quotes, and orders:
            </p>
            <pre className="code-box" style={{ margin: 0, maxHeight: 170 }}>
              {DELETE_PERMISSION_SQL}
            </pre>
            <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleCopySql()}
              >
                <Copy size={14} />
                {strings.settings.copySql}
              </button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={deleting}
            onClick={onClose}
          >
            {strings.common.cancel}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={deleting}
            onClick={onConfirm}
          >
            <Trash2 size={14} />
            {deleting ? strings.common.loading : strings.common.delete}
          </button>
        </div>
      </div>
    </ModalSheet>
  );
}
