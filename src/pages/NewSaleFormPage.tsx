import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { addDaysYMD, extractErrorMessage, formatMoney } from '../lib/format';
import { strings } from '../constants/strings.en';
import { getPermissions } from '../lib/permissions';
import type { Customer, PaymentMethod, Tool } from '../types/database';
import { CustomerFormSheet } from './CustomersPage';
import { ToolFormSheet } from './ToolsPage';
import { MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';

type SaleKind = 'quote' | 'order' | 'direct' | 'credit';

interface LineDraft {
  key: string;
  tool_id: string | null;
  linkedToolName: string | null;
  description: string;
  quantity: string;
  unit: string;
  unit_price: string;
}

function makeEmptyLine(): LineDraft {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    tool_id: null,
    linkedToolName: null,
    description: '',
    quantity: '',
    unit: 'pcs',
    unit_price: '',
  };
}

function applyToolToLine(item: LineDraft, tool: Tool): LineDraft {
  const currentQty = Number(item.quantity);
  const nextQty =
    item.tool_id && Number.isFinite(currentQty) && currentQty > 0 ? item.quantity : '1';
  return {
    ...item,
    tool_id: tool.id,
    linkedToolName: tool.name,
    description: tool.name,
    unit: tool.unit || 'pcs',
    unit_price: String(tool.sell_price ?? 0),
    quantity: nextQty,
  };
}

export function NewSaleFormPage() {
  const { kind } = useParams<{ kind?: string }>();
  const { role } = useAuth();

  if (!getPermissions(role).canCreateSale) {
    return <Navigate to="/sales" replace />;
  }

  const initialKind: SaleKind | null = !kind
    ? 'direct'
    : kind === 'quote' || kind === 'order' || kind === 'direct' || kind === 'credit'
      ? kind
      : null;

  if (!initialKind) {
    return <Navigate to="/sales/new" replace />;
  }

  return <NewSaleFormInner initialKind={initialKind} />;
}

