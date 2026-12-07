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
  Receipt,
  Search,
  Settings as SettingsIcon,
  ShoppingBag,
  Users,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { strings } from '../constants/strings.en';
import { ModalSheet } from './ModalSheet';
import { requireSupabase } from '../lib/supabase';
import { formatDisplayDate, formatMoney } from '../lib/format';
import { getPermissions } from '../lib/permissions';
import { slidePill } from '../lib/slidePill';
import { PWAInstallButton } from './PWAInstallButton';
import type { UserRole } from '../types/database';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  roles: UserRole[];
}

const ALL_NAV_ITEMS: NavItem[] = [
  { to: '/', label: strings.nav.home, icon: Home, roles: ['owner', 'manager', 'accountant', 'staff'] },
  {
    to: '/sales',
    label: strings.nav.sales,
    icon: ShoppingBag,
    roles: ['owner', 'manager', 'accountant', 'staff'],
  },
  {
    to: '/invoices',
    label: strings.nav.invoices,
    icon: FileText,
    roles: ['owner', 'manager', 'accountant', 'staff'],
  },
  {
    to: '/payments',
    label: strings.nav.payments,
    icon: CreditCard,
    roles: ['owner', 'manager', 'accountant'],
  },
  {
    to: '/customers',
    label: strings.nav.customers,
    icon: Users,
    roles: ['owner', 'manager', 'accountant', 'staff'],
  },
  {
    to: '/expenses',
    label: strings.nav.expenses,
    icon: Receipt,
    roles: ['owner', 'manager', 'accountant'],
  },
  {
    to: '/tools',
    label: strings.nav.tools,
    icon: Wrench,
    roles: ['owner', 'manager', 'accountant', 'staff'],
  },
  {
    to: '/reports',
    label: strings.nav.reports,
    icon: BarChart3,
    roles: ['owner', 'manager', 'accountant'],
  },
  {
    to: '/settings',
    label: strings.nav.settings,
    icon: SettingsIcon,
    roles: ['owner', 'manager', 'accountant', 'staff'],
  },
];

