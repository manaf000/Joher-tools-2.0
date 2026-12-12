import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { isSupabaseConfigured } from './lib/supabase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './contexts/ToastContext';
import { AuthProvider } from './contexts/AuthContext';
import { LanguageProvider } from './contexts/LanguageContext';
import { SupabaseUnconfigured } from './components/SupabaseUnconfigured';
import { RoleGate } from './components/RoleGate';
import { AppShell } from './components/AppShell';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LoginPage } from './pages/LoginPage';
import { HomePage } from './pages/HomePage';
import { SalesPage } from './pages/SalesPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { SaleFormPage } from './pages/SaleFormPage';
import { QuoteDetailPage } from './pages/QuoteDetailPage';
import { OrderDetailPage } from './pages/OrderDetailPage';
import { InvoiceDetailPage } from './pages/InvoiceDetailPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { CustomersPage } from './pages/CustomersPage';
import { CustomerDetailPage } from './pages/CustomerDetailPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { ProductsPage } from './pages/ProductsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';

export default function App() {
  if (!isSupabaseConfigured) {
    return (
      <ErrorBoundary>
        <SupabaseUnconfigured />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <LanguageProvider>
            <HashRouter>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route
                  path="/*"
                  element={
                    <RoleGate>
                      <AppShell>
                        <Routes>
                          <Route path="/" element={<HomePage />} />
                          <Route path="/sales" element={<SalesPage />} />
                          <Route path="/sales/new" element={<SaleFormPage />} />
                          <Route path="/sales/new/:kind" element={<SaleFormPage />} />
                          <Route path="/sales/edit/:kind/:id" element={<SaleFormPage />} />
                          <Route path="/sales/quote/:id" element={<QuoteDetailPage />} />
                          <Route path="/sales/order/:id" element={<OrderDetailPage />} />
                          <Route path="/sales/invoice/:id" element={<InvoiceDetailPage />} />
                          <Route path="/invoices" element={<InvoicesPage />} />
                          <Route path="/invoices/:id" element={<InvoiceDetailPage />} />
                          <Route
                            path="/payments"
                            element={
                              <RoleGate allowedRoles={['owner', 'manager', 'accountant']}>
                                <PaymentsPage />
                              </RoleGate>
                            }
                          />
                          <Route path="/customers" element={<CustomersPage />} />
                          <Route path="/customers/:id" element={<CustomerDetailPage />} />
                          <Route
                            path="/expenses"
                            element={
                              <RoleGate allowedRoles={['owner', 'manager', 'accountant']}>
                                <ExpensesPage />
                              </RoleGate>
                            }
                          />
                          <Route path="/products" element={<ProductsPage />} />
                          <Route path="/tools" element={<Navigate to="/products" replace />} />
                          <Route
                            path="/reports"
                            element={
                              <RoleGate allowedRoles={['owner', 'manager', 'accountant']}>
                                <ReportsPage />
                              </RoleGate>
                            }
                          />
                          <Route path="/settings" element={<SettingsPage />} />
                          <Route path="*" element={<Navigate to="/" replace />} />
                        </Routes>
                      </AppShell>
                    </RoleGate>
                  }
                />
              </Routes>
            </HashRouter>
            <OfflineIndicator />
          </LanguageProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
