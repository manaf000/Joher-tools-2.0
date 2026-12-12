import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { extractErrorMessage, getTodayInTimezone } from '../lib/format';
import type {
  CurrencyCode,
  CurrencyRate,
  PageSettingsKey,
  PageSettingsMap,
  RoleRow,
  Settings,
  UserRole,
} from '../types/database';

const DEFAULT_PAGE_SETTINGS: PageSettingsMap = {
  products: { show_cost: true, show_sizes: true, default_unit: 'pcs' },
  customers: { show_credit_limit: true },
  quotes: { default_vat_mode: 'none', valid_days: 14, show_urgency: true },
  orders: { default_vat_mode: 'none', show_urgency: true },
  invoices: {
    default_vat_mode: 'none',
    default_sale_type: 'credit',
    show_urgency: true,
    footer_en: '',
    footer_ar: '',
  },
  payments: { default_method: 'bank_transfer' },
  expenses: { default_period: 'month' },
  reports: { default_period: 'today' },
};

const EMPTY_RATES: Record<CurrencyCode, number | null> = {
  YER: 1,
  USD: null,
  SAR: null,
};

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  role: UserRole | null;
  roleRow: RoleRow | null;
  settings: Settings | null;
  currencyRates: Record<CurrencyCode, number | null>;
  pageSettings: PageSettingsMap;
  currency: string;
  timezone: string;
  today: string;
  loading: boolean;
  contextLoading: boolean;
  contextError: string | null;
  passwordRecovery: boolean;
  clearPasswordRecovery: () => void;
  retryContext: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  refreshCurrencyRates: () => Promise<void>;
  refreshPageSettings: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const VALID_ROLES: UserRole[] = ['owner', 'manager', 'accountant', 'staff'];

function parseRates(rows: CurrencyRate[] | null | undefined): Record<CurrencyCode, number | null> {
  const next: Record<CurrencyCode, number | null> = { ...EMPTY_RATES };
  for (const r of rows || []) {
    const code = (r.code || '').toUpperCase();
    if (code === 'USD' || code === 'SAR') {
      next[code] = r.rate !== null && r.rate !== undefined ? Number(r.rate) : null;
    } else if (code === 'YER') {
      next.YER = 1;
    }
  }
  return next;
}

