import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Lock, Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import {
  CURRENCIES,
  calculateVatPreview,
  convertCurrency,
  isCurrencyAvailable,
  normalizeCurrency,
  round2,
} from '../lib/currency';
import { addDaysYMD, extractErrorMessage, formatMoney } from '../lib/format';
import { getPermissions } from '../lib/permissions';
import type {
  Category,
  CurrencyCode,
  Customer,
  LineItemRecord,
  LineRpcInput,
  LineSource,
  PaymentMethod,
  Product,
  ProductSize,
  SaleType,
  UrgencyLevel,
  VatMode,
} from '../types/database';
import { CustomerFormSheet } from './CustomersPage';
import { ProductFormSheet } from './ProductsPage';
import { MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';
import { PageSettingsButton } from '../components/PageSettingsDrawer';

type DocCategory = 'quote' | 'order' | 'invoice';

interface LineDraft {
  key: string;
  source: LineSource;
  tool_id: string | null;
  size_id: string | null;
  size_label: string | null;
  itemSearch: string;
  description: string;
  quantity: string;
  unit: string;
  unit_price: string;
  orig_price: number;
  orig_currency: CurrencyCode;
  sourced_from: string;
  unit_cost: string;
}

function makeEmptyLine(docCurrency: CurrencyCode, defaultUnit = 'pcs'): LineDraft {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: 'own',
    tool_id: null,
    size_id: null,
    size_label: null,
    itemSearch: '',
    description: '',
    quantity: '1',
    unit: defaultUnit,
    unit_price: '',
    orig_price: 0,
    orig_currency: docCurrency,
    sourced_from: '',
    unit_cost: '',
  };
}

export function SaleFormPage() {
  const { kind, id } = useParams<{ kind?: string; id?: string }>();
  const { role } = useAuth();
  const perms = getPermissions(role);

  if (!perms.canCreateSale && !perms.canManageSalesDocs) {
    return <Navigate to="/sales" replace />;
  }

  const isEdit = Boolean(id);

  let docCategory: DocCategory = 'invoice';
  let initialSaleType: SaleType | null = null;

  if (kind === 'quote') {
    docCategory = 'quote';
  } else if (kind === 'order') {
    docCategory = 'order';
  } else if (kind === 'direct') {
    docCategory = 'invoice';
    initialSaleType = 'direct';
  } else if (kind === 'credit') {
    docCategory = 'invoice';
    initialSaleType = 'credit';
  } else if (kind === 'invoice' || !kind) {
    docCategory = 'invoice';
  } else {
    return <Navigate to="/sales/new" replace />;
  }

  return (
    <SaleFormInner
      key={`${docCategory}-${id || 'new'}-${initialSaleType || 'default'}`}
      docCategory={docCategory}
      initialSaleType={initialSaleType}
      editId={isEdit ? id || null : null}
    />
  );
}

