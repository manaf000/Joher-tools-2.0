import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { downloadExcelTemplate, parseExcelFile } from '../lib/excel';
import { extractErrorMessage, formatTimestamp } from '../lib/format';
import type { ImportLog, ImportResult } from '../types/database';
import { ModalSheet } from './ModalSheet';

interface ExcelImportModalProps {
  open: boolean;
  kind: 'products' | 'customers';
  onClose: () => void;
  onImported: () => void;
}

export function ExcelImportModal({ open, kind, onClose, onImported }: ExcelImportModalProps) {
  const { t, lang } = useLanguage();
  const { showToast } = useToast();

  const [fileName, setFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<Record<string, unknown>[]>([]);
  const [previewResult, setPreviewResult] = useState<ImportResult | null>(null);
  const [finalResult, setFinalResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<ImportLog[]>([]);

  const loadLogs = useCallback(async () => {
    try {
      const sb = requireSupabase();
      const { data } = await sb
        .from('import_log')
        .select('*')
        .eq('kind', kind)
        .order('created_at', { ascending: false })
        .limit(5);
      setLogs((data as ImportLog[]) || []);
    } catch {
      // ignore if unavailable
    }
  }, [kind]);

  useEffect(() => {
    if (!open) return;
    setFileName('');
    setParsedRows([]);
    setPreviewResult(null);
    setFinalResult(null);
    setError(null);
    void loadLogs();
  }, [open, loadLogs]);

  const handleDownloadTemplate = async () => {
    if (kind === 'products') {
      await downloadExcelTemplate(
        'joher-products-template.xlsx',
        'Products',
        ['sku', 'name', 'name_ar', 'brand', 'unit', 'sell_price', 'cost_price', 'price_currency', 'notes'],
        [['DR-18V', 'Hammer Drill 18V', 'دريل شحن 18 فولت', 'Bosch', 'pcs', 85, 65, 'USD', 'Brushless']]
      );
    } else {
      await downloadExcelTemplate(
        'joher-customers-template.xlsx',
        'Customers',
        ['name', 'name_ar', 'company_name', 'contact_person', 'phone', 'whatsapp', 'city', 'address', 'credit_limit', 'payment_terms_days'],
        [['Al-Ameen Trading', 'تجارة الأمين', 'Al-Ameen Co.', 'Ahmed', '+967770000001', '+967770000001', 'Aden', 'Crater St.', 500000, 30]]
      );
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setPreviewResult(null);
    setFinalResult(null);
    setBusy(true);
    try {
      const rows = await parseExcelFile(file);
      if (rows.length === 0) {
        setError('Spreadsheet has no data rows.');
        setParsedRows([]);
        setFileName('');
        return;
      }
      setFileName(file.name);
      setParsedRows(rows);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const runRpc = async (dryRun: boolean) => {
    if (parsedRows.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const sb = requireSupabase();
      const fn = kind === 'products' ? 'import_products' : 'import_customers';
      const { data, error: rpcErr } = await sb.rpc(fn, {
        p_rows: parsedRows,
        p_dry_run: dryRun,
        p_file_name: fileName || `${kind}.xlsx`,
      });
      if (rpcErr) throw rpcErr;
      const res = data as ImportResult;
      if (dryRun) {
        setPreviewResult(res);
      } else {
        setFinalResult(res);
        showToast(t.excelImport.doneTitle, 'success');
        onImported();
        void loadLogs();
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const activeResult = finalResult || previewResult;

  return (
    <ModalSheet
      open={open}
      title={kind === 'products' ? t.excelImport.titleProducts : t.excelImport.titleCustomers}
      onClose={onClose}
      wide
    >
      <div className="form-grid" style={{ gap: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleDownloadTemplate()}
          >
            <Download size={15} />
            {t.excelImport.downloadTemplate}
          </button>

          <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
            <Upload size={15} />
            <span>{fileName || t.excelImport.chooseFile}</span>
            <input
              type="file"
              accept=".xlsx"
              style={{ display: 'none' }}
              onChange={(e) => void handleFileChange(e.target.files?.[0])}
            />
          </label>

          {parsedRows.length > 0 && !finalResult && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={() => void runRpc(true)}
            >
              <FileSpreadsheet size={15} />
              {t.excelImport.runPreview}
            </button>
          )}
        </div>

        {error && (
          <div className="alert-banner alert-error" role="alert">
            {error}
          </div>
        )}

        {parsedRows.length > 0 && !activeResult && (
          <div className="nested-tile caption">
            {fileName}: <strong>{parsedRows.length}</strong> rows ready to check.
          </div>
        )}

        {activeResult && (
          <div className="nested-tile" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
              <CheckCircle2 size={18} className="text-green" />
              <span>{finalResult ? t.excelImport.doneTitle : t.excelImport.previewTitle}</span>
            </div>

            <div className="form-grid form-grid-2" style={{ gap: 8 }}>
              <div className="caption">
                {t.excelImport.totalRows}: <strong className="tabular-nums">{activeResult.total}</strong>
              </div>
              <div className="caption text-green">
                {t.excelImport.insertedRows}:{' '}
                <strong className="tabular-nums">{activeResult.inserted}</strong>
              </div>
              <div className="caption">
                {t.excelImport.updatedRows}:{' '}
                <strong className="tabular-nums">{activeResult.updated}</strong>
              </div>
              <div className="caption text-red">
                {t.excelImport.failedRows}:{' '}
                <strong className="tabular-nums">{activeResult.failed}</strong>
              </div>
            </div>

            {activeResult.errors && activeResult.errors.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <strong style={{ fontSize: 13 }}>{t.excelImport.rowErrorsTitle}</strong>
                <div style={{ maxHeight: 150, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {activeResult.errors.map((errItem, idx) => (
                    <div key={idx} className="caption text-red">
                      Row {errItem.row}: {errItem.message}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {previewResult && !finalResult && (
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => void runRpc(false)}
                >
                  {busy ? t.common.saving : t.excelImport.confirmImport}
                </button>
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ fontSize: 13 }}>{t.excelImport.historyTitle}</strong>
          {logs.length === 0 ? (
            <p className="caption" style={{ margin: 0 }}>
              {t.excelImport.noHistory}
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {logs.map((l, i) => (
                <div
                  key={l.id || i}
                  className="nested-tile"
                  style={{ padding: '8px 12px', display: 'flex', justifyContent: 'space-between', gap: 10 }}
                >
                  <div className="caption">
                    <strong style={{ color: 'var(--ink)' }}>{l.file_name}</strong> ·{' '}
                    {formatTimestamp(l.created_at, undefined, lang)}
                  </div>
                  <div className="caption tabular-nums">
                    +{l.inserted} / ~{l.updated} / !{l.failed}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </ModalSheet>
  );
}