function NewSaleFormInner({ initialKind }: { initialKind: SaleKind }) {
  const { settings, currency, today } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const preselectedCustomerId = searchParams.get('customerId') || '';
  const fromInvoices = searchParams.get('from') === 'invoices';

  const isDocMode = initialKind === 'quote' || initialKind === 'order';
  const [saleKind, setSaleKind] = useState<SaleKind>(initialKind);

  useEffect(() => {
    setSaleKind(initialKind);
  }, [initialKind]);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [custLoading, setCustLoading] = useState(true);
  const [custError, setCustError] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [showCustomerOptions, setShowCustomerOptions] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerOutstanding, setCustomerOutstanding] = useState<number>(0);

  const [addCustOpen, setAddCustOpen] = useState(false);

  const [docDate, setDocDate] = useState(today);
  const [secondDate, setSecondDate] = useState(() =>
    initialKind === 'quote'
      ? addDaysYMD(today, 30)
      : initialKind === 'order'
        ? ''
        : addDaysYMD(today, settings?.payment_terms_days ?? 30)
  );
  const [secondDateManual, setSecondDateManual] = useState(false);

  const [poReference, setPoReference] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paymentRef, setPaymentRef] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [notes, setNotes] = useState('');

  const [lines, setLines] = useState<LineDraft[]>([makeEmptyLine()]);
  const [tools, setTools] = useState<Tool[]>([]);
  const [toolsLoading, setToolsLoading] = useState(true);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const [addToolOpen, setAddToolOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadCustomersList = useCallback(async () => {
    setCustLoading(true);
    setCustError(null);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb
        .from('customers')
        .select('*')
        .eq('is_active', true)
        .order('name', { ascending: true });
      if (error) throw error;
      const list = (data as Customer[]) || [];
      setCustomers(list);
      if (preselectedCustomerId) {
        const match = list.find((c) => c.id === preselectedCustomerId);
        if (match) {
          setSelectedCustomer(match);
          setCustomerName(match.name);
        }
      }
    } catch (err) {
      setCustError(extractErrorMessage(err));
    } finally {
      setCustLoading(false);
    }
  }, [preselectedCustomerId]);

  useEffect(() => {
    void loadCustomersList();
  }, [loadCustomersList]);

  const matchedCustomer = useMemo(() => {
    if (
      selectedCustomer &&
      selectedCustomer.name.trim().toLowerCase() === customerName.trim().toLowerCase()
    ) {
      return selectedCustomer;
    }
    const q = customerName.trim().toLowerCase();
    if (!q) return null;
    return customers.find((c) => c.name.trim().toLowerCase() === q) ?? null;
  }, [selectedCustomer, customerName, customers]);

  useEffect(() => {
    if (secondDateManual) return;
    if (saleKind === 'quote') {
      setSecondDate(addDaysYMD(docDate, 30));
    } else if (saleKind === 'credit') {
      const terms = matchedCustomer?.payment_terms_days ?? settings?.payment_terms_days ?? 30;
      setSecondDate(addDaysYMD(docDate, terms));
    }
  }, [saleKind, matchedCustomer, docDate, settings?.payment_terms_days, secondDateManual]);

  useEffect(() => {
    if (!matchedCustomer || saleKind !== 'credit') {
      setCustomerOutstanding(0);
      return;
    }
    let active = true;
    const sb = requireSupabase();
    sb.from('invoices')
      .select('total, amount_paid')
      .eq('customer_id', matchedCustomer.id)
      .in('status', ['unpaid', 'partial'])
      .then(({ data }) => {
        if (!active) return;
        const sum = (data || []).reduce(
          (acc, row) => acc + Math.max(0, Number(row.total || 0) - Number(row.amount_paid || 0)),
          0
        );
        setCustomerOutstanding(sum);
      });
    return () => {
      active = false;
    };
  }, [matchedCustomer, saleKind]);

  const loadToolsList = useCallback(async () => {
    setToolsLoading(true);
    setToolsError(null);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb
        .from('tools')
        .select('*')
        .eq('is_active', true)
        .order('name', { ascending: true })
        .range(0, 999);
      if (error) throw error;
      setTools((data as Tool[]) || []);
    } catch (err) {
      setToolsError(extractErrorMessage(err));
    } finally {
      setToolsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadToolsList();
  }, [loadToolsList]);

  const handleSelectItemForLine = (lineKey: string, toolId: string) => {
    const picked = tools.find((t) => t.id === toolId) || null;
    setLines((prev) =>
      prev.map((item) => {
        if (item.key !== lineKey) return item;
        if (!picked) {
          return {
            ...item,
            tool_id: null,
            linkedToolName: null,
            description: '',
            quantity: '',
            unit: 'pcs',
            unit_price: '',
          };
        }
        return applyToolToLine(item, picked);
      })
    );
  };

  const vatRate = Number(settings?.vat_rate ?? 5);
  const preview = useMemo(() => {
    const subtotal = lines.reduce((sum, l) => {
      const q = Number(l.quantity || 0);
      const p = Number(l.unit_price || 0);
      if (!Number.isFinite(q) || !Number.isFinite(p)) return sum;
      return sum + q * p;
    }, 0);
    const discount = Math.max(0, Number(discountAmount || 0) || 0);
    const taxable = Math.max(0, subtotal - discount);
    const vat = (taxable * vatRate) / 100;
    const total = taxable + vat;
    return { subtotal, discount, vat, total };
  }, [lines, discountAmount, vatRate]);

  const creditLimit = Number(matchedCustomer?.credit_limit || 0);
  const projectedOutstanding = customerOutstanding + preview.total;
  const exceedsCreditLimit = Boolean(
    saleKind === 'credit' && matchedCustomer && creditLimit > 0 && projectedOutstanding > creditLimit
  );

  const pageTitle =
    saleKind === 'quote'
      ? strings.sales.kindQuote
      : saleKind === 'order'
        ? strings.sales.kindOrder
        : strings.sales.newSaleTitle;

  const backTo =
    saleKind === 'quote'
      ? '/sales?tab=quotes'
      : saleKind === 'order'
        ? '/sales?tab=orders'
        : fromInvoices
          ? '/invoices'
          : '/sales';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    setFormError(null);

    const trimmedCustomerName = customerName.trim();
    if (!trimmedCustomerName) {
      setFormError('Please enter a customer name.');
      return;
    }

    if (lines.length === 0) {
      setFormError('Add at least one line item.');
      return;
    }

    const parsedItems: {
      description: string;
      quantity: number;
      unit: string | null;
      unit_price: number;
      tool_id: string | null;
    }[] = [];

    for (let i = 0; i < lines.length; i += 1) {
      const l = lines[i];
      const desc = l.description.trim();
      const qty = Number(l.quantity);
      const price = Number(l.unit_price);
      if (!l.tool_id || !desc) {
        setFormError(`Line ${i + 1}: please select an item.`);
        return;
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        setFormError(`Line ${i + 1}: quantity must be greater than 0.`);
        return;
      }
      if (!Number.isFinite(price) || price < 0) {
        setFormError(`Line ${i + 1}: unit price must be 0 or more.`);
        return;
      }
      parsedItems.push({
        description: desc,
        quantity: qty,
        unit: l.unit.trim() || null,
        unit_price: price,
        tool_id: l.tool_id,
      });
    }

    const discount = Number(discountAmount || 0);
    if (!Number.isFinite(discount) || discount < 0) {
      setFormError('Discount amount must be 0 or greater.');
      return;
    }
    if (discount > preview.subtotal) {
      setFormError('Discount cannot exceed subtotal.');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const sb = requireSupabase();

      let customerId = matchedCustomer?.id;
      if (!customerId) {
        const { data: createdCust, error: createCustErr } = await sb
          .from('customers')
          .insert({
            name: trimmedCustomerName,
            credit_limit: 0,
            payment_terms_days: settings?.payment_terms_days ?? 30,
            is_active: true,
          })
          .select('*')
          .single();
        if (createCustErr) throw createCustErr;
        const savedCust = createdCust as Customer;
        customerId = savedCust.id;
        setCustomers((prev) => [...prev, savedCust].sort((a, b) => a.name.localeCompare(b.name)));
        setSelectedCustomer(savedCust);
      }

      if (saleKind === 'quote') {
        const { data: quoteId, error } = await sb.rpc('create_quote', {
          p_customer_id: customerId,
          p_items: parsedItems,
          p_quote_date: docDate || null,
          p_valid_until: secondDate || null,
          p_discount_amount: discount,
          p_notes: notes.trim() || null,
        });
        if (error) throw error;
        showToast('Quote created', 'success');
        navigate(`/sales/quote/${quoteId}`);
      } else if (saleKind === 'order') {
        const { data: orderId, error } = await sb.rpc('create_order', {
          p_customer_id: customerId,
          p_items: parsedItems,
          p_order_date: docDate || null,
          p_expected_date: secondDate || null,
          p_discount_amount: discount,
          p_customer_po: poReference.trim() || null,
          p_notes: notes.trim() || null,
        });
        if (error) throw error;
        showToast('Order created', 'success');
        navigate(`/sales/order/${orderId}`);
      } else {
        const combinedNotes =
          saleKind === 'direct' && paymentRef.trim()
            ? [notes.trim(), `Payment ref: ${paymentRef.trim()}`].filter(Boolean).join('\n')
            : notes.trim();
        const { data: invoiceId, error } = await sb.rpc('create_invoice', {
          p_customer_id: customerId,
          p_items: parsedItems,
          p_invoice_date: docDate || null,
          p_due_date: saleKind === 'credit' ? secondDate || null : docDate || null,
          p_discount_amount: discount,
          p_po_reference: poReference.trim() || null,
          p_notes: combinedNotes || null,
          p_sale_type: saleKind,
          p_payment_method: saleKind === 'direct' ? paymentMethod : null,
          p_order_id: null,
          p_quote_id: null,
        });
        if (error) throw error;
        showToast(saleKind === 'direct' ? 'Direct sale recorded' : 'Credit sale created', 'success');
        navigate(`/invoices/${invoiceId}`);
      }
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const submitLabel =
    saleKind === 'quote'
      ? strings.sales.kindQuote
      : saleKind === 'order'
        ? strings.sales.kindOrder
        : saleKind === 'credit'
          ? strings.sales.kindCredit
          : strings.sales.kindDirect;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Link to={backTo} className="icon-circle-btn" aria-label={strings.common.back}>
            <ArrowLeft size={18} />
          </Link>
          <h1 className="page-title">{pageTitle}</h1>
        </div>

        {!isDocMode && (
          <SlidingSegmented activeKey={saleKind} role="group" aria-label={strings.sales.saleType}>
            <button
              type="button"
              className={`segmented-btn ${saleKind === 'direct' ? 'is-active' : ''}`}
              onClick={() => {
                setSaleKind('direct');
                setSecondDateManual(false);
              }}
            >
              {strings.sales.kindDirect}
            </button>
            <button
              type="button"
              className={`segmented-btn ${saleKind === 'credit' ? 'is-active' : ''}`}
              onClick={() => {
                setSaleKind('credit');
                setSecondDateManual(false);
              }}
            >
              {strings.sales.kindCredit}
            </button>
          </SlidingSegmented>
        )}
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {formError && (
          <div className="alert-banner alert-error" role="alert">
            {formError}
          </div>
        )}

        {saleKind === 'credit' && matchedCustomer && (
          <div className="alert-banner alert-info" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <span>
              {strings.sales.currentBalanceInfo}:{' '}
              <strong className="tabular">{formatMoney(customerOutstanding, currency)}</strong>
            </span>
            <span>
              {strings.sales.creditLimitInfo}:{' '}
              <strong className="tabular">
                {creditLimit > 0 ? formatMoney(creditLimit, currency) : 'No limit'}
              </strong>
            </span>
          </div>
        )}

        {exceedsCreditLimit && (
          <div className="alert-banner alert-warning" role="status">
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>{strings.sales.creditWarningTitle}:</strong>{' '}
              {strings.sales.creditWarningBody} (Projected balance:{' '}
              <span className="tabular">{formatMoney(projectedOutstanding, currency)}</span> vs Limit:{' '}
              <span className="tabular">{formatMoney(creditLimit, currency)}</span>)
            </div>
          </div>
        )}

        <MotionSection
          className="glass-card form-grid"
          style={{ position: 'relative', zIndex: 3 }}
          delay={0}
        >
          <h2 className="card-title">{strings.sales.customer}</h2>

          {custError && (
            <div className="alert-banner alert-error" style={{ justifyContent: 'space-between' }}>
              <span>{custError}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void loadCustomersList()}
              >
                {strings.common.retry}
              </button>
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="sale-customer-name">
              {strings.sales.customerName} *
            </label>
            <input
              id="sale-customer-name"
              type="text"
              className="input"
              placeholder={strings.sales.customerNamePlaceholder}
              value={customerName}
              onChange={(e) => {
                const next = e.target.value;
                setCustomerName(next);
                if (
                  selectedCustomer &&
                  next.trim().toLowerCase() !== selectedCustomer.name.trim().toLowerCase()
                ) {
                  setSelectedCustomer(null);
                }
              }}
              required
            />

            <div style={{ marginTop: 6 }}>
              <button
                type="button"
                className="caption"
                aria-expanded={showCustomerOptions}
                onClick={() => setShowCustomerOptions((v) => !v)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  background: 'transparent',
                  border: 'none',
                  padding: '2px 0',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontSize: 12.5,
                  fontWeight: 600,
                }}
              >
                {showCustomerOptions ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                {strings.sales.rareCustomerOptions}
              </button>

              {showCustomerOptions && (
                <div
                  style={{
                    marginTop: 8,
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <select
                    className="select"
                    aria-label={strings.sales.selectCustomer}
                    style={{ flex: '1 1 200px', minHeight: 38, fontSize: 13 }}
                    value={matchedCustomer?.id || ''}
                    disabled={custLoading}
                    onChange={(e) => {
                      const picked = customers.find((c) => c.id === e.target.value) || null;
                      setSelectedCustomer(picked);
                      if (picked) {
                        setCustomerName(picked.name);
                        setSecondDateManual(false);
                      }
                    }}
                  >
                    <option value="">
                      {custLoading ? strings.common.loading : strings.sales.selectSavedCustomer}
                    </option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.city ? ` (${c.city})` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setAddCustOpen(true)}
                  >
                    <Plus size={14} />
                    {strings.sales.addNewCustomer}
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="form-grid form-grid-3">
            <div className="field">
              <label className="field-label" htmlFor="sale-doc-date">
                {saleKind === 'quote'
                  ? strings.sales.quoteDate
                  : saleKind === 'order'
                    ? strings.sales.orderDate
                    : strings.sales.invoiceDate}
              </label>
              <input
                id="sale-doc-date"
                type="date"
                className="input"
                value={docDate}
                onChange={(e) => setDocDate(e.target.value)}
                required
              />
            </div>

            {saleKind === 'quote' && (
              <div className="field">
                <label className="field-label" htmlFor="sale-valid-until">
                  {strings.sales.validUntil}
                </label>
                <input
                  id="sale-valid-until"
                  type="date"
                  className="input"
                  value={secondDate}
                  onChange={(e) => {
                    setSecondDateManual(true);
                    setSecondDate(e.target.value);
                  }}
                  required
                />
              </div>
            )}

            {saleKind === 'order' && (
              <div className="field">
                <label className="field-label" htmlFor="sale-expected-date">
                  {strings.sales.expectedDate}
                </label>
                <input
                  id="sale-expected-date"
                  type="date"
                  className="input"
                  value={secondDate}
                  onChange={(e) => {
                    setSecondDateManual(true);
                    setSecondDate(e.target.value);
                  }}
                />
              </div>
            )}

            {saleKind === 'credit' && (
              <div className="field">
                <label className="field-label" htmlFor="sale-due-date">
                  {strings.sales.dueDate}
                </label>
                <input
                  id="sale-due-date"
                  type="date"
                  className="input"
                  value={secondDate}
                  onChange={(e) => {
                    setSecondDateManual(true);
                    setSecondDate(e.target.value);
                  }}
                  required
                />
              </div>
            )}

            {saleKind === 'direct' && (
              <>
                <div className="field">
                  <label className="field-label" htmlFor="sale-pay-method">
                    {strings.sales.paymentMethod}
                  </label>
                  <select
                    id="sale-pay-method"
                    className="select"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  >
                    <option value="cash">{strings.paymentMethods.cash}</option>
                    <option value="bank_transfer">{strings.paymentMethods.bank_transfer}</option>
                    <option value="cheque">{strings.paymentMethods.cheque}</option>
                    <option value="card">{strings.paymentMethods.card}</option>
                    <option value="other">{strings.paymentMethods.other}</option>
                  </select>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="sale-pay-ref">
                    {strings.sales.paymentReference}
                  </label>
                  <input
                    id="sale-pay-ref"
                    type="text"
                    className="input"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                  />
                </div>
              </>
            )}

            {saleKind !== 'quote' && (
              <div className="field">
                <label className="field-label" htmlFor="sale-po">
                  {strings.sales.poReference}
                </label>
                <input
                  id="sale-po"
                  type="text"
                  className="input"
                  value={poReference}
                  onChange={(e) => setPoReference(e.target.value)}
                />
              </div>
            )}
          </div>
        </MotionSection>

        <MotionSection
          className="glass-card"
          style={{ display: 'flex', flexDirection: 'column', gap: 14, position: 'relative', zIndex: 2 }}
          delay={0.06}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 className="card-title">{strings.sales.lineItems}</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setAddToolOpen(true)}
              >
                <Plus size={15} />
                {strings.sales.createItem}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setLines((prev) => [...prev, makeEmptyLine()])}
              >
                <Plus size={15} />
                {strings.sales.addLine}
              </button>
            </div>
          </div>

          {toolsError && (
            <div className="alert-banner alert-error" style={{ justifyContent: 'space-between' }}>
              <span>{toolsError}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void loadToolsList()}
              >
                {strings.common.retry}
              </button>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {lines.map((line, index) => {
              const linePreview =
                (Number(line.quantity || 0) || 0) * (Number(line.unit_price || 0) || 0);
              const matchedTool = line.tool_id
                ? tools.find((t) => t.id === line.tool_id) ?? null
                : null;
              return (
                <div key={line.key} className="nested-tile form-grid">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="caption" style={{ fontWeight: 700 }}>
                      Line {index + 1}
                      {matchedTool?.sku ? ` · ${matchedTool.sku}` : ''}
                      {matchedTool?.brand ? ` · ${matchedTool.brand}` : ''}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {lines.length > 1 && (
                        <button
                          type="button"
                          className="icon-circle-btn icon-circle-btn-sm"
                          aria-label={`Remove line ${index + 1}`}
                          onClick={() =>
                            setLines((prev) => prev.filter((item) => item.key !== line.key))
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor={`line-item-${line.key}`}>
                      {strings.sales.selectItem} *
                    </label>
                    <select
                      id={`line-item-${line.key}`}
                      className="select"
                      value={line.tool_id || ''}
                      disabled={toolsLoading}
                      onChange={(e) => handleSelectItemForLine(line.key, e.target.value)}
                      required
                    >
                      <option value="">
                        {toolsLoading
                          ? strings.common.loading
                          : tools.length === 0
                            ? strings.sales.noItemsYet
                            : strings.sales.selectItemPlaceholder}
                      </option>
                      {tools.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                          {t.sku ? ` (${t.sku})` : ''} — {formatMoney(t.sell_price, currency)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-grid form-grid-3">
                    <div className="field">
                      <label className="field-label" htmlFor={`line-qty-${line.key}`}>
                        {strings.sales.qty} *
                      </label>
                      <input
                        id={`line-qty-${line.key}`}
                        type="text"
                        inputMode="decimal"
                        className="input tabular"
                        value={line.quantity}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((item) =>
                              item.key === line.key ? { ...item, quantity: e.target.value } : item
                            )
                          )
                        }
                        required
                      />
                    </div>

                    <div className="field">
                      <label className="field-label" htmlFor={`line-unit-${line.key}`}>
                        {strings.sales.unit}
                      </label>
                      <input
                        id={`line-unit-${line.key}`}
                        type="text"
                        className="input"
                        value={line.unit}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((item) =>
                              item.key === line.key ? { ...item, unit: e.target.value } : item
                            )
                          )
                        }
                      />
                    </div>

                    <div className="field">
                      <label className="field-label" htmlFor={`line-price-${line.key}`}>
                        {strings.sales.unitPrice} *
                      </label>
                      <input
                        id={`line-price-${line.key}`}
                        type="text"
                        inputMode="decimal"
                        className="input tabular"
                        value={line.unit_price}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((item) =>
                              item.key === line.key ? { ...item, unit_price: e.target.value } : item
                            )
                          )
                        }
                        required
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <span className="caption tabular">
                      {strings.sales.lineTotal}:{' '}
                      <strong style={{ color: 'var(--ink)' }}>
                        {formatMoney(linePreview, currency)}
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </MotionSection>

        <MotionSection
          className="glass-card form-grid form-grid-2"
          style={{ position: 'relative', zIndex: 1 }}
          delay={0.12}
        >
          <div className="form-grid">
            <div className="field">
              <label className="field-label" htmlFor="sale-discount">
                {strings.sales.discountAmount}
              </label>
              <input
                id="sale-discount"
                type="text"
                inputMode="decimal"
                className="input tabular"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="sale-notes">
                {strings.common.notes}
              </label>
              <textarea
                id="sale-notes"
                className="textarea"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>

          <div className="nested-tile" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p className="caption" style={{ margin: 0, fontWeight: 700 }}>
              {strings.sales.previewNotice}
            </p>
            <div className="invoice-total-row">
              <span>{strings.sales.subtotal}</span>
              <span className="tabular">{formatMoney(preview.subtotal, currency)}</span>
            </div>
            <div className="invoice-total-row">
              <span>{strings.sales.discount}</span>
              <span className="tabular">-{formatMoney(preview.discount, currency)}</span>
            </div>
            <div className="invoice-total-row">
              <span>
                {strings.sales.vat} ({vatRate}%)
              </span>
              <span className="tabular">{formatMoney(preview.vat, currency)}</span>
            </div>
            <div className="invoice-total-row is-grand">
              <span>{strings.sales.grandTotal}</span>
              <span className="tabular">{formatMoney(preview.total, currency)}</span>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
              style={{ marginTop: 8 }}
            >
              {submitting ? strings.common.saving : submitLabel}
            </button>
          </div>
        </MotionSection>
      </form>

      <CustomerFormSheet
        open={addCustOpen}
        editing={null}
        defaultTerms={settings?.payment_terms_days ?? 30}
        onClose={() => setAddCustOpen(false)}
        onSaved={(saved) => {
          setCustomers((prev) => [...prev, saved].sort((a, b) => a.name.localeCompare(b.name)));
          setSelectedCustomer(saved);
          setCustomerName(saved.name);
          setSecondDateManual(false);
          setShowCustomerOptions(false);
        }}
      />

      <ToolFormSheet
        open={addToolOpen}
        editing={null}
        title={strings.sales.createItem}
        onClose={() => setAddToolOpen(false)}
        onSaved={(saved) => {
          setTools((prev) => [...prev, saved].sort((a, b) => a.name.localeCompare(b.name)));
          setLines((prev) => {
            const emptyIdx = prev.findIndex((l) => !l.tool_id);
            if (emptyIdx !== -1) {
              return prev.map((l, idx) => (idx === emptyIdx ? applyToolToLine(l, saved) : l));
            }
            return [...prev, applyToolToLine(makeEmptyLine(), saved)];
          });
        }}
      />
    </div>
  );
}