function SaleFormInner({
  docCategory,
  initialSaleType,
  editId,
}: {
  docCategory: DocCategory;
  initialSaleType: SaleType | null;
  editId: string | null;
}) {
  const { settings, currencyRates, pageSettings, today } = useAuth();
  const { t, lang, localizedName } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const preselectedCustomerId = searchParams.get('customerId') || '';
  const fromInvoices = searchParams.get('from') === 'invoices';

  const isEdit = Boolean(editId);
  const defaultUnit = pageSettings.products.default_unit?.trim() || 'pcs';

  const activePageKey =
    docCategory === 'quote' ? 'quotes' : docCategory === 'order' ? 'orders' : 'invoices';

  const defaultVatMode: VatMode =
    docCategory === 'quote'
      ? pageSettings.quotes.default_vat_mode || 'none'
      : docCategory === 'order'
        ? pageSettings.orders.default_vat_mode || 'none'
        : pageSettings.invoices.default_vat_mode || 'none';

  const showUrgencySetting: boolean =
    docCategory === 'quote'
      ? pageSettings.quotes.show_urgency !== false
      : docCategory === 'order'
        ? pageSettings.orders.show_urgency !== false
        : pageSettings.invoices.show_urgency !== false;

  const defaultValidDays = pageSettings.quotes.valid_days ?? 14;
  const defaultPayMethod: PaymentMethod = pageSettings.payments.default_method || 'cash';

  const [saleType, setSaleType] = useState<SaleType>(
    () => initialSaleType || pageSettings.invoices.default_sale_type || 'credit'
  );
  const [docCurrency, setDocCurrency] = useState<CurrencyCode>('YER');
  const [vatMode, setVatMode] = useState<VatMode>(defaultVatMode);
  const [urgency, setUrgency] = useState<UrgencyLevel>('normal');

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [custSearch, setCustSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState(preselectedCustomerId);
  const [customerBalances, setCustomerBalances] = useState<Partial<Record<CurrencyCode, number>>>({});
  const [addCustOpen, setAddCustOpen] = useState(false);

  const [docDate, setDocDate] = useState(today);
  const [secondDate, setSecondDate] = useState(() =>
    docCategory === 'quote'
      ? addDaysYMD(today, defaultValidDays)
      : docCategory === 'order'
        ? ''
        : addDaysYMD(today, settings?.payment_terms_days ?? 30)
  );
  const [secondDateManual, setSecondDateManual] = useState(false);

  const [poReference, setPoReference] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(defaultPayMethod);
  const [initialPayment, setInitialPayment] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [notes, setNotes] = useState('');

  const [products, setProducts] = useState<Product[]>([]);
  const [sizesByProduct, setSizesByProduct] = useState<Record<string, ProductSize[]>>({});
  const [categories, setCategories] = useState<Category[]>([]);
  const [lines, setLines] = useState<LineDraft[]>(() => [makeEmptyLine('YER', defaultUnit)]);
  const [addProductOpen, setAddProductOpen] = useState(false);

  const [hasPayments, setHasPayments] = useState(false);
  const [initLoading, setInitLoading] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadReferenceData = useCallback(async () => {
    const sb = requireSupabase();
    const [custRes, prodRes, sizeRes, catRes] = await Promise.all([
      sb.from('customers').select('*').order('name', { ascending: true }),
      sb.from('tools').select('*').order('name', { ascending: true }).range(0, 1999),
      sb
        .from('product_sizes')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
      sb.from('categories').select('*').order('sort_order', { ascending: true }),
    ]);

    if (custRes.error) throw custRes.error;
    if (prodRes.error) throw prodRes.error;
    if (sizeRes.error) throw sizeRes.error;
    if (catRes.error) throw catRes.error;

    const allCusts = (custRes.data as Customer[]) || [];
    const activeCusts = isEdit ? allCusts : allCusts.filter((c) => c.is_active);
    setCustomers(activeCusts);

    const allProds = (prodRes.data as Product[]) || [];
    setProducts(allProds.filter((p) => p.is_active));

    const groupedSizes: Record<string, ProductSize[]> = {};
    for (const s of (sizeRes.data as ProductSize[]) || []) {
      if (!groupedSizes[s.tool_id]) groupedSizes[s.tool_id] = [];
      groupedSizes[s.tool_id].push(s);
    }
    setSizesByProduct(groupedSizes);
    setCategories((catRes.data as Category[]) || []);

    return {
      allProds,
      groupedSizes,
    };
  }, [isEdit]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      setInitLoading(true);
      setInitError(null);
      try {
        const { allProds } = await loadReferenceData();
        if (!active) return;

        if (editId) {
          const sb = requireSupabase();
          const prodMap = new Map<string, Product>(allProds.map((p) => [p.id, p]));

          if (docCategory === 'quote') {
            const [qRes, itemsRes] = await Promise.all([
              sb.from('quotes').select('*').eq('id', editId).single(),
              sb
                .from('quote_items')
                .select('*')
                .eq('quote_id', editId)
                .order('line_no', { ascending: true }),
            ]);
            if (qRes.error) throw qRes.error;
            if (itemsRes.error) throw itemsRes.error;
            if (!active) return;

            const q = qRes.data;
            const curr = normalizeCurrency(q.currency);
            setSelectedCustomerId(q.customer_id);
            setDocDate(q.quote_date);
            setSecondDate(q.valid_until || '');
            setSecondDateManual(true);
            setDocCurrency(curr);
            setVatMode((q.vat_mode as VatMode) || 'none');
            setUrgency((q.urgency as UrgencyLevel) || 'normal');
            setDiscountAmount(String(q.discount_amount ?? 0));
            setNotes(q.notes || '');

            const loadedLines = ((itemsRes.data as LineItemRecord[]) || []).map((it) => {
              const prod = it.tool_id ? prodMap.get(it.tool_id) : undefined;
              return {
                key: it.id || `${Math.random()}`,
                source: (it.source as LineSource) || (it.tool_id ? 'own' : 'sourced'),
                tool_id: it.tool_id || null,
                size_id: it.size_id || null,
                size_label: it.size_label || null,
                itemSearch: prod ? localizedName(prod) : '',
                description: it.description || '',
                quantity: String(it.quantity ?? 1),
                unit: it.unit || defaultUnit,
                unit_price: String(it.unit_price ?? 0),
                orig_price: Number(it.unit_price ?? 0),
                orig_currency: curr,
                sourced_from: it.sourced_from || '',
                unit_cost:
                  it.unit_cost !== null && it.unit_cost !== undefined ? String(it.unit_cost) : '',
              } satisfies LineDraft;
            });
            setLines(loadedLines.length > 0 ? loadedLines : [makeEmptyLine(curr, defaultUnit)]);
          } else if (docCategory === 'order') {
            const [oRes, itemsRes] = await Promise.all([
              sb.from('orders').select('*').eq('id', editId).single(),
              sb
                .from('order_items')
                .select('*')
                .eq('order_id', editId)
                .order('line_no', { ascending: true }),
            ]);
            if (oRes.error) throw oRes.error;
            if (itemsRes.error) throw itemsRes.error;
            if (!active) return;

            const o = oRes.data;
            const curr = normalizeCurrency(o.currency);
            setSelectedCustomerId(o.customer_id);
            setDocDate(o.order_date);
            setSecondDate(o.expected_date || '');
            setSecondDateManual(true);
            setPoReference(o.customer_po_reference || '');
            setDocCurrency(curr);
            setVatMode((o.vat_mode as VatMode) || 'none');
            setUrgency((o.urgency as UrgencyLevel) || 'normal');
            setDiscountAmount(String(o.discount_amount ?? 0));
            setNotes(o.notes || '');

            const loadedLines = ((itemsRes.data as LineItemRecord[]) || []).map((it) => {
              const prod = it.tool_id ? prodMap.get(it.tool_id) : undefined;
              return {
                key: it.id || `${Math.random()}`,
                source: (it.source as LineSource) || (it.tool_id ? 'own' : 'sourced'),
                tool_id: it.tool_id || null,
                size_id: it.size_id || null,
                size_label: it.size_label || null,
                itemSearch: prod ? localizedName(prod) : '',
                description: it.description || '',
                quantity: String(it.quantity ?? 1),
                unit: it.unit || defaultUnit,
                unit_price: String(it.unit_price ?? 0),
                orig_price: Number(it.unit_price ?? 0),
                orig_currency: curr,
                sourced_from: it.sourced_from || '',
                unit_cost:
                  it.unit_cost !== null && it.unit_cost !== undefined ? String(it.unit_cost) : '',
              } satisfies LineDraft;
            });
            setLines(loadedLines.length > 0 ? loadedLines : [makeEmptyLine(curr, defaultUnit)]);
          } else {
            const [invRes, itemsRes, payCountRes] = await Promise.all([
              sb.from('invoices').select('*').eq('id', editId).single(),
              sb
                .from('invoice_items')
                .select('*')
                .eq('invoice_id', editId)
                .order('line_no', { ascending: true }),
              sb
                .from('payments')
                .select('id', { count: 'exact', head: true })
                .eq('invoice_id', editId)
                .is('reversed_at', null),
            ]);
            if (invRes.error) throw invRes.error;
            if (itemsRes.error) throw itemsRes.error;
            if (!active) return;

            const inv = invRes.data;
            const curr = normalizeCurrency(inv.currency);
            setSaleType((inv.sale_type as SaleType) || 'credit');
            setSelectedCustomerId(inv.customer_id);
            setDocDate(inv.invoice_date);
            setSecondDate(inv.due_date || '');
            setSecondDateManual(true);
            setPoReference(inv.po_reference || '');
            setDocCurrency(curr);
            setVatMode((inv.vat_mode as VatMode) || 'none');
            setUrgency((inv.urgency as UrgencyLevel) || 'normal');
            setDiscountAmount(String(inv.discount_amount ?? 0));
            setNotes(inv.notes || '');
            setHasPayments(Number(inv.amount_paid ?? 0) > 0 || (payCountRes.count ?? 0) > 0);

            const loadedLines = ((itemsRes.data as LineItemRecord[]) || []).map((it) => {
              const prod = it.tool_id ? prodMap.get(it.tool_id) : undefined;
              return {
                key: it.id || `${Math.random()}`,
                source: (it.source as LineSource) || (it.tool_id ? 'own' : 'sourced'),
                tool_id: it.tool_id || null,
                size_id: it.size_id || null,
                size_label: it.size_label || null,
                itemSearch: prod ? localizedName(prod) : '',
                description: it.description || '',
                quantity: String(it.quantity ?? 1),
                unit: it.unit || defaultUnit,
                unit_price: String(it.unit_price ?? 0),
                orig_price: Number(it.unit_price ?? 0),
                orig_currency: curr,
                sourced_from: it.sourced_from || '',
                unit_cost:
                  it.unit_cost !== null && it.unit_cost !== undefined ? String(it.unit_cost) : '',
              } satisfies LineDraft;
            });
            setLines(loadedLines.length > 0 ? loadedLines : [makeEmptyLine(curr, defaultUnit)]);
          }
        }
      } catch (err) {
        if (!active) return;
        setInitError(extractErrorMessage(err));
      } finally {
        if (active) setInitLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [editId, docCategory, loadReferenceData, defaultUnit, localizedName]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  );

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) => {
      const text = [c.name, c.name_ar, c.company_name, c.phone, c.whatsapp]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return text.includes(q);
    });
  }, [customers, custSearch]);

  useEffect(() => {
    if (secondDateManual || isEdit) return;
    if (docCategory === 'quote') {
      setSecondDate(addDaysYMD(docDate, defaultValidDays));
    } else if (docCategory === 'invoice' && saleType === 'credit') {
      const terms = selectedCustomer?.payment_terms_days ?? settings?.payment_terms_days ?? 30;
      setSecondDate(addDaysYMD(docDate, terms));
    }
  }, [
    docCategory,
    saleType,
    selectedCustomer,
    docDate,
    settings?.payment_terms_days,
    defaultValidDays,
    secondDateManual,
    isEdit,
  ]);

  // Load customer open balances per currency (never add mixed currencies)
  useEffect(() => {
    if (!selectedCustomerId || docCategory !== 'invoice' || saleType !== 'credit') {
      setCustomerBalances({});
      return;
    }
    let active = true;
    const sb = requireSupabase();
    sb.from('invoices')
      .select('currency, total, amount_paid')
      .eq('customer_id', selectedCustomerId)
      .in('status', ['unpaid', 'partial'])
      .then(({ data }) => {
        if (!active) return;
        const grouped: Partial<Record<CurrencyCode, number>> = {};
        for (const row of data || []) {
          const code = normalizeCurrency(row.currency as string | null);
          const due = Math.max(0, Number(row.total || 0) - Number(row.amount_paid || 0));
          if (due > 0) grouped[code] = round2((grouped[code] ?? 0) + due);
        }
        setCustomerBalances(grouped);
      });
    return () => {
      active = false;
    };
  }, [selectedCustomerId, docCategory, saleType]);

  const handleCurrencySwitch = (nextCurrency: CurrencyCode) => {
    if (hasPayments) return;
    if (!isCurrencyAvailable(nextCurrency, currencyRates)) return;
    setDocCurrency(nextCurrency);
    setLines((prev) =>
      prev.map((line) => {
        if (!line.unit_price.trim() && line.orig_price === 0) {
          return line;
        }
        const converted = convertCurrency(
          line.orig_price,
          line.orig_currency,
          nextCurrency,
          currencyRates
        );
        if (converted === null) return line;
        return {
          ...line,
          unit_price: String(converted),
        };
      })
    );
  };

  const applyProductSelection = (lineKey: string, product: Product | null) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.key !== lineKey) return line;
        if (!product) {
          return {
            ...line,
            tool_id: null,
            size_id: null,
            size_label: null,
            description: '',
            unit: defaultUnit,
            unit_price: '',
            orig_price: 0,
            orig_currency: docCurrency,
          };
        }
        const prodSizes = sizesByProduct[product.id] || [];
        const pCurr = normalizeCurrency(product.price_currency || 'YER');
        const pRateAvailable = isCurrencyAvailable(pCurr, currencyRates);
        const rawPrice = Number(product.sell_price ?? 0);
        const converted = pRateAvailable
          ? convertCurrency(rawPrice, pCurr, docCurrency, currencyRates) ?? rawPrice
          : rawPrice;
        const displayTitle = localizedName(product);

        return {
          ...line,
          source: 'own',
          tool_id: product.id,
          size_id: null,
          size_label: null,
          description: prodSizes.length === 0 ? displayTitle : displayTitle,
          unit: product.unit || defaultUnit,
          orig_price: rawPrice,
          orig_currency: pRateAvailable ? pCurr : docCurrency,
          unit_price: String(converted),
          quantity: Number(line.quantity) > 0 ? line.quantity : '1',
        };
      })
    );
  };

  const applySizeSelection = (lineKey: string, sizeId: string) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.key !== lineKey || !line.tool_id) return line;
        const product = products.find((p) => p.id === line.tool_id);
        if (!product) return line;
        const pCurr = normalizeCurrency(product.price_currency || 'YER');
        const pRateAvailable = isCurrencyAvailable(pCurr, currencyRates);
        const prodName = localizedName(product);

        if (!sizeId) {
          const rawPrice = Number(product.sell_price ?? 0);
          const converted = pRateAvailable
            ? convertCurrency(rawPrice, pCurr, docCurrency, currencyRates) ?? rawPrice
            : rawPrice;
          return {
            ...line,
            size_id: null,
            size_label: null,
            description: prodName,
            orig_price: rawPrice,
            orig_currency: pRateAvailable ? pCurr : docCurrency,
            unit_price: String(converted),
          };
        }

        const sz = (sizesByProduct[line.tool_id] || []).find((s) => s.id === sizeId);
        if (!sz) return line;
        const rawPrice = Number(sz.sell_price ?? product.sell_price ?? 0);
        const converted = pRateAvailable
          ? convertCurrency(rawPrice, pCurr, docCurrency, currencyRates) ?? rawPrice
          : rawPrice;
        return {
          ...line,
          size_id: sz.id,
          size_label: sz.label,
          description: `${prodName} — ${sz.label}`,
          orig_price: rawPrice,
          orig_currency: pRateAvailable ? pCurr : docCurrency,
          unit_price: String(converted),
        };
      })
    );
  };

  const vatRate = Number(settings?.vat_rate ?? 0);
  const preview = useMemo(() => {
    const sub = lines.reduce((sum, l) => {
      const q = Number(l.quantity || 0);
      const p = Number(l.unit_price || 0);
      if (!Number.isFinite(q) || !Number.isFinite(p)) return sum;
      return sum + round2(q * p);
    }, 0);
    const disc = Math.max(0, Number(discountAmount || 0) || 0);
    return calculateVatPreview(sub, disc, vatRate, vatMode);
  }, [lines, discountAmount, vatRate, vatMode]);

  const creditLimit = Number(selectedCustomer?.credit_limit || 0);
  const currentYerExposure = useMemo(() => {
    return CURRENCIES.reduce((sum, code) => {
      const amt = customerBalances[code] ?? 0;
      if (amt <= 0) return sum;
      const conv = convertCurrency(amt, code, 'YER', currencyRates);
      return conv !== null ? sum + conv : sum;
    }, 0);
  }, [customerBalances, currencyRates]);

  const docTotalInYer = convertCurrency(preview.total, docCurrency, 'YER', currencyRates) ?? 0;
  const projectedYerExposure = round2(currentYerExposure + docTotalInYer);
  const exceedsCreditLimit = Boolean(
    docCategory === 'invoice' &&
      saleType === 'credit' &&
      selectedCustomer &&
      creditLimit > 0 &&
      projectedYerExposure > creditLimit
  );

  const pageTitle = isEdit
    ? docCategory === 'quote'
      ? t.sales.editQuoteTitle
      : docCategory === 'order'
        ? t.sales.editOrderTitle
        : t.sales.editInvoiceTitle
    : docCategory === 'quote'
      ? t.sales.kindQuote
      : docCategory === 'order'
        ? t.sales.kindOrder
        : t.sales.newSaleTitle;

  const backTo = isEdit
    ? docCategory === 'quote'
      ? `/sales/quote/${editId}`
      : docCategory === 'order'
        ? `/sales/order/${editId}`
        : `/invoices/${editId}`
    : docCategory === 'quote'
      ? '/sales?tab=quotes'
      : docCategory === 'order'
        ? '/sales?tab=orders'
        : fromInvoices
          ? '/invoices'
          : '/sales';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    setFormError(null);

    if (!selectedCustomerId) {
      setFormError(t.sales.errSelectCustomer);
      return;
    }

    if (!isCurrencyAvailable(docCurrency, currencyRates)) {
      setFormError(t.sales.errValidRate);
      return;
    }

    if (lines.length === 0) {
      setFormError(t.sales.errAtLeastOneLine);
      return;
    }

    const parsedItems: LineRpcInput[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const l = lines[i];
      const desc = l.description.trim();
      const qty = Number(l.quantity);
      const price = Number(l.unit_price);
      if (l.source === 'own' && !l.tool_id) {
        setFormError(`${i + 1}: ${t.sales.errAtLeastOneLine}`);
        return;
      }
      if (!desc || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
        setFormError(`${i + 1}: ${t.sales.errAtLeastOneLine}`);
        return;
      }
      const parsedCost =
        l.source === 'sourced' && l.unit_cost.trim() !== '' ? Number(l.unit_cost) : null;
      if (parsedCost !== null && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
        setFormError(`${i + 1}: ${t.sales.unitCost}`);
        return;
      }

      parsedItems.push({
        tool_id: l.source === 'own' ? l.tool_id : null,
        size_id: l.source === 'own' ? l.size_id : null,
        size_label: l.source === 'own' ? l.size_label : null,
        description: desc,
        quantity: qty,
        unit: l.unit.trim() || undefined,
        unit_price: round2(price),
        source: l.source,
        sourced_from: l.source === 'sourced' ? l.sourced_from.trim() || undefined : undefined,
        unit_cost: parsedCost,
      });
    }

    const discount = Number(discountAmount || 0);
    if (!Number.isFinite(discount) || discount < 0 || discount > preview.subtotal) {
      setFormError(t.sales.discountAmount);
      return;
    }

    const initPayVal =
      !isEdit && docCategory === 'invoice' && saleType === 'credit' && initialPayment.trim() !== ''
        ? Number(initialPayment)
        : null;
    if (initPayVal !== null && (!Number.isFinite(initPayVal) || initPayVal < 0)) {
      setFormError(t.sales.paidNow);
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const sb = requireSupabase();
      if (docCategory === 'quote') {
        const { data: savedId, error } = await sb.rpc('save_quote', {
          p: {
            ...(editId ? { id: editId } : {}),
            customer_id: selectedCustomerId,
            date: docDate || today,
            valid_until: secondDate || null,
            currency: docCurrency,
            vat_mode: vatMode,
            urgency,
            discount_amount: round2(discount),
            notes: notes.trim() || null,
            items: parsedItems,
          },
        });
        if (error) throw error;
        showToast(t.common.saved, 'success');
        navigate(`/sales/quote/${savedId}`);
      } else if (docCategory === 'order') {
        const { data: savedId, error } = await sb.rpc('save_order', {
          p: {
            ...(editId ? { id: editId } : {}),
            customer_id: selectedCustomerId,
            date: docDate || today,
            expected_date: secondDate || null,
            currency: docCurrency,
            vat_mode: vatMode,
            urgency,
            discount_amount: round2(discount),
            customer_po: poReference.trim() || null,
            notes: notes.trim() || null,
            items: parsedItems,
          },
        });
        if (error) throw error;
        showToast(t.common.saved, 'success');
        navigate(`/sales/order/${savedId}`);
      } else {
        const { data: savedId, error } = await sb.rpc('save_invoice', {
          p: {
            ...(editId ? { id: editId } : {}),
            customer_id: selectedCustomerId,
            date: docDate || today,
            due_date: saleType === 'credit' ? secondDate || docDate : docDate,
            currency: docCurrency,
            vat_mode: vatMode,
            urgency,
            discount_amount: round2(discount),
            po_reference: poReference.trim() || null,
            notes: notes.trim() || null,
            sale_type: saleType,
            payment_method:
              saleType === 'direct' || (initPayVal !== null && initPayVal > 0)
                ? paymentMethod
                : null,
            ...(initPayVal !== null && initPayVal > 0 ? { initial_payment: round2(initPayVal) } : {}),
            items: parsedItems,
          },
        });
        if (error) throw error;
        showToast(t.common.saved, 'success');
        navigate(`/invoices/${savedId}`);
      }
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  if (initLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="skeleton" style={{ height: 48, width: 240 }} />
        <div className="skeleton" style={{ height: 220 }} />
        <div className="skeleton" style={{ height: 260 }} />
      </div>
    );
  }

  if (initError) {
    return (
      <div className="glass-card state-box">
        <p style={{ margin: 0, fontWeight: 700 }}>{initError}</p>
        <Link to={backTo} className="btn btn-secondary">
          <ArrowLeft size={16} className="rtl-flip" />
          {t.common.back}
        </Link>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Link to={backTo} className="icon-circle-btn" aria-label={t.common.back}>
            <ArrowLeft size={18} className="rtl-flip" />
          </Link>
          <h1 className="page-title">{pageTitle}</h1>
        </div>

        <div className="filter-row">
          <PageSettingsButton page={activePageKey} />
          {docCategory === 'invoice' && (
            <SlidingSegmented activeKey={saleType} role="group" aria-label={t.sales.saleType}>
              <button
                type="button"
                className={`segmented-btn ${saleType === 'direct' ? 'is-active' : ''}`}
                disabled={isEdit && hasPayments}
                onClick={() => {
                  setSaleType('direct');
                  setSecondDateManual(false);
                }}
              >
                {t.sales.kindDirect}
              </button>
              <button
                type="button"
                className={`segmented-btn ${saleType === 'credit' ? 'is-active' : ''}`}
                disabled={isEdit && hasPayments}
                onClick={() => {
                  setSaleType('credit');
                  setSecondDateManual(false);
                }}
              >
                {t.sales.kindCredit}
              </button>
            </SlidingSegmented>
          )}
        </div>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {formError && (
          <div className="alert-banner alert-error" role="alert">
            {formError}
          </div>
        )}

        {hasPayments && (
          <div className="alert-banner alert-info" role="status">
            <Lock size={16} style={{ flexShrink: 0 }} />
            <span>{t.sales.currencyLockedHint}</span>
          </div>
        )}

        {docCategory === 'invoice' && saleType === 'credit' && selectedCustomer && (
          <div className="alert-banner alert-info" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <span>
              {t.sales.currentBalanceInfo}:{' '}
              {CURRENCIES.filter((c) => (customerBalances[c] ?? 0) > 0).length === 0 ? (
                <strong className="tabular-nums">{formatMoney(0, 'YER', lang)}</strong>
              ) : (
                <strong className="tabular-nums">
                  {CURRENCIES.filter((c) => (customerBalances[c] ?? 0) > 0)
                    .map((c) => formatMoney(customerBalances[c], c, lang))
                    .join(' | ')}
                </strong>
              )}
            </span>
            <span>
              {t.sales.creditLimitInfo}:{' '}
              <strong className="tabular-nums">
                {creditLimit > 0 ? formatMoney(creditLimit, 'YER', lang) : t.common.notSet}
              </strong>
            </span>
          </div>
        )}

        {exceedsCreditLimit && (
          <div className="alert-banner alert-warning" role="status">
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>{t.sales.creditWarningTitle}:</strong> {t.sales.creditWarningBody} (
              <span className="tabular-nums">
                {formatMoney(projectedYerExposure, 'YER', lang)} / {formatMoney(creditLimit, 'YER', lang)}
              </span>
              )
            </div>
          </div>
        )}

        {/* Header Card: Customer, Currency, Dates, VAT Mode, Urgency */}
        <MotionSection className="glass-card form-grid" delay={0}>
          <div className="form-grid form-grid-2">
            {/* Customer Search + Picker */}
            <div className="field">
              <div className="row-between">
                <label className="field-label" htmlFor="sale-cust-select">
                  {t.sales.customer} *
                </label>
                {!hasPayments && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setAddCustOpen(true)}
                  >
                    <Plus size={14} />
                    {t.sales.addNewCustomer}
                  </button>
                )}
              </div>

              {!hasPayments && (
                <div className="search-box" style={{ maxWidth: 'none' }}>
                  <Search size={15} className="search-box-icon" />
                  <input
                    type="search"
                    className="input"
                    style={{ minHeight: 38, fontSize: 13 }}
                    placeholder={t.sales.searchCustomer}
                    value={custSearch}
                    onChange={(e) => setCustSearch(e.target.value)}
                  />
                </div>
              )}

              <select
                id="sale-cust-select"
                className="select"
                value={selectedCustomerId}
                disabled={hasPayments}
                onChange={(e) => {
                  setSelectedCustomerId(e.target.value);
                  setSecondDateManual(false);
                }}
                required
              >
                <option value="">{t.sales.selectCustomer}</option>
                {filteredCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {localizedName(c)}
                    {c.company_name && c.company_name !== c.name ? ` — ${c.company_name}` : ''}
                    {c.city ? ` (${c.city})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Currency & VAT Mode */}
            <div className="form-grid" style={{ gap: 12 }}>
              <div className="field">
                <label className="field-label">{t.common.currency}</label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {CURRENCIES.map((code) => {
                    const available = isCurrencyAvailable(code, currencyRates);
                    const active = docCurrency === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        disabled={hasPayments || !available}
                        onClick={() => handleCurrencySwitch(code)}
                        className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ flex: '1 1 90px' }}
                        title={!available ? t.common.setRateInSettings : undefined}
                      >
                        {t.currencies[code]}
                        {!available ? ` (${t.common.setRateInSettings})` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="form-grid form-grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="sale-vat-mode">
                    {t.vatModes.label}
                  </label>
                  <select
                    id="sale-vat-mode"
                    className="select"
                    value={vatMode}
                    onChange={(e) => setVatMode(e.target.value as VatMode)}
                  >
                    <option value="none">{t.vatModes.none}</option>
                    <option value="exclusive">{t.vatModes.exclusive}</option>
                    <option value="inclusive">{t.vatModes.inclusive}</option>
                  </select>
                </div>

                {(showUrgencySetting || urgency !== 'normal') && (
                  <div className="field">
                    <label className="field-label" htmlFor="sale-urgency">
                      {t.urgency.label}
                    </label>
                    <select
                      id="sale-urgency"
                      className="select"
                      value={urgency}
                      onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
                    >
                      <option value="normal">{t.urgency.normal}</option>
                      <option value="urgent">{t.urgency.urgent}</option>
                      <option value="very_urgent">{t.urgency.very_urgent}</option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="form-grid form-grid-3">
            <div className="field">
              <label className="field-label" htmlFor="sale-doc-date">
                {docCategory === 'quote'
                  ? t.sales.quoteDate
                  : docCategory === 'order'
                    ? t.sales.orderDate
                    : t.sales.invoiceDate}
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

            {docCategory === 'quote' && (
              <div className="field">
                <label className="field-label" htmlFor="sale-valid-until">
                  {t.sales.validUntil}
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

            {docCategory === 'order' && (
              <div className="field">
                <label className="field-label" htmlFor="sale-expected-date">
                  {t.sales.expectedDate}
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

            {docCategory === 'invoice' && saleType === 'credit' && (
              <div className="field">
                <label className="field-label" htmlFor="sale-due-date">
                  {t.sales.dueDate}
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

            {docCategory === 'invoice' && (saleType === 'direct' || (!isEdit && Number(initialPayment) > 0)) && (
              <div className="field">
                <label className="field-label" htmlFor="sale-pay-method">
                  {t.sales.paymentMethod}
                </label>
                <select
                  id="sale-pay-method"
                  className="select"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                >
                  <option value="cash">{t.paymentMethods.cash}</option>
                  <option value="bank_transfer">{t.paymentMethods.bank_transfer}</option>
                  <option value="cheque">{t.paymentMethods.cheque}</option>
                  <option value="card">{t.paymentMethods.card}</option>
                  <option value="other">{t.paymentMethods.other}</option>
                </select>
              </div>
            )}

            {docCategory !== 'quote' && (
              <div className="field">
                <label className="field-label" htmlFor="sale-po">
                  {t.sales.poReference}
                </label>
                <input
                  id="sale-po"
                  type="text"
                  dir="ltr"
                  className="input"
                  value={poReference}
                  onChange={(e) => setPoReference(e.target.value)}
                />
              </div>
            )}
          </div>
        </MotionSection>

        {/* Line Items Card */}
        <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} delay={0.06}>
          <div className="row-between">
            <h2 className="card-title">{t.sales.lineItems}</h2>
            <div className="filter-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setAddProductOpen(true)}
              >
                <Plus size={15} />
                {t.sales.createItem}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setLines((prev) => [...prev, makeEmptyLine(docCurrency, defaultUnit)])}
              >
                <Plus size={15} />
                {t.sales.addLine}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {lines.map((line, index) => {
              const linePreview = round2(
                (Number(line.quantity || 0) || 0) * (Number(line.unit_price || 0) || 0)
              );
              const matchedProd = line.tool_id
                ? products.find((p) => p.id === line.tool_id) ?? null
                : null;
              const availableSizes = line.tool_id ? sizesByProduct[line.tool_id] || [] : [];
              const qProd = line.itemSearch.trim().toLowerCase();
              const filteredProds = qProd
                ? products.filter((p) =>
                    [p.name, p.name_ar, p.sku, p.brand]
                      .filter(Boolean)
                      .join(' ')
                      .toLowerCase()
                      .includes(qProd)
                  )
                : products;

              return (
                <div key={line.key} className="nested-tile form-grid">
                  <div className="row-between">
                    <div className="filter-row">
                      <span className="caption" style={{ fontWeight: 700 }}>
                        #{index + 1}
                        {matchedProd?.sku ? ` · ` : ''}
                        {matchedProd?.sku ? <bdi dir="ltr">{matchedProd.sku}</bdi> : null}
                      </span>

                      <SlidingSegmented activeKey={line.source} role="group" aria-label={t.sales.selectItem}>
                        <button
                          type="button"
                          className={`segmented-btn ${line.source === 'own' ? 'is-active' : ''}`}
                          onClick={() =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.key === line.key ? { ...item, source: 'own' } : item
                              )
                            )
                          }
                        >
                          {t.sales.sourceOwn}
                        </button>
                        <button
                          type="button"
                          className={`segmented-btn ${line.source === 'sourced' ? 'is-active' : ''}`}
                          onClick={() =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.key === line.key
                                  ? {
                                      ...item,
                                      source: 'sourced',
                                      tool_id: null,
                                      size_id: null,
                                      size_label: null,
                                    }
                                  : item
                              )
                            )
                          }
                        >
                          {t.sales.sourceSourced}
                        </button>
                      </SlidingSegmented>
                    </div>

                    {lines.length > 1 && (
                      <button
                        type="button"
                        className="btn-trash-subtle"
                        aria-label={t.common.delete}
                        onClick={() =>
                          setLines((prev) => prev.filter((item) => item.key !== line.key))
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>

                  {line.source === 'own' ? (
                    <div className="form-grid form-grid-2">
                      <div className="field">
                        <label className="field-label" htmlFor={`line-item-${line.key}`}>
                          {t.sales.selectItem} *
                        </label>
                        <div className="search-box" style={{ maxWidth: 'none' }}>
                          <Search size={14} className="search-box-icon" />
                          <input
                            type="search"
                            className="input"
                            style={{ minHeight: 36, fontSize: 13 }}
                            placeholder={t.sales.selectItemPlaceholder}
                            value={line.itemSearch}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((it) =>
                                  it.key === line.key ? { ...it, itemSearch: e.target.value } : it
                                )
                              )
                            }
                          />
                        </div>
                        <select
                          id={`line-item-${line.key}`}
                          className="select"
                          value={line.tool_id || ''}
                          onChange={(e) => {
                            const p = products.find((x) => x.id === e.target.value) || null;
                            applyProductSelection(line.key, p);
                          }}
                          required
                        >
                          <option value="">
                            {products.length === 0 ? t.sales.noItemsYet : t.sales.selectItemPlaceholder}
                          </option>
                          {filteredProds.map((p) => {
                            const pCurr = normalizeCurrency(p.price_currency || 'YER');
                            return (
                              <option key={p.id} value={p.id}>
                                {localizedName(p)}
                                {p.sku ? ` (${p.sku})` : ''} — {formatMoney(p.sell_price, pCurr, lang)}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div className="form-grid" style={{ gap: 10 }}>
                        {availableSizes.length > 0 && (
                          <div className="field">
                            <label className="field-label" htmlFor={`line-size-${line.key}`}>
                              {t.sales.selectSize}
                            </label>
                            <select
                              id={`line-size-${line.key}`}
                              className="select"
                              value={line.size_id || ''}
                              onChange={(e) => applySizeSelection(line.key, e.target.value)}
                            >
                              <option value="">{t.sales.noSize}</option>
                              {availableSizes.map((sz) => (
                                <option key={sz.id} value={sz.id}>
                                  {sz.label} —{' '}
                                  {formatMoney(
                                    sz.sell_price,
                                    normalizeCurrency(matchedProd?.price_currency || 'YER'),
                                    lang
                                  )}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className="field">
                          <label className="field-label" htmlFor={`line-desc-${line.key}`}>
                            {t.sales.description} *
                          </label>
                          <input
                            id={`line-desc-${line.key}`}
                            type="text"
                            className="input"
                            placeholder={t.sales.descriptionPlaceholder}
                            value={line.description}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((item) =>
                                  item.key === line.key
                                    ? { ...item, description: e.target.value }
                                    : item
                                )
                              )
                            }
                            required
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="form-grid form-grid-3">
                      <div className="field">
                        <label className="field-label" htmlFor={`line-desc-s-${line.key}`}>
                          {t.sales.description} *
                        </label>
                        <input
                          id={`line-desc-s-${line.key}`}
                          type="text"
                          className="input"
                          placeholder={t.sales.descriptionPlaceholder}
                          value={line.description}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.key === line.key ? { ...item, description: e.target.value } : item
                              )
                            )
                          }
                          required
                        />
                      </div>

                      <div className="field">
                        <label className="field-label" htmlFor={`line-shop-${line.key}`}>
                          {t.sales.sourcedFrom}
                        </label>
                        <input
                          id={`line-shop-${line.key}`}
                          type="text"
                          className="input"
                          placeholder={t.sales.sourcedFromPlaceholder}
                          value={line.sourced_from}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.key === line.key ? { ...item, sourced_from: e.target.value } : item
                              )
                            )
                          }
                        />
                      </div>

                      <div className="field">
                        <label className="field-label" htmlFor={`line-cost-${line.key}`}>
                          {t.sales.unitCost} ({docCurrency})
                        </label>
                        <input
                          id={`line-cost-${line.key}`}
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          className="input tabular-nums"
                          value={line.unit_cost}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((item) =>
                                item.key === line.key ? { ...item, unit_cost: e.target.value } : item
                              )
                            )
                          }
                        />
                      </div>
                    </div>
                  )}

                  <div className="form-grid form-grid-3">
                    <div className="field">
                      <label className="field-label" htmlFor={`line-qty-${line.key}`}>
                        {t.sales.qty} *
                      </label>
                      <input
                        id={`line-qty-${line.key}`}
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        className="input tabular-nums"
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
                        {t.sales.unit}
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
                        {t.sales.unitPrice} ({docCurrency}) *
                      </label>
                      <input
                        id={`line-price-${line.key}`}
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        className="input tabular-nums"
                        value={line.unit_price}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const num = Number(raw);
                          setLines((prev) =>
                            prev.map((item) =>
                              item.key === line.key
                                ? {
                                    ...item,
                                    unit_price: raw,
                                    orig_price: Number.isFinite(num) ? num : 0,
                                    orig_currency: docCurrency,
                                  }
                                : item
                            )
                          );
                        }}
                        required
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <span className="caption tabular-nums">
                      {t.sales.lineTotal}:{' '}
                      <strong style={{ color: 'var(--ink)' }}>
                        {formatMoney(linePreview, docCurrency, lang)}
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </MotionSection>

        {/* Summary & Notes Card */}
        <MotionSection className="glass-card form-grid form-grid-2" delay={0.12}>
          <div className="form-grid">
            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="sale-discount">
                  {t.sales.discountAmount} ({docCurrency})
                </label>
                <input
                  id="sale-discount"
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  className="input tabular-nums"
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                />
              </div>

              {!isEdit && docCategory === 'invoice' && saleType === 'credit' && (
                <div className="field">
                  <label className="field-label" htmlFor="sale-paid-now">
                    {t.sales.paidNow} ({docCurrency})
                  </label>
                  <input
                    id="sale-paid-now"
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    className="input tabular-nums"
                    placeholder={t.common.optional}
                    value={initialPayment}
                    onChange={(e) => setInitialPayment(e.target.value)}
                  />
                  <span className="caption">{t.sales.paidNowHint}</span>
                </div>
              )}
            </div>

            <div className="field">
              <label className="field-label" htmlFor="sale-notes">
                {t.common.notes}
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
              {t.sales.previewNotice}
            </p>
            <div className="invoice-total-row">
              <span>{t.sales.subtotal}</span>
              <span className="tabular-nums">{formatMoney(preview.subtotal, docCurrency, lang)}</span>
            </div>
            {preview.discount > 0 && (
              <div className="invoice-total-row">
                <span>{t.sales.discount}</span>
                <span className="tabular-nums">-{formatMoney(preview.discount, docCurrency, lang)}</span>
              </div>
            )}
            {vatMode !== 'none' && vatRate > 0 && (
              <div className="invoice-total-row">
                <span>
                  {t.sales.vat} ({vatRate}%{vatMode === 'inclusive' ? ` ${t.vatModes.includedShort}` : ''})
                </span>
                <span className="tabular-nums">{formatMoney(preview.vat, docCurrency, lang)}</span>
              </div>
            )}
            <div className="invoice-total-row is-grand">
              <span>{t.sales.grandTotal}</span>
              <span className="tabular-nums">{formatMoney(preview.total, docCurrency, lang)}</span>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
              style={{ marginTop: 8 }}
            >
              {submitting ? t.common.saving : t.common.save}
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
          setSelectedCustomerId(saved.id);
          setSecondDateManual(false);
        }}
      />

      <ProductFormSheet
        open={addProductOpen}
        editing={null}
        title={t.sales.createItem}
        categories={categories}
        existingSizes={[]}
        onClose={() => setAddProductOpen(false)}
        onSaved={async (saved) => {
          await loadReferenceData();
          setLines((prev) => {
            const pCurr = normalizeCurrency(saved.price_currency || 'YER');
            const pRateAvailable = isCurrencyAvailable(pCurr, currencyRates);
            const rawPrice = Number(saved.sell_price ?? 0);
            const converted = pRateAvailable
              ? convertCurrency(rawPrice, pCurr, docCurrency, currencyRates) ?? rawPrice
              : rawPrice;
            const emptyIdx = prev.findIndex((l) => l.source === 'own' && !l.tool_id);
            const fill = (base: LineDraft): LineDraft => ({
              ...base,
              source: 'own',
              tool_id: saved.id,
              size_id: null,
              size_label: null,
              description: localizedName(saved),
              unit: saved.unit || defaultUnit,
              orig_price: rawPrice,
              orig_currency: pRateAvailable ? pCurr : docCurrency,
              unit_price: String(converted),
              quantity: Number(base.quantity) > 0 ? base.quantity : '1',
            });
            if (emptyIdx !== -1) {
              return prev.map((l, idx) => (idx === emptyIdx ? fill(l) : l));
            }
            return [...prev, fill(makeEmptyLine(docCurrency, defaultUnit))];
          });
        }}
      />
    </div>
  );
}