interface QuickSearchResults {
  invoices: { id: string; invoice_number: string; total: number; invoice_date: string }[];
  quotes: { id: string; quote_number: string; total: number; quote_date: string }[];
  orders: { id: string; order_number: string; total: number; order_date: string }[];
  customers: { id: string; name: string; city: string | null }[];
  tools: { id: string; name: string; sku: string | null; sell_price: number }[];
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { role, roleRow, user, currency, signOut } = useAuth();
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
    tools: [],
  });
  const avatarMenuRef = useRef<HTMLDivElement | null>(null);
  const desktopNavRef = useRef<HTMLElement | null>(null);
  const desktopPillRef = useRef<HTMLSpanElement | null>(null);
  const mobileNavRef = useRef<HTMLDivElement | null>(null);
  const mobilePillRef = useRef<HTMLSpanElement | null>(null);
  const searchSeqRef = useRef(0);

  const perms = getPermissions(role);
  const visibleNavItems = ALL_NAV_ITEMS.filter((item) => perms.canAccessRoute(item.roles));

  const displayName =
    roleRow?.full_name?.trim() || user?.email?.split('@')[0] || 'Team Member';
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
      setSearchResults({ invoices: [], quotes: [], orders: [], customers: [], tools: [] });
      setSearchLoading(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    const timer = window.setTimeout(async () => {
      setSearchLoading(true);
      try {
        const sb = requireSupabase();
        const pattern = `%${q}%`;
        const [invRes, quoteRes, ordRes, custRes, toolRes] = await Promise.all([
          sb
            .from('invoices')
            .select('id, invoice_number, total, invoice_date')
            .ilike('invoice_number', pattern)
            .order('invoice_date', { ascending: false })
            .limit(4),
          sb
            .from('quotes')
            .select('id, quote_number, total, quote_date')
            .ilike('quote_number', pattern)
            .order('quote_date', { ascending: false })
            .limit(4),
          sb
            .from('orders')
            .select('id, order_number, total, order_date')
            .ilike('order_number', pattern)
            .order('order_date', { ascending: false })
            .limit(4),
          sb.from('customers').select('id, name, city').ilike('name', pattern).limit(5),
          sb
            .from('tools')
            .select('id, name, sku, sell_price')
            .or(`name.ilike.${pattern},sku.ilike.${pattern}`)
            .limit(5),
        ]);

        if (seq !== searchSeqRef.current) return;
        setSearchResults({
          invoices: (invRes.data as QuickSearchResults['invoices']) || [],
          quotes: (quoteRes.data as QuickSearchResults['quotes']) || [],
          orders: (ordRes.data as QuickSearchResults['orders']) || [],
          customers: (custRes.data as QuickSearchResults['customers']) || [],
          tools: (toolRes.data as QuickSearchResults['tools']) || [],
        });
      } catch {
        if (seq === searchSeqRef.current) {
          setSearchResults({ invoices: [], quotes: [], orders: [], customers: [], tools: [] });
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
  }, [location.pathname, location.search, moreOpen, visibleNavItems.length]);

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
          <span>{strings.appName}</span>
        </Link>

        <nav ref={desktopNavRef} className="desktop-nav" aria-label="Main navigation">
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
          <PWAInstallButton />

          <button
            type="button"
            className="icon-circle-btn"
            aria-label={strings.nav.quickSearch}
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
              aria-label="Account menu"
              aria-expanded={avatarOpen}
              onClick={() => setAvatarOpen((v) => !v)}
            >
              {initials}
            </button>

            {avatarOpen && (
              <div className="avatar-dropdown" role="menu">
                <div className="avatar-dropdown-header">
                  <p className="avatar-dropdown-name">{displayName}</p>
                  <p className="avatar-dropdown-role">{role ? strings.roles[role] : ''}</p>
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
                  {strings.common.signOut}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="app-main">{children}</main>

      <nav className="mobile-bottom-nav-wrap" aria-label="Mobile navigation">
        <div ref={mobileNavRef} className="mobile-bottom-nav">
          <span ref={mobilePillRef} className="nav-sliding-pill" aria-hidden="true" />
          <NavLink
            to="/"
            end
            className={({ isActive }) => `mobile-nav-item ${isActive ? 'is-active' : ''}`}
          >
            <Home size={18} />
            <span>{strings.nav.home}</span>
          </NavLink>

          <NavLink
            to="/sales"
            className={({ isActive }) =>
              `mobile-nav-item ${isActive || location.pathname.startsWith('/sales') ? 'is-active' : ''}`
            }
          >
            <ShoppingBag size={18} />
            <span>{strings.nav.sales}</span>
          </NavLink>

          <NavLink
            to="/invoices"
            className={({ isActive }) =>
              `mobile-nav-item ${isActive || location.pathname.startsWith('/invoices') ? 'is-active' : ''}`
            }
          >
            <FileText size={18} />
            <span>{strings.nav.invoices}</span>
          </NavLink>

          <NavLink
            to="/customers"
            className={({ isActive }) => `mobile-nav-item ${isActive ? 'is-active' : ''}`}
          >
            <Users size={18} />
            <span>{strings.nav.customers}</span>
          </NavLink>

          <button
            type="button"
            className={`mobile-nav-item ${isMoreActive || moreOpen ? 'is-active' : ''}`}
            onClick={() => setMoreOpen(true)}
            aria-label={strings.nav.more}
          >
            <MoreHorizontal size={18} />
            <span>{strings.nav.more}</span>
          </button>
        </div>
      </nav>

      <ModalSheet open={moreOpen} title={strings.nav.more} onClose={() => setMoreOpen(false)}>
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
            <span>{strings.common.signOut}</span>
          </button>
        </div>
      </ModalSheet>

      <ModalSheet
        open={searchOpen}
        title={strings.nav.quickSearch}
        onClose={() => setSearchOpen(false)}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="search-box">
            <Search size={18} className="search-box-icon" />
            <input
              type="search"
              className="input"
              placeholder="Search invoices, quotes, orders, customers, tools..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              autoFocus
            />
          </div>

          {searchLoading && <p className="caption">{strings.common.loading}</p>}

          {!searchLoading && searchQuery.trim() && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {searchResults.invoices.length > 0 && (
                <div>
                  <p className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
                    {strings.sales.tabInvoices}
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
                      <span style={{ flex: 1 }}>{inv.invoice_number}</span>
                      <span className="caption tabular">
                        {formatDisplayDate(inv.invoice_date)} · {formatMoney(inv.total, currency)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.quotes.length > 0 && (
                <div>
                  <p className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
                    {strings.sales.tabQuotes}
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
                      <span style={{ flex: 1 }}>{q.quote_number}</span>
                      <span className="caption tabular">
                        {formatDisplayDate(q.quote_date)} · {formatMoney(q.total, currency)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.orders.length > 0 && (
                <div>
                  <p className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
                    {strings.sales.tabOrders}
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
                      <span style={{ flex: 1 }}>{o.order_number}</span>
                      <span className="caption tabular">
                        {formatDisplayDate(o.order_date)} · {formatMoney(o.total, currency)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.customers.length > 0 && (
                <div>
                  <p className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
                    {strings.nav.customers}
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
                      <span style={{ flex: 1 }}>{c.name}</span>
                      {c.city && <span className="caption">{c.city}</span>}
                    </button>
                  ))}
                </div>
              )}

              {searchResults.tools.length > 0 && (
                <div>
                  <p className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
                    {strings.nav.tools}
                  </p>
                  {searchResults.tools.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="dropdown-item-btn"
                      onClick={() => {
                        setSearchOpen(false);
                        navigate('/tools');
                      }}
                    >
                      <Wrench size={16} />
                      <span style={{ flex: 1 }}>{t.name}</span>
                      <span className="caption tabular">
                        {t.sku ? `${t.sku} · ` : ''}
                        {formatMoney(t.sell_price, currency)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.invoices.length === 0 &&
                searchResults.quotes.length === 0 &&
                searchResults.orders.length === 0 &&
                searchResults.customers.length === 0 &&
                searchResults.tools.length === 0 && (
                  <p className="caption">{strings.common.noResults}</p>
                )}
            </div>
          )}
        </div>
      </ModalSheet>
    </div>
  );
}
