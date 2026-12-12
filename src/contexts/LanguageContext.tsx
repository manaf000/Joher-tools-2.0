import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { translations, type Translations } from '../constants/translations';
import { useAuth } from './AuthContext';
import type { AppLang } from '../lib/format';

const STORAGE_KEY = 'joher_lang';

interface LanguageContextValue {
  lang: AppLang;
  setLang: (next: AppLang) => void;
  t: Translations;
  localizedName: (item?: { name?: string | null; name_ar?: string | null } | null) => string;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined);

function readStoredLang(): AppLang | null {
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    if (val === 'en' || val === 'ar') return val;
  } catch {
    // ignore storage errors
  }
  return null;
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useAuth();
  const [lang, setLangState] = useState<AppLang>(() => readStoredLang() ?? 'en');
  const [userChosen, setUserChosen] = useState<boolean>(() => readStoredLang() !== null);

  useEffect(() => {
    if (!userChosen && settings?.default_language) {
      const def = settings.default_language === 'ar' ? 'ar' : 'en';
      setLangState(def);
    }
  }, [settings?.default_language, userChosen]);

  useEffect(() => {
    const root = document.documentElement;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    root.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: AppLang) => {
    setUserChosen(true);
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const localizedName = useCallback(
    (item?: { name?: string | null; name_ar?: string | null } | null): string => {
      if (!item) return '';
      if (lang === 'ar' && item.name_ar && item.name_ar.trim()) {
        return item.name_ar.trim();
      }
      return (item.name || '').trim();
    },
    [lang]
  );

  return (
    <LanguageContext.Provider
      value={{
        lang,
        setLang,
        t: translations[lang],
        localizedName,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used inside LanguageProvider');
  }
  return ctx;
}
