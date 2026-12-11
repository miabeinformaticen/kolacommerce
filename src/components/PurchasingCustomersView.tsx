import React, { useState } from 'react';
import { Plus, Truck, Users, CheckCircle2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  CustomerRecord,
  ProductRecord,
  PurchaseOrderRecord,
  StoreRecord,
  SupplierRecord,
} from '../types/commerce.ts';
import { formatDateTime, formatFcfa } from '../utils/format.ts';

interface PurchasingViewProps {
  companyId: number;
  stores: StoreRecord[];
  products: ProductRecord[];
  suppliers: SupplierRecord[];
  purchaseOrders: PurchaseOrderRecord[];
  onRefresh: () => Promise<void>;
}

export function PurchasingView({
  companyId,
  stores,
  products,
  suppliers,
  purchaseOrders,
  onRefresh,
}: PurchasingViewProps) {
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [poStoreId, setPoStoreId] = useState(stores[0] ? String(stores[0].id) : '');
  const [poSupplierId, setPoSupplierId] = useState(suppliers[0] ? String(suppliers[0].id) : '');
  const [poProductId, setPoProductId] = useState(products[0] ? String(products[0].id) : '');
  const [poQty, setPoQty] = useState('10');
  const [poUnitCost, setPoUnitCost] = useState('10000');
  const [error, setError] = useState<string | null>(null);

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await authFetch(`/api/companies/${companyId}/suppliers`, {
      method: 'POST',
      body: JSON.stringify({ name: supName, phone: supPhone }),
    });
    if (res.ok) {
      setSupName('');
      setSupPhone('');
      await onRefresh();
    } else {
      const data = await res.json();
      setError(data.error || 'Erreur création fournisseur');
    }
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await authFetch(`/api/companies/${companyId}/purchase-orders`, {
      method: 'POST',
      body: JSON.stringify({
        storeId: Number(poStoreId),
        supplierId: Number(poSupplierId),
        items: [
          {
            productId: Number(poProductId),
            orderedQty: Number(poQty),
            unitCost: Number(poUnitCost),
          },
        ],
      }),
    });
    if (res.ok) {
      await onRefresh();
    } else {
      const data = await res.json();
      setError(data.error || 'Erreur bon de commande');
    }
  };

  const handleReceivePo = async (poId: number) => {
    const res = await authFetch(`/api/companies/${companyId}/purchase-orders/${poId}/receive`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    if (res.ok) await onRefresh();
  };

  const handlePaySupplier = async (sup: SupplierRecord) => {
    if (sup.balanceOwed <= 0 || !stores[0]) return;
    const amtStr = window.prompt(
      `Montant du règlement à ${sup.name} (dette actuelle : ${formatFcfa(sup.balanceOwed)}) :`,
      String(sup.balanceOwed),
    );
    if (!amtStr) return;
    const res = await authFetch(`/api/companies/${companyId}/supplier-payments`, {
      method: 'POST',
      body: JSON.stringify({
        storeId: stores[0].id,
        supplierId: sup.id,
        amount: Number(amtStr),
        paymentMethod: 'cash',
      }),
    });
    if (res.ok) await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Achats &amp; Fournisseurs</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Bons de commande, réceptions partielles ou complètes, dettes et règlements fournisseurs
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleCreateSupplier}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Truck className="w-4 h-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Ajouter un fournisseur
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <input
              required
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              placeholder="Raison sociale fournisseur"
              className="px-3 py-2 border border-slate-300 rounded-lg"
            />
            <input
              value={supPhone}
              onChange={(e) => setSupPhone(e.target.value)}
              placeholder="+228 90 ..."
              className="px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Enregistrer le fournisseur</span>
          </button>
        </form>

        <form
          onSubmit={handleCreatePo}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">
            Nouveau bon de commande
          </h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <select
              value={poStoreId}
              onChange={(e) => setPoStoreId(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={poSupplierId}
              onChange={(e) => setPoSupplierId(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={poProductId}
              onChange={(e) => setPoProductId(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={1}
                value={poQty}
                onChange={(e) => setPoQty(e.target.value)}
                placeholder="Qté"
                className="px-2 py-2 font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min={0}
                value={poUnitCost}
                onChange={(e) => setPoUnitCost(e.target.value)}
                placeholder="Coût U."
                className="px-2 py-2 font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={suppliers.length === 0 || products.length === 0}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
          >
            Créer le bon de commande
          </button>
        </form>
      </div>

      {/* Suppliers Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Fournisseurs &amp; Soldes dus
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-left">
                <th className="py-2 font-medium">Fournisseur</th>
                <th className="py-2 font-medium">Téléphone</th>
                <th className="py-2 font-medium text-right">Dette à régler</th>
                <th className="py-2 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {suppliers.map((s) => (
                <tr key={s.id}>
                  <td className="py-2.5 font-medium text-slate-900">{s.name}</td>
                  <td className="py-2.5 text-slate-600 font-mono">{s.phone || '—'}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-amber-700">
                    {formatFcfa(s.balanceOwed)}
                  </td>
                  <td className="py-2.5 text-right">
                    {s.balanceOwed > 0 && (
                      <button
                        type="button"
                        onClick={() => handlePaySupplier(s)}
                        className="text-emerald-700 hover:underline font-medium cursor-pointer"
                      >
                        Régler
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Purchase Orders Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900">Bons de commande</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-left">
                <th className="py-2 font-medium">Numéro</th>
                <th className="py-2 font-medium">Fournisseur</th>
                <th className="py-2 font-medium">Statut</th>
                <th className="py-2 font-medium text-right">Montant total</th>
                <th className="py-2 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchaseOrders.map((po) => (
                <tr key={po.id}>
                  <td className="py-2.5 font-mono font-medium text-slate-900">{po.poNumber}</td>
                  <td className="py-2.5 text-slate-700">{po.supplierName}</td>
                  <td className="py-2.5">
                    <span
                      className={
                        po.status === 'received'
                          ? 'text-emerald-700 font-medium'
                          : 'text-amber-700 font-medium'
                      }
                    >
                      {po.status === 'received' ? 'Réceptionné' : po.status}
                    </span>
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums">
                    {formatFcfa(po.totalAmount)}
                  </td>
                  <td className="py-2.5 text-right">
                    {po.status !== 'received' && po.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => handleReceivePo(po.id)}
                        className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Réceptionner en stock</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface CustomersViewProps {
  companyId: number;
  stores: StoreRecord[];
  customers: CustomerRecord[];
  onRefresh: () => Promise<void>;
}

export function CustomersView({
  companyId,
  stores,
  customers,
  onRefresh,
}: CustomersViewProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<'individual' | 'business'>('individual');
  const [phone, setPhone] = useState('');
  const [creditLimit, setCreditLimit] = useState('50000');
  const [notes, setNotes] = useState('');
  const [historyCustomer, setHistoryCustomer] = useState<CustomerRecord | null>(null);
  const [historySales, setHistorySales] = useState<Array<{
    id: number;
    receiptNumber: string;
    totalAmount: number;
    status: string;
    createdAt: string;
  }>>([]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch(`/api/companies/${companyId}/customers`, {
      method: 'POST',
      body: JSON.stringify({ name, type, phone, notes, creditLimit: Number(creditLimit || 0) }),
    });
    if (res.ok) {
      setName('');
      setPhone('');
      setNotes('');
      await onRefresh();
    }
  };

  const handleSendReminder = async (customer: CustomerRecord) => {
    const res = await authFetch(`/api/v1/companies/${companyId}/customers/${customer.id}/remind`, {
      method: 'POST',
      body: JSON.stringify({ channel: 'sms_whatsapp' }),
    });
    if (res.ok) await onRefresh();
  };

  const handleRepayCredit = async (customer: CustomerRecord) => {
    if (customer.creditBalance <= 0 || !stores[0]) return;
    const amtStr = window.prompt(
      `Encaisser créance pour ${customer.name} (solde dû : ${formatFcfa(customer.creditBalance)}) :`,
      String(customer.creditBalance),
    );
    if (!amtStr) return;
    const res = await authFetch(`/api/companies/${companyId}/customers/${customer.id}/repay`, {
      method: 'POST',
      body: JSON.stringify({
        storeId: stores[0].id,
        amount: Number(amtStr),
        paymentMethod: 'cash',
      }),
    });
    if (res.ok) await onRefresh();
  };

  const viewHistory = async (customer: CustomerRecord) => {
    setHistoryCustomer(customer);
    const res = await authFetch(`/api/companies/${companyId}/customers/${customer.id}/history`);
    if (res.ok) {
      const data = await res.json();
      setHistorySales(data.sales ?? []);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Clients, Créances &amp; Fidélité
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Particuliers et comptes professionnels · Suivi des encours et points de fidélité
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 text-xs items-end"
      >
        <div className="sm:col-span-2">
          <label className="block font-medium text-slate-700 mb-1">Nom / Entreprise *</label>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">Catégorie</label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'individual' | 'business')}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
          >
            <option value="individual">Particulier</option>
            <option value="business">Professionnel</option>
          </select>
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">Téléphone</label>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+228 ..."
            className="w-full px-3 py-2 border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">Plafond crédit</label>
          <input
            type="number"
            min={0}
            value={creditLimit}
            onChange={(e) => setCreditLimit(e.target.value)}
            className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
        >
          Ajouter client
        </button>
      </form>

      {historyCustomer && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Historique des achats — {historyCustomer.name}
            </h3>
            <button
              type="button"
              onClick={() => setHistoryCustomer(null)}
              className="text-xs text-slate-500 cursor-pointer"
            >
              Fermer
            </button>
          </div>
          {historySales.length === 0 ? (
            <p className="text-xs text-slate-500">Aucun achat enregistré.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {historySales.map((s) => (
                <div key={s.id} className="py-2 flex justify-between">
                  <span className="font-mono">{s.receiptNumber}</span>
                  <span>{formatDateTime(s.createdAt)}</span>
                  <span className="font-mono font-semibold">{formatFcfa(s.totalAmount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center gap-2 mb-3">
          <Users className="w-4 h-4 text-emerald-700" />
          <h2 className="font-display text-base font-semibold text-slate-900">Répertoire clients</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-left">
                <th className="py-2 font-medium">Client</th>
                <th className="py-2 font-medium">Type</th>
                <th className="py-2 font-medium">Téléphone</th>
                <th className="py-2 font-medium text-right">Points fidélité</th>
                <th className="py-2 font-medium text-right">Total achats</th>
                <th className="py-2 font-medium text-right">Créance due</th>
                <th className="py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {customers.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="py-2.5 font-medium text-slate-900">{c.name}</td>
                  <td className="py-2.5 text-slate-600">
                    {c.type === 'business' ? 'Professionnel' : 'Particulier'}
                  </td>
                  <td className="py-2.5 font-mono text-slate-600">{c.phone || '—'}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{c.loyaltyPoints} pts</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">
                    {formatFcfa(c.totalSpent)}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-amber-700">
                    {formatFcfa(c.creditBalance)}
                    {c.creditLimit && c.creditLimit > 0 ? (
                      <span className="block text-[10px] font-normal text-slate-400">
                        Plafond : {formatFcfa(c.creditLimit)}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2.5 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => viewHistory(c)}
                        className="text-slate-700 hover:underline cursor-pointer"
                      >
                        Historique
                      </button>
                      {c.creditBalance > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSendReminder(c)}
                            className="text-amber-700 hover:underline cursor-pointer"
                          >
                            Relancer
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRepayCredit(c)}
                            className="text-emerald-700 hover:underline font-medium cursor-pointer"
                          >
                            Encaisser
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
