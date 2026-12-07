import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { extractErrorMessage, getTodayInTimezone } from '../lib/format';
import type { RoleRow, Settings, UserRole } from '../types/database';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  role: UserRole | null;
  roleRow: RoleRow | null;
  settings: Settings | null;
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
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const VALID_ROLES: UserRole[] = ['owner', 'manager', 'accountant', 'staff'];

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [role, setRole] = useState<UserRole | null>(null);
  const [roleRow, setRoleRow] = useState<RoleRow | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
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
      setContextError(null);
      setContextLoading(false);
      return;
    }

    setContextLoading(true);
    setContextError(null);

    try {
      const [roleRpcRes, ownRoleRes, settingsRes] = await Promise.all([
        supabase.rpc('my_role'),
        supabase
          .from('user_roles')
          .select('user_id, role, full_name, created_at')
          .eq('user_id', activeSession.user.id)
          .maybeSingle(),
        supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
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
  }, []);

  const rawCurrency = settings?.currency?.trim().toUpperCase();
  const currency = !rawCurrency || rawCurrency === 'AED' ? 'YER' : rawCurrency;
  const timezone = settings?.timezone || 'Asia/Dubai';
  const today = useMemo(() => getTodayInTimezone(timezone), [timezone]);

  const value: AuthContextValue = {
    session,
    user: session?.user ?? null,
    role,
    roleRow,
    settings,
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
