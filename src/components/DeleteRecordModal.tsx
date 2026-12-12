import { AlertTriangle, Trash2 } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { ModalSheet } from './ModalSheet';

interface DeleteRecordModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  body: string;
  recordLabel: string;
  hasPaymentsWarning?: boolean;
  deleting: boolean;
  errorMessage?: string | null;
  onConfirm: () => void;
}

export function DeleteRecordModal({
  open,
  onClose,
  title,
  body,
  recordLabel,
  hasPaymentsWarning = false,
  deleting,
  errorMessage,
  onConfirm,
}: DeleteRecordModalProps) {
  const { t } = useLanguage();

  return (
    <ModalSheet open={open} title={title} onClose={onClose}>
      <div className="form-grid" style={{ gap: 14 }}>
        <div className="nested-tile" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="caption">{t.common.reference}</span>
          <strong className="tabular-nums">
            <bdi dir="ltr">{recordLabel}</bdi>
          </strong>
        </div>

        <p className="caption" style={{ fontSize: 14, margin: 0 }}>
          {body}
        </p>

        {hasPaymentsWarning && (
          <div className="alert-banner alert-warning" role="status">
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <span>{t.deleteModal.paymentsWarning}</span>
          </div>
        )}

        {errorMessage && (
          <div className="alert-banner alert-error" role="alert">
            {errorMessage}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={deleting}>
            {t.common.cancel}
          </button>
          <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={deleting}>
            <Trash2 size={16} />
            {deleting ? t.common.loading : t.deleteModal.confirmDelete}
          </button>
        </div>
      </div>
    </ModalSheet>
  );
}
