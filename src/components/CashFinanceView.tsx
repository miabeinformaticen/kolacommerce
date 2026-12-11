import React, { useState } from 'react';
import { Wallet, Lock, Unlock, Download } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  CashRegisterRecord,
  DashboardData,
  StoreRecord,
} from '../types/commerce.ts';
import {
  downloadCsv,
  downloadFinanceReportPdf,
  formatDateTime,
  formatFcfa,
} from '../utils/format.ts';

interface CashFinanceViewProps {
  companyId: number;
  companyName: string;
  stores: StoreRecord[];
  selectedStore: StoreRecord | null;
  registers: CashRegisterRecord[];
  cashMovements: Array<{
    id: number;
    type: string;
    amount: number;
    paymentMethod: string;
    reason: string;
    createdAt: string;
  }>;
  expenses: Array<{
    id: number;
    category: string;
    description: string;
    amount: number;
    paymentMethod: string;
    createdAt: string;
  }>;
  dashboard: DashboardData | null;
  onRefresh: () => Promise<void>;
}

export function CashFinanceView({
  companyId,
  companyName,
  stores,
  selectedStore,
  registers,
  cashMovements,
  expenses,
  dashboard,
  onRefresh,
}: CashFinanceViewProps) {
  const [regStoreId, setRegStoreId] = useState(
    selectedStore ? String(selectedStore.id) : stores[0] ? String(stores[0].id) : '',
  );
  const [openingFloat, setOpeningFloat] = useState('50000');
  const [expCategory, setExpCategory] = useState('Transport & Livraison');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [error, setError] = useState<string | null>(null);

  const openReg = registers.find(
    (r) => r.status === 'open' && (!regStoreId || String(r.storeId) === regStoreId),
  );

  const handleOpenRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await authFetch(`/api/companies/${companyId}/registers/open`, {
      method: 'POST',
      body: JSON.stringify({
        storeId: Number(regStoreId),
        name: 'Caisse Principale',
        openingFloat: Number(openingFloat),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Erreur ouverture de caisse');
      return;
    }
    await onRefresh();
  };

  const handleCloseRegister = async (reg: CashRegisterRecord) => {
    const countedStr = window.prompt(
      `Solde théorique attendu : ${formatFcfa(reg.expectedBalance)}. Saisissez le montant physique compté en caisse (FCFA) :`,
      String(reg.expectedBalance),
    );
    if (countedStr === null) return;
    const res = await authFetch(`/api/companies/${companyId}/registers/${reg.id}/close`, {
      method: 'POST',
      body: JSON.stringify({
        countedBalance: Number(countedStr),
        closingNotes: 'Clôture fin de journée',
      }),
    });
    if (res.ok) await onRefresh();
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await authFetch(`/api/companies/${companyId}/expenses`, {
      method: 'POST',
      body: JSON.stringify({
        storeId: Number(regStoreId),
        registerId: openReg?.id ?? null,
        category: expCategory,
        description: expDesc,
        amount: Number(expAmount),
        paymentMethod: 'cash',
      }),
    });
    if (res.ok) {
      setExpDesc('');
      setExpAmount('');
      await onRefresh();
    } else {
      const data = await res.json();
      setError(data.error || 'Erreur enregistrement dépense');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Caisse &amp; Finances</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Ouverture / clôture avec calcul d’écart · Dépenses · Séparation CA / Marge / Trésorerie
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `tresorerie-${Date.now()}.csv`,
                ['Date', 'Type', 'Mode', 'Montant (FCFA)', 'Motif'],
                cashMovements.map((m) => [
                  formatDateTime(m.createdAt),
                  m.type,
                  m.paymentMethod,
                  m.amount,
                  m.reason,
                ]),
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV Trésorerie</span>
          </button>
          {dashboard && (
            <button
              type="button"
              onClick={() =>
                downloadFinanceReportPdf(
                  companyName,
                  selectedStore ? selectedStore.name : 'Toutes les boutiques',
                  dashboard,
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Rapport Financier PDF</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Strict financial separation panel */}
      {dashboard && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-4">
            Indicateurs financiers (sans confusion comptable)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-slate-500">Chiffre d’affaires (Ventes)</p>
              <p className="font-mono tabular-nums text-base font-bold text-slate-900 mt-1">
                {formatFcfa(dashboard.finance.revenue)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-slate-500">Coût des marchandises (COGS)</p>
              <p className="font-mono tabular-nums text-base font-bold text-slate-900 mt-1">
                {formatFcfa(dashboard.finance.costOfGoodsSold)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
              <p className="text-emerald-800">Marge brute commerciale</p>
              <p className="font-mono tabular-nums text-base font-bold text-emerald-900 mt-1">
                {formatFcfa(dashboard.finance.grossProfit)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-slate-500">Dépenses d’exploitation</p>
              <p className="font-mono tabular-nums text-base font-bold text-red-700 mt-1">
                {formatFcfa(dashboard.finance.totalExpenses)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-slate-500">Flux net de trésorerie</p>
              <p className="font-mono tabular-nums text-base font-bold text-slate-900 mt-1">
                {formatFcfa(dashboard.finance.cashflowNet)}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Cash Register Session Management */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-emerald-700" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                Gestion de caisse
              </h2>
            </div>
            <select
              value={regStoreId}
              onChange={(e) => setRegStoreId(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {openReg ? (
            <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-emerald-900 flex items-center gap-1.5">
                  <Unlock className="w-3.5 h-3.5" />
                  {openReg.name} — Session ouverte
                </span>
                <span className="font-mono text-emerald-800">{formatDateTime(openReg.openedAt)}</span>
              </div>
              <div className="flex justify-between">
                <span>Fonds initial :</span>
                <span className="font-mono tabular-nums">{formatFcfa(openReg.openingFloat)}</span>
              </div>
              <div className="flex justify-between font-bold text-sm text-emerald-950">
                <span>Solde théorique en caisse :</span>
                <span className="font-mono tabular-nums">{formatFcfa(openReg.expectedBalance)}</span>
              </div>
              <button
                type="button"
                onClick={() => handleCloseRegister(openReg)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Fermer &amp; compter la caisse</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleOpenRegister} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Fonds de caisse initial (FCFA)
                </label>
                <input
                  type="number"
                  min={0}
                  value={openingFloat}
                  onChange={(e) => setOpeningFloat(e.target.value)}
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                Ouvrir la caisse
              </button>
            </form>
          )}
        </div>

        {/* Operating Expense */}
        <form
          onSubmit={handleAddExpense}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">
            Enregistrer un décaissement / dépense
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <select
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="Transport & Livraison">Transport &amp; Livraison</option>
              <option value="Électricité / CEET">Électricité / CEET</option>
              <option value="Loyer boutique">Loyer boutique</option>
              <option value="Télécom & Internet">Télécom &amp; Internet</option>
              <option value="Fournitures">Fournitures</option>
            </select>
            <input
              required
              type="number"
              min={1}
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
              placeholder="Montant FCFA"
              className="px-3 py-2 font-mono border border-slate-300 rounded-lg"
            />
            <input
              required
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
              placeholder="Description de la dépense"
              className="col-span-2 px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
          >
            Enregistrer la dépense
          </button>
        </form>
      </div>

      {/* Cash Movements & Expenses History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Mouvements de trésorerie
          </h2>
          <div className="divide-y divide-slate-100 text-xs max-h-72 overflow-y-auto">
            {cashMovements.map((m) => (
              <div key={m.id} className="py-2 flex items-center justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">{m.reason}</p>
                  <p className="text-slate-500">
                    {m.paymentMethod.toUpperCase()} · {formatDateTime(m.createdAt)}
                  </p>
                </div>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    m.amount >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {m.amount >= 0 ? `+${formatFcfa(m.amount)}` : formatFcfa(m.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Dépenses récentes ({expenses.length})
          </h2>
          <div className="divide-y divide-slate-100 text-xs max-h-72 overflow-y-auto">
            {expenses.map((ex) => (
              <div key={ex.id} className="py-2 flex items-center justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">{ex.description}</p>
                  <p className="text-slate-500">
                    {ex.category} · {formatDateTime(ex.createdAt)}
                  </p>
                </div>
                <span className="font-mono tabular-nums font-semibold text-red-700">
                  -{formatFcfa(ex.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
