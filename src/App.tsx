import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  Boxes,
  Truck,
  Users,
  Wallet,
  Building2,
  Bell,
  Search,
  LogOut,
  Menu,
  X,
  Plus,
  FileText,
  Sparkles,
  CreditCard,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { auth, authFetch, logOut } from './lib/firebase.ts';
import type {
  CategoryRecord,
  CashRegisterRecord,
  CompanyContext,
  CustomerRecord,
  DashboardData,
  NotificationRecord,
  ProductRecord,
  PurchaseOrderRecord,
  SaleRecord,
  StockMovementRow,
  StockRow,
  SupplierRecord,
  UserProfile,
} from './types/commerce.ts';
import { SignInScreen, OnboardingView } from './components/AuthOnboardingView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { PosView } from './components/PosView.tsx';
import { CatalogView, InventoryView } from './components/CatalogInventoryView.tsx';
import { PurchasingView, CustomersView } from './components/PurchasingCustomersView.tsx';
import { CashFinanceView } from './components/CashFinanceView.tsx';
import { OrganizationSyncView } from './components/OrganizationSyncView.tsx';
import { DocumentsView } from './components/DocumentsView.tsx';
import { IntelligenceView } from './components/IntelligenceView.tsx';
import { SaasComplianceView } from './components/SaasComplianceView.tsx';
import { tr, type UiLang } from './i18n/translations.ts';
import { formatDateTime, formatFcfa } from './utils/format.ts';

type NavTab =
  | 'dashboard'
  | 'pos'
  | 'catalog'
  | 'inventory'
  | 'purchasing'
  | 'customers'
  | 'documents'
  | 'intelligence'
  | 'cash'
  | 'org'
  | 'saas';

interface OfflineOp {
  clientOperationId: string;
  operationType: 'offline_sale';
  createdAt: string;
  payload: Record<string, unknown>;
}