function parsePageSettings(
  rows: { page: string; settings: Record<string, unknown> | null }[] | null | undefined
): PageSettingsMap {
  const next: PageSettingsMap = {
    products: { ...DEFAULT_PAGE_SETTINGS.products },
    customers: { ...DEFAULT_PAGE_SETTINGS.customers },
    quotes: { ...DEFAULT_PAGE_SETTINGS.quotes },
    orders: { ...DEFAULT_PAGE_SETTINGS.orders },
    invoices: { ...DEFAULT_PAGE_SETTINGS.invoices },
    payments: { ...DEFAULT_PAGE_SETTINGS.payments },
    expenses: { ...DEFAULT_PAGE_SETTINGS.expenses },
    reports: { ...DEFAULT_PAGE_SETTINGS.reports },
  };
  for (const row of rows || []) {
    const key = row.page as PageSettingsKey;
    if (key in next && row.settings && typeof row.settings === 'object') {
      next[key] = { ...(next[key] as Record<string, unknown>), ...row.settings } as never;
    }
  }
  return next;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [role, setRole] = useState<UserRole | null>(null);
  const [roleRow, setRoleRow] = useState<RoleRow | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [currencyRates, setCurrencyRates] = useState<Record<CurrencyCode, number | null>>(EMPTY_RATES);
  const [pageSettings, setPageSettings] = useState<PageSettingsMap>(DEFAULT_PAGE_SETTINGS);
  const [contextLoading, setContextLoading] = useState<boolean>(false);
  const [contextError, setContextError] = useState<string | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.location.hash.includes('type=recovery') ||
      new URLSearchParams(window.location.search).get('type') === 'recovery'
    );
  });
  const loadSeqRef = useRef(0);

  const loadUserContext = useCallback(async (activeSession: Session | null) => {
    const seq = ++loadSeqRef.current;
    if (!activeSession || !supabase) {
      setRole(null);
      setRoleRow(null);
      setSettings(null);
      setCurrencyRates(EMPTY_RATES);
      setPageSettings(DEFAULT_PAGE_SETTINGS);
      setContextError(null);
      setContextLoading(false);
      return;
    }

    setContextLoading(true);
    setContextError(null);

    try {
      const [roleRpcRes, ownRoleRes, settingsRes, ratesRes, pageRes] = await Promise.all([
        supabase.rpc('my_role'),
        supabase
          .from('user_roles')
          .select('user_id, role, full_name, created_at')
          .eq('user_id', activeSession.user.id)
          .maybeSingle(),
        supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
        supabase.from('currency_rates').select('code, rate, updated_at'),
        supabase.from('page_settings').select('page, settings'),
      ]);

      if (seq !== loadSeqRef.current) return;

      if (roleRpcRes.error) {
        throw roleRpcRes.error;
      }

      const rawRole = roleRpcRes.data as string | null;
      const parsedRole =
        rawRole && VALID_ROLES.includes(rawRole as UserRole) ? (rawRole as UserRole) : null;

      setRole(parsedRole);
      setRoleRow((ownRoleRes.data as RoleRow | null) ?? null);

      if (settingsRes.error && parsedRole !== null) {
        throw settingsRes.error;
      }
      setSettings((settingsRes.data as Settings | null) ?? null);

      if (!ratesRes.error) {
        setCurrencyRates(parseRates(ratesRes.data as CurrencyRate[]));
      }
      if (!pageRes.error) {
        setPageSettings(
          parsePageSettings(
            pageRes.data as { page: string; settings: Record<string, unknown> | null }[]
          )
        );
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setContextError(extractErrorMessage(err));
    } finally {
      if (seq === loadSeqRef.current) {
        setContextLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (error) {
          setContextError(extractErrorMessage(error));
        }
        setSession(data.session ?? null);
        setLoading(false);
        void loadUserContext(data.session ?? null);
      })
      .catch((err) => {
        if (!mounted) return;
        setContextError(extractErrorMessage(err));
        setLoading(false);
      });

    const { data: subscription } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
      } else if (event === 'SIGNED_OUT') {
        setPasswordRecovery(false);
      }
      setSession(nextSession ?? null);
      setLoading(false);
      void loadUserContext(nextSession ?? null);
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadUserContext]);

  const retryContext = useCallback(async () => {
    await loadUserContext(session);
  }, [loadUserContext, session]);

  const refreshSettings = useCallback(async () => {
    if (!supabase || !session) return;
    const { data, error } = await supabase.from('settings').select('*').eq('id', 1).maybeSingle();
    if (!error && data) {
      setSettings(data as Settings);
    }
  }, [session]);

  const refreshCurrencyRates = useCallback(async () => {
    if (!supabase || !session) return;
    const { data, error } = await supabase
      .from('currency_rates')
      .select('code, rate, updated_at');
    if (!error && data) {
      setCurrencyRates(parseRates(data as CurrencyRate[]));
    }
  }, [session]);

  const refreshPageSettings = useCallback(async () => {
    if (!supabase || !session) return;
    const { data, error } = await supabase.from('page_settings').select('page, settings');
    if (!error && data) {
      setPageSettings(
        parsePageSettings(
          data as { page: string; settings: Record<string, unknown> | null }[]
        )
      );
    }
  }, [session]);

  const clearPasswordRecovery = useCallback(() => {
    setPasswordRecovery(false);
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setPasswordRecovery(false);
    setSession(null);
    setRole(null);
    setRoleRow(null);
    setSettings(null);
    setCurrencyRates(EMPTY_RATES);
    setPageSettings(DEFAULT_PAGE_SETTINGS);
  }, []);

  const rawCurrency = settings?.currency?.trim().toUpperCase();
  const currency = !rawCurrency || rawCurrency === 'AED' ? 'YER' : rawCurrency;
  const timezone = settings?.timezone || 'Asia/Aden';
  const today = useMemo(() => getTodayInTimezone(timezone), [timezone]);

  const value: AuthContextValue = {
    session,
    user: session?.user ?? null,
    role,
    roleRow,
    settings,
    currencyRates,
    pageSettings,
    currency,
    timezone,
    today,
    loading,
    contextLoading,
    contextError,
    passwordRecovery,
    clearPasswordRecovery,
    retryContext,
    refreshSettings,
    refreshCurrencyRates,
    refreshPageSettings,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
