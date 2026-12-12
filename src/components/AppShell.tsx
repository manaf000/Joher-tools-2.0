import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  ClipboardList,
  CreditCard,
  FileCheck2,
  FileText,
  Home,
  LogOut,
  MoreHorizontal,
  Package,
  Receipt,
  Search,
  Settings as SettingsIcon,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { ModalSheet } from './ModalSheet';
import { requireSupabase } from '../lib/supabase';
import { normalizeCurrency } from '../lib/currency';
import { formatDisplayDate, formatMoney } from '../lib/format';
import { getPermissions } from '../lib/permissions';
import { slidePill } from '../lib/slidePill';
import { PWAInstallButton } from './PWAInstallButton';
import { LanguageSwitch } from './LanguageSwitch';
import { CalculatorPopup } from './CalculatorPopup';
import type { UserRole } from '../types/database';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  roles: UserRole[];
}

interface QuickSearchResults {
  invoices: {
    id: string;
    invoice_number: string;
    total: number;
    currency: string | null;
    invoice_date: string;
  }[];
  quotes: {
    id: string;
    quote_number: string;
    total: number;
    currency: string | null;
    quote_date: string;
  }[];
  orders: {
    id: string;
    order_number: string;
    total: number;
    currency: string | null;
    order_date: string;
  }[];
  customers: { id: string; name: string; name_ar: string | null; city: string | null }[];
  products: {
    id: string;
    name: string;
    name_ar: string | null;
    sku: string | null;
    sell_price: number;
    price_currency: string | null;
  }[];
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { role, roleRow, user, signOut } = useAuth();
  const { t, lang, localizedName } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();