const OFFLINE_QUEUE_KEY = 'kolacommerce_offline_ops_v1';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [signedInUid, setSignedInUid] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [companies, setCompanies] = useState<CompanyContext[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<number | null>(null);
  const [selectedStoreId, setSelectedStoreId] = useState<number | 'all'>('all');
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [dashboardMode, setDashboardMode] = useState<'owner' | 'manager'>('owner');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showNewCompanyForm, setShowNewCompanyForm] = useState(false);
  const [uiLang, setUiLang] = useState<UiLang>(() => {
    try {
      const saved = localStorage.getItem('kolacommerce_ui_lang');
      return saved === 'en' ? 'en' : 'fr';
    } catch {
      return 'fr';
    }
  });
  const [browserOnline, setBrowserOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  // Module Data State
  const [loadingData, setLoadingData] = useState(false);
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [stocks, setStocks] = useState<StockRow[]>([]);
  const [movements, setMovements] = useState<StockMovementRow[]>([]);
  const [valuation, setValuation] = useState({
    totalCostValuation: 0,
    totalRetailValuation: 0,
    lowStockCount: 0,
  });
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [registers, setRegisters] = useState<CashRegisterRecord[]>([]);
  const [cashMovements, setCashMovements] = useState<
    Array<{ id: number; type: string; amount: number; paymentMethod: string; reason: string; createdAt: string }>
  >([]);
  const [expenses, setExpenses] = useState<
    Array<{ id: number; category: string; description: string; amount: number; paymentMethod: string; createdAt: string }>
  >([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [members, setMembers] = useState<
    Array<{ membershipId: number; role: string; storeIds: number[]; isActive: boolean; email: string; fullName: string }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{ id: number; action: string; entityType: string; createdAt: string; userName: string | null; userEmail: string | null }>
  >([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);

  // Global search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    products: Array<{ id: number; name: string; sku: string; sellingPrice: number }>;
    customers: Array<{ id: number; name: string; phone: string }>;
    suppliers: Array<{ id: number; name: string }>;
    sales: Array<{ id: number; receiptNumber: string; totalAmount: number }>;
  } | null>(null);

  // Offline / Flutter queue
  const [offlineMode, setOfflineMode] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<OfflineOp[]>(() => {
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      return raw ? (JSON.parse(raw) as OfflineOp[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(offlineQueue));
    } catch {
      // ignore storage quota errors
    }
  }, [offlineQueue]);

  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const toggleUiLanguage = async (nextLang: UiLang) => {
    setUiLang(nextLang);
    try {
      localStorage.setItem('kolacommerce_ui_lang', nextLang);
    } catch {
      // ignore storage quota errors
    }
    if (signedInUid) {
      await authFetch('/api/v1/me/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ preferredLanguage: nextLang }),
      }).catch(() => null);
    }
  };

  const loadProfile = useCallback(async () => {
    setAuthError(null);
    const res = await authFetch('/api/v1/me');
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Impossible de charger votre compte.');
    }
    const data = await res.json();
    setUserProfile(data.user);
    if (data.user?.preferredLanguage === 'fr' || data.user?.preferredLanguage === 'en') {
      setUiLang(data.user.preferredLanguage);
      try {
        localStorage.setItem('kolacommerce_ui_lang', data.user.preferredLanguage);
      } catch {
        // ignore
      }
    }
    const list: CompanyContext[] = data.companies ?? [];
    setCompanies(list);
    if (list.length > 0) {
      setSelectedCompanyId((prev) =>
        prev && list.some((c) => c.company.id === prev) ? prev : list[0].company.id,
      );
      setShowNewCompanyForm(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setSignedInUid(null);
        setUserProfile(null);
        setCompanies([]);
        setAuthReady(true);
        return;
      }
      setSignedInUid(fbUser.uid);
      try {
        await loadProfile();
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Erreur de connexion');
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [loadProfile]);

  const activeCompany = useMemo(
    () => companies.find((c) => c.company.id === selectedCompanyId) ?? companies[0] ?? null,
    [companies, selectedCompanyId],
  );

  const activeStore = useMemo(() => {
    if (!activeCompany) return null;
    if (selectedStoreId === 'all') return null;
    return activeCompany.stores.find((s) => s.id === selectedStoreId) ?? activeCompany.stores[0] ?? null;
  }, [activeCompany, selectedStoreId]);

  const posStore = useMemo(() => {
    if (!activeCompany) return null;
    if (activeStore) return activeStore;
    return activeCompany.stores[0] ?? null;
  }, [activeCompany, activeStore]);

  const refreshCompanyData = useCallback(async () => {
    if (!activeCompany) return;
    const cid = activeCompany.company.id;
    const storeParam = selectedStoreId !== 'all' ? `?storeId=${selectedStoreId}` : '';

    setLoadingData(true);
    try {
      const safeFetch = async (url: string) => {
        const r = await authFetch(url);
        return r.ok ? r.json() : null;
      };

      const [
        dash,
        cats,
        prods,
        invOverview,
        invMovs,
        sups,
        posOrders,
        custs,
        regs,
        cashMovs,
        exps,
        saleList,
        notifs,
        memberList,
        audits,
      ] = await Promise.all([
        safeFetch(`/api/companies/${cid}/dashboards${storeParam}`),
        safeFetch(`/api/companies/${cid}/categories`),
        safeFetch(`/api/companies/${cid}/products${storeParam}`),
        safeFetch(`/api/companies/${cid}/inventory/overview${storeParam}`),
        safeFetch(`/api/companies/${cid}/inventory/movements${storeParam}`),
        safeFetch(`/api/companies/${cid}/suppliers`),
        safeFetch(`/api/companies/${cid}/purchase-orders`),
        safeFetch(`/api/companies/${cid}/customers`),
        safeFetch(`/api/companies/${cid}/registers${storeParam}`),
        safeFetch(`/api/companies/${cid}/cash-movements`),
        safeFetch(`/api/companies/${cid}/expenses`),
        safeFetch(`/api/companies/${cid}/sales${storeParam}`),
        safeFetch(`/api/companies/${cid}/notifications`),
        safeFetch(`/api/companies/${cid}/members`),
        safeFetch(`/api/companies/${cid}/audit-logs`),
      ]);

      if (dash) setDashboardData(dash);
      if (cats) setCategories(cats.categories ?? []);
      if (prods) setProducts(prods.products ?? []);
      if (invOverview) {
        setStocks(invOverview.stocks ?? []);
        setValuation(
          invOverview.valuation ?? {
            totalCostValuation: 0,
            totalRetailValuation: 0,
            lowStockCount: 0,
          },
        );
      }
      if (invMovs) setMovements(invMovs.movements ?? []);
      if (sups) setSuppliers(sups.suppliers ?? []);
      if (posOrders) setPurchaseOrders(posOrders.purchaseOrders ?? []);
      if (custs) setCustomers(custs.customers ?? []);
      if (regs) setRegisters(regs.registers ?? []);
      if (cashMovs) setCashMovements(cashMovs.movements ?? []);
      if (exps) setExpenses(exps.expenses ?? []);
      if (saleList) setSales(saleList.sales ?? []);
      if (notifs) setNotifications(notifs.notifications ?? []);
      if (memberList) setMembers(memberList.members ?? []);
      if (audits) setAuditLogs(audits.auditLogs ?? []);
    } finally {
      setLoadingData(false);
    }
  }, [activeCompany, selectedStoreId]);

  useEffect(() => {
    if (activeCompany) {
      if (activeCompany.role !== 'owner') {
        setDashboardMode('manager');
      }
      void refreshCompanyData();
    }
  }, [activeCompany, refreshCompanyData]);

  useEffect(() => {
    if (!activeCompany || searchQuery.trim().length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(async () => {
      const res = await authFetch(
        `/api/companies/${activeCompany.company.id}/search?q=${encodeURIComponent(searchQuery.trim())}`,
      );
      if (res.ok) {
        setSearchResults(await res.json());
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [activeCompany, searchQuery]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        {tr(uiLang, 'loading_app')}
      </div>
    );
  }

  if (!signedInUid) {
    return <SignInScreen loading={!authReady} error={authError} />;
  }

  if ((companies.length === 0 || showNewCompanyForm) && userProfile) {
    return (
      <div>
        {companies.length > 0 && (
          <div className="bg-white border-b border-slate-200 px-6 py-3 flex justify-end">
            <button
              type="button"
              onClick={() => setShowNewCompanyForm(false)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              {tr(uiLang, 'back_workspace')}
            </button>
          </div>
        )}
        <OnboardingView userEmail={userProfile.email} onCompleted={loadProfile} />
      </div>
    );
  }

  if (!activeCompany) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        {tr(uiLang, 'loading_app')}
      </div>
    );
  }

  const perms = new Set(activeCompany.permissions);
  const can = (p: string) => activeCompany.role === 'owner' || perms.has(p);
  const modList = activeCompany.enabledModules;
  const hasModule = (key: string) => !modList || modList.length === 0 || modList.includes(key);

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode; visible: boolean }> = [
    { id: 'dashboard', label: tr(uiLang, 'nav_dashboard'), icon: <LayoutDashboard className="w-4 h-4" />, visible: true },
    { id: 'pos', label: tr(uiLang, 'nav_pos'), icon: <ShoppingBag className="w-4 h-4" />, visible: can('pos.sell') && hasModule('pos') },
    { id: 'catalog', label: tr(uiLang, 'nav_catalog'), icon: <Package className="w-4 h-4" />, visible: can('catalog.read') },
    { id: 'inventory', label: tr(uiLang, 'nav_inventory'), icon: <Boxes className="w-4 h-4" />, visible: can('inventory.read') && hasModule('inventory') },
    { id: 'purchasing', label: tr(uiLang, 'nav_purchasing'), icon: <Truck className="w-4 h-4" />, visible: can('purchasing.read') && hasModule('purchasing') },
    { id: 'customers', label: tr(uiLang, 'nav_customers'), icon: <Users className="w-4 h-4" />, visible: can('customers.read') && hasModule('customers') },
    { id: 'documents', label: tr(uiLang, 'nav_documents'), icon: <FileText className="w-4 h-4" />, visible: (can('documents.manage') || can('pos.sell')) && hasModule('documents') },
    { id: 'intelligence', label: tr(uiLang, 'nav_intelligence'), icon: <Sparkles className="w-4 h-4" />, visible: (can('intelligence.read') || can('ai.use')) && (hasModule('intelligence') || hasModule('ai_assistant')) },
    { id: 'cash', label: tr(uiLang, 'nav_cash'), icon: <Wallet className="w-4 h-4" />, visible: can('cash.manage') || can('finance.read') },
    { id: 'org', label: tr(uiLang, 'nav_org'), icon: <Building2 className="w-4 h-4" />, visible: true },
    { id: 'saas', label: tr(uiLang, 'nav_saas'), icon: <CreditCard className="w-4 h-4" />, visible: can('billing.manage') || can('company.manage') || activeCompany.role === 'owner' },
  ];

  const unreadNotifs = notifications.filter((n) => !n.isRead);

  const markNotificationRead = async (notifId: number) => {
    await authFetch(`/api/companies/${activeCompany.company.id}/notifications/${notifId}/read`, {
      method: 'PATCH',
    });
    setNotifications((prev) =>
      prev.map((n) => (n.id === notifId ? { ...n, isRead: true } : n)),
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar Desktop + Mobile Drawer */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white border-r border-slate-200 flex flex-col justify-between transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-4 space-y-5 overflow-y-auto">
          <div className="flex items-center justify-between px-2">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              KolaCommerce
            </span>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1 text-slate-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Company & Store Switcher */}
          <div className="space-y-2.5 px-1">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-slate-500">{tr(uiLang, 'active_company')}</label>
                <button
                  type="button"
                  onClick={() => setShowNewCompanyForm(true)}
                  className="inline-flex items-center gap-0.5 text-[11px] text-emerald-700 hover:underline cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>{tr(uiLang, 'new_company')}</span>
                </button>
              </div>
              <select
                value={activeCompany.company.id}
                onChange={(e) => {
                  setSelectedCompanyId(Number(e.target.value));
                  setSelectedStoreId('all');
                }}
                className="w-full px-2.5 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-slate-50 text-slate-900"
              >
                {companies.map((c) => (
                  <option key={c.company.id} value={c.company.id}>
                    {c.company.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                {tr(uiLang, 'store_scope')}
              </label>
              <select
                value={selectedStoreId}
                onChange={(e) =>
                  setSelectedStoreId(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="all">{tr(uiLang, 'all_stores')} ({activeCompany.stores.length})</option>
                {activeCompany.stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="space-y-1">
            {navItems
              .filter((item) => item.visible)
              .map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-200 space-y-3 text-xs">
          <div>
            <p className="font-medium text-slate-900 truncate">{userProfile?.fullName}</p>
            <p className="text-[11px] text-slate-500 truncate">
              {activeCompany.role} · {userProfile?.email}
            </p>
          </div>
          <button
            type="button"
            onClick={() => logOut()}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{tr(uiLang, 'sign_out')}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="bg-white border-b border-slate-200 px-4 lg:px-6 py-3 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-slate-500 truncate hidden sm:block">
              <span>{activeCompany.company.name}</span>
              <span className="mx-1.5">/</span>
              <span className="font-medium text-slate-900">
                {activeStore ? activeStore.name : tr(uiLang, 'all_stores')}
              </span>
            </div>
          </div>

          {/* Global Search */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={tr(uiLang, 'search_placeholder')}
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            {searchResults && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg p-3 z-50 text-xs space-y-2 max-h-80 overflow-y-auto">
                <div className="flex justify-between items-center pb-1 border-b border-slate-100">
                  <span className="font-semibold text-slate-700">Résultats rapides</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults(null);
                    }}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {tr(uiLang, 'close')}
                  </button>
                </div>
                {searchResults.products.map((p) => (
                  <button
                    key={`sp-${p.id}`}
                    type="button"
                    onClick={() => {
                      setActiveTab('catalog');
                      setSearchResults(null);
                    }}
                    className="w-full text-left py-1 hover:bg-slate-50 flex justify-between cursor-pointer"
                  >
                    <span>Produit : {p.name}</span>
                    <span className="font-mono text-emerald-700">{formatFcfa(p.sellingPrice)}</span>
                  </button>
                ))}
                {searchResults.customers.map((c) => (
                  <button
                    key={`sc-${c.id}`}
                    type="button"
                    onClick={() => {
                      setActiveTab('customers');
                      setSearchResults(null);
                    }}
                    className="w-full text-left py-1 hover:bg-slate-50 flex justify-between cursor-pointer"
                  >
                    <span>Client : {c.name}</span>
                    <span className="font-mono text-slate-500">{c.phone}</span>
                  </button>
                ))}
                {searchResults.sales.map((s) => (
                  <button
                    key={`ss-${s.id}`}
                    type="button"
                    onClick={() => {
                      setActiveTab('pos');
                      setSearchResults(null);
                    }}
                    className="w-full text-left py-1 hover:bg-slate-50 flex justify-between cursor-pointer"
                  >
                    <span>Reçu : {s.receiptNumber}</span>
                    <span className="font-mono">{formatFcfa(s.totalAmount)}</span>
                  </button>
                ))}
                {searchResults.products.length === 0 &&
                  searchResults.customers.length === 0 &&
                  searchResults.sales.length === 0 && (
                    <p className="text-slate-500 py-1">Aucun élément trouvé.</p>
                  )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Online/Offline Sync Indicator */}
            <div
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border ${
                offlineMode || !browserOnline
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
              title={tr(uiLang, offlineMode || !browserOnline ? 'offline_status' : 'online_status')}
            >
              {offlineMode || !browserOnline ? (
                <WifiOff className="w-3.5 h-3.5" />
              ) : (
                <Wifi className="w-3.5 h-3.5" />
              )}
              <span>
                {tr(uiLang, offlineMode || !browserOnline ? 'offline_status' : 'online_status')}
                {offlineQueue.length > 0 ? ` (${offlineQueue.length})` : ''}
              </span>
            </div>

            {/* Independent FR | EN UI Language Toggle */}
            <div className="inline-flex border border-slate-300 rounded-lg overflow-hidden text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => void toggleUiLanguage('fr')}
                className={`px-2 py-1.5 cursor-pointer ${
                  uiLang === 'fr' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                FR
              </button>
              <button
                type="button"
                onClick={() => void toggleUiLanguage('en')}
                className={`px-2 py-1.5 cursor-pointer ${
                  uiLang === 'en' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                EN
              </button>
            </div>

            {/* Notifications Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen(!notifOpen)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <Bell className="w-3.5 h-3.5" />
                <span className="font-mono tabular-nums">{unreadNotifs.length}</span>
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-lg p-4 z-50 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-xs font-semibold text-slate-900">
                      {tr(uiLang, 'notifications')} ({unreadNotifs.length} {tr(uiLang, 'unread')})
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-slate-500 cursor-pointer"
                    >
                      {tr(uiLang, 'close')}
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-slate-500">{tr(uiLang, 'no_notifs')}</p>
                  ) : (
                    <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto text-xs">
                      {notifications.slice(0, 10).map((n) => (
                        <div key={n.id} className={`py-2.5 ${n.isRead ? 'opacity-60' : ''}`}>
                          <p className="font-medium text-slate-900">{n.title}</p>
                          <p className="text-slate-600 mt-0.5">{n.message}</p>
                          <div className="flex items-center justify-between mt-1 text-[11px] text-slate-400">
                            <span>{formatDateTime(n.createdAt)}</span>
                            {!n.isRead && (
                              <button
                                type="button"
                                onClick={() => markNotificationRead(n.id)}
                                className="text-emerald-700 hover:underline cursor-pointer"
                              >
                                {tr(uiLang, 'mark_read')}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              mode={dashboardMode}
              onModeChange={setDashboardMode}
              companyName={activeCompany.company.name}
              selectedStore={activeStore}
              data={dashboardData}
              loading={loadingData}
              canSwitchToOwner={activeCompany.role === 'owner' || activeCompany.role === 'manager'}
            />
          )}

          {activeTab === 'pos' && (
            <PosView
              companyId={activeCompany.company.id}
              companyName={activeCompany.company.name}
              store={posStore}
              products={products}
              customers={customers}
              registers={registers}
              sales={sales}
              allowDiscount={can('pos.discount')}
              allowRefund={can('pos.refund')}
              offlineMode={offlineMode}
              onQueueOfflineSale={(payload) =>
                setOfflineQueue((prev) => [
                  ...prev,
                  {
                    clientOperationId: String(payload['idempotencyKey'] || `off-${Date.now()}`),
                    operationType: 'offline_sale',
                    createdAt: new Date().toISOString(),
                    payload,
                  },
                ])
              }
              onRefresh={refreshCompanyData}
            />
          )}

          {activeTab === 'catalog' && (
            <CatalogView
              companyId={activeCompany.company.id}
              stores={activeCompany.stores}
              categories={categories}
              products={products}
              onRefresh={refreshCompanyData}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryView
              companyId={activeCompany.company.id}
              stores={activeCompany.stores}
              products={products}
              stocks={stocks}
              movements={movements}
              valuation={valuation}
              onRefresh={refreshCompanyData}
            />
          )}

          {activeTab === 'purchasing' && (
            <PurchasingView
              companyId={activeCompany.company.id}
              stores={activeCompany.stores}
              products={products}
              suppliers={suppliers}
              purchaseOrders={purchaseOrders}
              onRefresh={refreshCompanyData}
            />
          )}

          {activeTab === 'customers' && (
            <CustomersView
              companyId={activeCompany.company.id}
              stores={activeCompany.stores}
              customers={customers}
              onRefresh={refreshCompanyData}
            />
          )}

          {activeTab === 'documents' && (
            <DocumentsView
              company={activeCompany.company}
              stores={activeCompany.stores}
              customers={customers}
              products={products}
              uiLang={uiLang}
            />
          )}

          {activeTab === 'intelligence' && (
            <IntelligenceView
              company={activeCompany.company}
              selectedStoreId={selectedStoreId}
              uiLang={uiLang}
              canUseAi={can('ai.use') && hasModule('ai_assistant')}
            />
          )}

          {activeTab === 'cash' && (
            <CashFinanceView
              companyId={activeCompany.company.id}
              companyName={activeCompany.company.name}
              stores={activeCompany.stores}
              selectedStore={activeStore}
              registers={registers}
              cashMovements={cashMovements}
              expenses={expenses}
              dashboard={dashboardData}
              onRefresh={refreshCompanyData}
            />
          )}

          {activeTab === 'org' && (
            <OrganizationSyncView
              companyId={activeCompany.company.id}
              stores={activeCompany.stores}
              members={members}
              auditLogs={auditLogs}
              offlineMode={offlineMode}
              onToggleOfflineMode={() => setOfflineMode((v) => !v)}
              offlineQueue={offlineQueue}
              onClearSyncedOps={(ids) =>
                setOfflineQueue((prev) =>
                  prev.filter((op) => !ids.includes(op.clientOperationId)),
                )
              }
              onRefresh={refreshCompanyData}
            />
          )}

          {activeTab === 'saas' && (
            <SaasComplianceView
              company={activeCompany.company}
              uiLang={uiLang}
              canManageBilling={can('billing.manage')}
              canManageCompany={can('company.manage')}
              onRefresh={async () => {
                await loadProfile();
                await refreshCompanyData();
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
