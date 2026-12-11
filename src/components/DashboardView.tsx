import { Download, FileSpreadsheet, AlertTriangle, TrendingUp, Package, Wallet } from 'lucide-react';
import type { DashboardData, StoreRecord } from '../types/commerce.ts';
import {
  downloadCsv,
  downloadFinanceReportPdf,
  formatDateTime,
  formatFcfa,
} from '../utils/format.ts';

interface DashboardViewProps {
  mode: 'owner' | 'manager';
  onModeChange: (mode: 'owner' | 'manager') => void;
  companyName: string;
  selectedStore: StoreRecord | null;
  data: DashboardData | null;
  loading: boolean;
  canSwitchToOwner: boolean;
}

export function DashboardView({
  mode,
  onModeChange,
  companyName,
  selectedStore,
  data,
  loading,
  canSwitchToOwner,
}: DashboardViewProps) {
  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Aucune donnée disponible pour le moment.
      </div>
    );
  }

  const scopeLabel = selectedStore ? selectedStore.name : 'Toutes les boutiques';
  const maxStoreRev = Math.max(1, ...data.storeComparison.map((s) => s.revenue));

  const handleExportCsv = () => {
    downloadCsv(
      `synthese-boutiques-${Date.now()}.csv`,
      ['Boutique', 'Ville', 'Ventes', 'Chiffre d affaires (FCFA)', 'Marge brute (FCFA)', 'Dépenses (FCFA)', 'Stock coût (FCFA)'],
      data.storeComparison.map((s) => [
        s.storeName,
        s.city,
        s.salesCount,
        s.revenue,
        s.grossProfit,
        s.expenses,
        s.stockValue,
      ]),
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {mode === 'owner' ? 'Vue Globale Propriétaire' : 'Pilotage Opérationnel Gérant'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {companyName} · {scopeLabel} · Devise FCFA
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {canSwitchToOwner && (
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => onModeChange('owner')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'owner'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Espace Propriétaire
              </button>
              <button
                type="button"
                onClick={() => onModeChange('manager')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'manager'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Espace Gérant
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>CSV Boutiques</span>
          </button>

          <button
            type="button"
            onClick={() => downloadFinanceReportPdf(companyName, scopeLabel, data)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Rapport PDF</span>
          </button>
        </div>
      </div>

      {/* KPI Grid with strict separation: CA vs Marge Brute vs Trésorerie vs Stock */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Chiffre d’affaires</span>
            <TrendingUp className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-2">
            {formatFcfa(data.finance.revenue)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {data.finance.salesCount} vente(s) enregistrée(s)
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Marge brute / Bénéfice estimé</span>
            <TrendingUp className="w-4 h-4 text-slate-700" />
          </div>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-2">
            {formatFcfa(data.finance.grossProfit)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Net après dépenses : {formatFcfa(data.finance.estimatedNetProfit)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Flux net de trésorerie</span>
            <Wallet className="w-4 h-4 text-slate-700" />
          </div>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-2">
            {formatFcfa(data.finance.cashflowNet)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Créances : {formatFcfa(data.finance.customerReceivables)} · Dettes : {formatFcfa(data.finance.supplierPayables)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Stock valorisé (coût d’achat)</span>
            <Package className="w-4 h-4 text-slate-700" />
          </div>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-2">
            {formatFcfa(data.finance.stockCostValue)}
          </p>
          <p className="text-xs text-amber-700 mt-1 tabular-nums">
            {data.lowStockAlerts.length} alerte(s) de réapprovisionnement
          </p>
        </div>
      </div>

      {mode === 'owner' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Store Comparison */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Comparaison des boutiques
              </h2>
              <span className="text-xs text-slate-500">
                {data.storeComparison.length} boutique(s) active(s)
              </span>
            </div>

            <div className="space-y-4">
              {data.storeComparison.map((st) => {
                const pct = Math.round((st.revenue / maxStoreRev) * 100);
                return (
                  <div key={st.storeId} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-900">
                        {st.storeName} <span className="text-xs text-slate-500">· {st.city}</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-900 font-semibold">
                        {formatFcfa(st.revenue)}
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-700 rounded-full"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-500 tabular-nums">
                      <span>{st.salesCount} ventes</span>
                      <span>·</span>
                      <span>Marge brute : {formatFcfa(st.grossProfit)}</span>
                      <span>·</span>
                      <span>Stock : {formatFcfa(st.stockValue)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Alerts & Recent Activity */}
          <div className="lg:col-span-4 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Alertes prioritaires
                </h2>
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              </div>
              {data.lowStockAlerts.length === 0 ? (
                <p className="text-xs text-slate-500">Aucune alerte de stock active.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.lowStockAlerts.slice(0, 5).map((al, i) => (
                    <div key={`${al.storeId}-${al.productId}-${i}`} className="py-2.5 text-xs">
                      <p className="font-medium text-slate-900">{al.productName}</p>
                      <p className="text-amber-700 tabular-nums mt-0.5">
                        Stock restant : {al.quantity} (seuil {al.minStockAlert})
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Activité récente sécurisée
              </h2>
              <div className="divide-y divide-slate-100">
                {data.recentAudit.slice(0, 5).map((log) => (
                  <div key={log.id} className="py-2 text-xs">
                    <p className="font-medium text-slate-800">{log.action}</p>
                    <p className="text-slate-500 mt-0.5">
                      {log.userName || 'Système'} · {formatDateTime(log.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* MANAGER DETAILED VIEW */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Produits les plus performants
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-left">
                    <th className="py-2 font-medium">Produit</th>
                    <th className="py-2 font-medium text-right">Qté</th>
                    <th className="py-2 font-medium text-right">CA</th>
                    <th className="py-2 font-medium text-right">Marge</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.manager.topProducts.map((p) => (
                    <tr key={p.productId} className="hover:bg-slate-50">
                      <td className="py-2.5 font-medium text-slate-900">{p.name}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{p.qtySold}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{formatFcfa(p.revenue)}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-emerald-700">
                        {formatFcfa(p.profit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Produits à rotation faible
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-left">
                    <th className="py-2 font-medium">Produit</th>
                    <th className="py-2 font-medium text-right">Qté vendue</th>
                    <th className="py-2 font-medium text-right">CA généré</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.manager.slowProducts.map((p) => (
                    <tr key={p.productId} className="hover:bg-slate-50">
                      <td className="py-2.5 font-medium text-slate-900">{p.name}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{p.qtySold}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{formatFcfa(p.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Derniers mouvements de stock
            </h2>
            <div className="divide-y divide-slate-100 text-xs">
              {data.manager.recentMovements.slice(0, 7).map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-medium text-slate-900">{m.productName}</p>
                    <p className="text-slate-500">{m.reason}</p>
                  </div>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      m.quantityDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Sessions de caisse &amp; Écarts
            </h2>
            {data.manager.registers.length === 0 ? (
              <p className="text-xs text-slate-500">Aucune session de caisse ouverte.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {data.manager.registers.map((r) => (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-medium text-slate-900">
                        {r.name} · {r.status === 'open' ? 'Ouverte' : 'Fermée'}
                      </p>
                      <p className="text-slate-500">
                        Ouverture : {formatDateTime(r.openedAt)}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <p className="font-semibold text-slate-900">{formatFcfa(r.expectedBalance)}</p>
                      {r.discrepancy !== null && r.discrepancy !== undefined && (
                        <p className={r.discrepancy === 0 ? 'text-emerald-700' : 'text-red-700'}>
                          Écart : {formatFcfa(r.discrepancy)}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