  const [avatarOpen, setAvatarOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<QuickSearchResults>({
    invoices: [],
    quotes: [],
    orders: [],
    customers: [],
    products: [],
  });
  const avatarMenuRef = useRef<HTMLDivElement | null>(null);
  const desktopNavRef = useRef<HTMLElement | null>(null);
  const desktopPillRef = useRef<HTMLSpanElement | null>(null);
  const mobileNavRef = useRef<HTMLDivElement | null>(null);
  const mobilePillRef = useRef<HTMLSpanElement | null>(null);
  const searchSeqRef = useRef(0);

  const allNavItems: NavItem[] = [
    { to: '/', label: t.nav.home, icon: Home, roles: ['owner', 'manager', 'accountant', 'staff'] },
    {
      to: '/sales',
      label: t.nav.sales,
      icon: ShoppingBag,
      roles: ['owner', 'manager', 'accountant', 'staff'],
    },
    {
      to: '/invoices',
      label: t.nav.invoices,
      icon: FileText,
      roles: ['owner', 'manager', 'accountant', 'staff'],
    },
    {
      to: '/payments',
      label: t.nav.payments,
      icon: CreditCard,
      roles: ['owner', 'manager', 'accountant'],
    },
    {
      to: '/customers',
      label: t.nav.customers,
      icon: Users,
      roles: ['owner', 'manager', 'accountant', 'staff'],
    },
    {
      to: '/expenses',
      label: t.nav.expenses,
      icon: Receipt,
      roles: ['owner', 'manager', 'accountant'],
    },
    {
      to: '/products',
      label: t.nav.products,
      icon: Package,
      roles: ['owner', 'manager', 'accountant', 'staff'],
    },
    {
      to: '/reports',
      label: t.nav.reports,
      icon: BarChart3,
      roles: ['owner', 'manager', 'accountant'],
    },
    {
      to: '/settings',
      label: t.nav.settings,
      icon: SettingsIcon,
      roles: ['owner', 'manager', 'accountant', 'staff'],
    },
  ];

  const perms = getPermissions(role);
  const visibleNavItems = allNavItems.filter((item) => perms.canAccessRoute(item.roles));

  const displayName =
    roleRow?.full_name?.trim() || user?.email?.split('@')[0] || (lang === 'ar' ? 'عضو الفريق' : 'Team Member');
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'JT';

  useEffect(() => {
    setAvatarOpen(false);
    setMoreOpen(false);
    setSearchOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!avatarOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (avatarMenuRef.current && !avatarMenuRef.current.contains(e.target as Node)) {
        setAvatarOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAvatarOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
    };
  }, [avatarOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults({ invoices: [], quotes: [], orders: [], customers: [], products: [] });
      setSearchLoading(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    const timer = window.setTimeout(async () => {
      setSearchLoading(true);
      try {
        const sb = requireSupabase();
        const pattern = `%${q}%`;
        const [invRes, quoteRes, ordRes, custRes, prodRes] = await Promise.all([
          sb
            .from('invoices')
            .select('id, invoice_number, total, currency, invoice_date')
            .ilike('invoice_number', pattern)
            .order('invoice_date', { ascending: false })
            .limit(4),
          sb
            .from('quotes')
            .select('id, quote_number, total, currency, quote_date')
            .ilike('quote_number', pattern)
            .order('quote_date', { ascending: false })
            .limit(4),
          sb
            .from('orders')
            .select('id, order_number, total, currency, order_date')
            .ilike('order_number', pattern)
            .order('order_date', { ascending: false })
            .limit(4),
          sb
            .from('customers')
            .select('id, name, name_ar, city')
            .or(`name.ilike.${pattern},name_ar.ilike.${pattern}`)
            .limit(5),
          sb
            .from('tools')
            .select('id, name, name_ar, sku, sell_price, price_currency')
            .or(`name.ilike.${pattern},name_ar.ilike.${pattern},sku.ilike.${pattern}`)
            .limit(5),
        ]);

        if (seq !== searchSeqRef.current) return;
        setSearchResults({
          invoices: (invRes.data as QuickSearchResults['invoices']) || [],
          quotes: (quoteRes.data as QuickSearchResults['quotes']) || [],
          orders: (ordRes.data as QuickSearchResults['orders']) || [],
          customers: (custRes.data as QuickSearchResults['customers']) || [],
          products: (prodRes.data as QuickSearchResults['products']) || [],
        });
      } catch {
        if (seq === searchSeqRef.current) {
          setSearchResults({ invoices: [], quotes: [], orders: [], customers: [], products: [] });
        }
      } finally {
        if (seq === searchSeqRef.current) {
          setSearchLoading(false);
        }
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [searchOpen, searchQuery]);

  const moreItems = visibleNavItems.filter(
    (item) => !['/', '/sales', '/invoices', '/customers'].includes(item.to)
  );
  const isMoreActive = moreItems.some((item) => location.pathname.startsWith(item.to));

  useLayoutEffect(() => {
    const syncNavPill = (
      container: HTMLElement | null,
      pill: HTMLElement | null,
      immediate = false
    ) => {
      if (!container || !pill) return;
      const target = container.querySelector<HTMLElement>('.is-active');
      if (!target) {
        pill.style.opacity = '0';
        return;
      }
      slidePill(pill, target, immediate);
    };

    syncNavPill(desktopNavRef.current, desktopPillRef.current);
    syncNavPill(mobileNavRef.current, mobilePillRef.current);
  }, [location.pathname, location.search, moreOpen, visibleNavItems.length, lang]);

  useEffect(() => {
    const observers: ResizeObserver[] = [];
    const bindResize = (container: HTMLElement | null, pill: HTMLElement | null) => {
      if (!container || !pill || typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => {
        const target = container.querySelector<HTMLElement>('.is-active');
        if (target) slidePill(pill, target, true);
      });
      ro.observe(container);
      observers.push(ro);
    };
    bindResize(desktopNavRef.current, desktopPillRef.current);
    bindResize(mobileNavRef.current, mobilePillRef.current);
    return () => observers.forEach((ro) => ro.disconnect());
  }, []);

  return (
    <div className="app-shell">
      <div className="ambient-bg" aria-hidden="true">
        <div className="ambient-blob ambient-blob-mint" />
        <div className="ambient-blob ambient-blob-sky" />
      </div>

      <header className="topbar">
        <Link to="/" className="brand-link">
          <span className="brand-mark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path
                d="M4 17V7L10 4L16 7V12L20 14V20L14 17L8 20L4 17Z"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span>{lang === 'ar' ? t.appNameAr : t.appName}</span>
        </Link>

        <nav ref={desktopNavRef} className="desktop-nav" aria-label={t.nav.home}>
          <span ref={desktopPillRef} className="nav-sliding-pill" aria-hidden="true" />
          {visibleNavItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => `nav-pill ${isActive ? 'is-active' : ''}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="topbar-actions">
          <LanguageSwitch />
          <PWAInstallButton />

          <button
            type="button"
            className="icon-circle-btn"
            aria-label={t.nav.quickSearch}
            onClick={() => {
              setSearchQuery('');
              setSearchOpen(true);
            }}
          >
            <Search size={18} />
          </button>

          <div className="avatar-menu-wrap" ref={avatarMenuRef}>
            <button
              type="button"
              className="avatar-btn"
              aria-label={displayName}
              aria-expanded={avatarOpen}
              onClick={() => setAvatarOpen((v) => !v)}
            >
              {initials}
            </button>

            {avatarOpen && (
              <div className="avatar-dropdown" role="menu">
                <div className="avatar-dropdown-header">
                  <p className="avatar-dropdown-name">{displayName}</p>
                  <p className="avatar-dropdown-role">{role ? t.roles[role] : ''}</p>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  className="dropdown-item-btn is-danger"
                  onClick={() => {
                    setAvatarOpen(false);
                    void signOut();
                  }}
                >
                  <LogOut size={16} />
                  {t.common.signOut}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="app-main">{children}</main>

      <CalculatorPopup />

      <nav className="mobile-bottom-nav-wrap" aria-label={t.nav.home}>
        <div ref={mobileNavRef} className="mobile-bottom-nav">
          <span ref={mobilePillRef} className="nav-sliding-pill" aria-hidden="true" />
          <NavLink
            to="/"
            end
            className={({ isActive }) => `mobile-nav-item ${isActive ? 'is-active' : ''}`}
          >
            <Home size={18} />
            <span>{t.nav.home}</span>
          </NavLink>

          <NavLink
            to="/sales"
            className={({ isActive }) =>
              `mobile-nav-item ${isActive || location.pathname.startsWith('/sales') ? 'is-active' : ''}`
            }
          >
            <ShoppingBag size={18} />
            <span>{t.nav.sales}</span>
          </NavLink>

          <NavLink
            to="/invoices"
            className={({ isActive }) =>
              `mobile-nav-item ${isActive || location.pathname.startsWith('/invoices') ? 'is-active' : ''}`
            }
          >
            <FileText size={18} />
            <span>{t.nav.invoices}</span>
          </NavLink>

          <NavLink
            to="/customers"
            className={({ isActive }) => `mobile-nav-item ${isActive ? 'is-active' : ''}`}
          >
            <Users size={18} />
            <span>{t.nav.customers}</span>
          </NavLink>

          <button
            type="button"
            className={`mobile-nav-item ${isMoreActive || moreOpen ? 'is-active' : ''}`}
            onClick={() => setMoreOpen(true)}
            aria-label={t.nav.more}
          >
            <MoreHorizontal size={18} />
            <span>{t.nav.more}</span>
          </button>
        </div>
      </nav>

      <ModalSheet open={moreOpen} title={t.nav.more} onClose={() => setMoreOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {moreItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className="dropdown-item-btn"
                onClick={() => setMoreOpen(false)}
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <PWAInstallButton variant="menu" onAction={() => setMoreOpen(false)} />
          <hr
            style={{
              border: 'none',
              borderTop: '1px solid var(--border-hairline)',
              margin: '6px 0',
            }}
          />
          <button
            type="button"
            className="dropdown-item-btn is-danger"
            onClick={() => {
              setMoreOpen(false);
              void signOut();
            }}
          >
            <LogOut size={18} />
            <span>{t.common.signOut}</span>
          </button>
        </div>
      </ModalSheet>

      <ModalSheet
        open={searchOpen}
        title={t.nav.quickSearch}
        onClose={() => setSearchOpen(false)}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="search-box">
            <Search size={18} className="search-box-icon" />
            <input
              type="search"
              className="input"
              placeholder={t.nav.quickSearchPlaceholder}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              autoFocus
            />
          </div>

          {searchLoading && <p className="caption">{t.common.loading}</p>}

          {!searchLoading && searchQuery.trim() && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {searchResults.invoices.length > 0 && (
                <div>
                  <p className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
                    {t.nav.invoices}
                  </p>
                  {searchResults.invoices.map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      className="dropdown-item-btn"
                      onClick={() => {
                        setSearchOpen(false);
                        navigate(`/invoices/${inv.id}`);
                      }}
                    >
                      <FileText size={16} />
                      <span style={{ flex: 1 }}>
                        <bdi dir="ltr">{inv.invoice_number}</bdi>
                      </span>
                      <span className="caption tabular">
                        {formatDisplayDate(inv.invoice_date, lang)} ·{' '}
                        {formatMoney(inv.total, normalizeCurrency(inv.currency), lang)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.quotes.length > 0 && (
                <div>
                  <p className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
                    {t.sales.tabQuotes}
                  </p>
                  {searchResults.quotes.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      className="dropdown-item-btn"
                      onClick={() => {
                        setSearchOpen(false);
                        navigate(`/sales/quote/${q.id}`);
                      }}
                    >
                      <FileCheck2 size={16} />
                      <span style={{ flex: 1 }}>
                        <bdi dir="ltr">{q.quote_number}</bdi>
                      </span>
                      <span className="caption tabular">
                        {formatDisplayDate(q.quote_date, lang)} ·{' '}
                        {formatMoney(q.total, normalizeCurrency(q.currency), lang)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.orders.length > 0 && (
                <div>
                  <p className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
                    {t.sales.tabOrders}
                  </p>
                  {searchResults.orders.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      className="dropdown-item-btn"
                      onClick={() => {
                        setSearchOpen(false);
                        navigate(`/sales/order/${o.id}`);
                      }}
                    >
                      <ClipboardList size={16} />
                      <span style={{ flex: 1 }}>
                        <bdi dir="ltr">{o.order_number}</bdi>
                      </span>
                      <span className="caption tabular">
                        {formatDisplayDate(o.order_date, lang)} ·{' '}
                        {formatMoney(o.total, normalizeCurrency(o.currency), lang)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.customers.length > 0 && (
                <div>
                  <p className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
                    {t.nav.customers}
                  </p>
                  {searchResults.customers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="dropdown-item-btn"
                      onClick={() => {
                        setSearchOpen(false);
                        navigate(`/customers/${c.id}`);
                      }}
                    >
                      <Users size={16} />
                      <span style={{ flex: 1 }}>{localizedName(c)}</span>
                      {c.city && <span className="caption">{c.city}</span>}
                    </button>
                  ))}
                </div>
              )}

              {searchResults.products.length > 0 && (
                <div>
                  <p className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
                    {t.nav.products}
                  </p>
                  {searchResults.products.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="dropdown-item-btn"
                      onClick={() => {
                        setSearchOpen(false);
                        navigate('/products');
                      }}
                    >
                      <Package size={16} />
                      <span style={{ flex: 1 }}>{localizedName(p)}</span>
                      <span className="caption tabular">
                        {p.sku && (
                          <>
                            <bdi dir="ltr">{p.sku}</bdi> ·{' '}
                          </>
                        )}
                        {formatMoney(p.sell_price, normalizeCurrency(p.price_currency), lang)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.invoices.length === 0 &&
                searchResults.quotes.length === 0 &&
                searchResults.orders.length === 0 &&
                searchResults.customers.length === 0 &&
                searchResults.products.length === 0 && (
                  <p className="caption">{t.common.noResults}</p>
                )}
            </div>
          )}
        </div>
      </ModalSheet>
    </div>
  );
}
