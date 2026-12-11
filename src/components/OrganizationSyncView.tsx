import React, { useState } from 'react';
import { Store, Shield, RefreshCw, Smartphone } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { StoreRecord } from '../types/commerce.ts';
import { formatDateTime } from '../utils/format.ts';

interface MemberRow {
  membershipId: number;
  role: string;
  storeIds: number[];
  isActive: boolean;
  email: string;
  fullName: string;
}

interface OfflineQueuedOp {
  clientOperationId: string;
  operationType: 'offline_sale';
  createdAt: string;
  payload: Record<string, unknown>;
}

interface OrganizationSyncViewProps {
  companyId: number;
  stores: StoreRecord[];
  members: MemberRow[];
  auditLogs: Array<{
    id: number;
    action: string;
    entityType: string;
    createdAt: string;
    userName: string | null;
    userEmail: string | null;
  }>;
  offlineMode: boolean;
  onToggleOfflineMode: () => void;
  offlineQueue: OfflineQueuedOp[];
  onClearSyncedOps: (ids: string[]) => void;
  onRefresh: () => Promise<void>;
}

export function OrganizationSyncView({
  companyId,
  stores,
  members,
  auditLogs,
  offlineMode,
  onToggleOfflineMode,
  offlineQueue,
  onClearSyncedOps,
  onRefresh,
}: OrganizationSyncViewProps) {
  const [storeName, setStoreName] = useState('');
  const [storeCity, setStoreCity] = useState('Lomé');
  const [storeCode, setStoreCode] = useState('');
  const [storeType, setStoreType] = useState<'retail' | 'warehouse' | 'pos'>('retail');
  const [parentWarehouseId, setParentWarehouseId] = useState('');

  const [memberEmail, setMemberEmail] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberRole, setMemberRole] = useState<'manager' | 'cashier' | 'stock_clerk'>('cashier');
  const [memberStoreId, setMemberStoreId] = useState('');

  const [syncLog, setSyncLog] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await authFetch(`/api/companies/${companyId}/stores`, {
      method: 'POST',
      body: JSON.stringify({
        name: storeName,
        city: storeCity,
        code: storeCode,
        storeType,
        parentWarehouseId: parentWarehouseId ? Number(parentWarehouseId) : null,
      }),
    });
    if (res.ok) {
      setStoreName('');
      setStoreCode('');
      await onRefresh();
    } else {
      const data = await res.json();
      setError(data.error || 'Erreur création établissement');
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await authFetch(`/api/companies/${companyId}/members`, {
      method: 'POST',
      body: JSON.stringify({
        email: memberEmail,
        fullName: memberName,
        role: memberRole,
        storeIds: memberStoreId ? [Number(memberStoreId)] : [],
      }),
    });
    if (res.ok) {
      setMemberEmail('');
      setMemberName('');
      await onRefresh();
    } else {
      const data = await res.json();
      setError(data.error || 'Erreur ajout utilisateur');
    }
  };

  const handleSyncOfflineQueue = async () => {
    if (offlineQueue.length === 0 || !stores[0]) return;
    setSyncLog(null);
    const res = await authFetch(`/api/companies/${companyId}/sync/batch`, {
      method: 'POST',
      body: JSON.stringify({
        storeId: Number((offlineQueue[0].payload['storeId'] as number) || stores[0].id),
        operations: offlineQueue,
      }),
    });
    const data = await res.json();
    if (res.ok && Array.isArray(data.results)) {
      const processedIds = data.results
        .filter((r: { status: string }) => r.status === 'processed')
        .map((r: { clientOperationId: string }) => r.clientOperationId);
      onClearSyncedOps(processedIds);
      setSyncLog(
        `Synchronisation terminée : ${processedIds.length}/${offlineQueue.length} opération(s) confirmée(s) par PostgreSQL.`,
      );
      await onRefresh();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Entreprise, Équipe &amp; Sync Mobile Flutter
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Gestion des boutiques, habilitations RBAC par boutique, journal d’audit et passerelle hors-ligne
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Stores */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Store className="w-4 h-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Boutiques de l’entreprise ({stores.length})
            </h2>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            {stores.map((s) => (
              <div key={s.id} className="py-2 flex items-center justify-between">
                <div>
                  <p className="font-medium text-slate-900">{s.name}</p>
                  <p className="text-slate-500">
                    {s.code} · {s.city} ·{' '}
                    <span className="font-mono uppercase">{s.storeType || 'retail'}</span>
                  </p>
                </div>
                {s.isDefault && <span className="text-emerald-700 font-medium">Principale</span>}
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateStore} className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
            <input
              required
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              placeholder="Nom établissement"
              className="col-span-2 px-3 py-2 border border-slate-300 rounded-lg"
            />
            <input
              value={storeCode}
              onChange={(e) => setStoreCode(e.target.value)}
              placeholder="Code (ex: SOK-01)"
              className="px-3 py-2 font-mono border border-slate-300 rounded-lg"
            />
            <input
              value={storeCity}
              onChange={(e) => setStoreCity(e.target.value)}
              placeholder="Ville"
              className="px-3 py-2 border border-slate-300 rounded-lg"
            />
            <select
              value={storeType}
              onChange={(e) => setStoreType(e.target.value as 'retail' | 'warehouse' | 'pos')}
              className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="retail">Boutique (Retail)</option>
              <option value="warehouse">Entrepôt central</option>
              <option value="pos">Point de vente (POS)</option>
            </select>
            <select
              value={parentWarehouseId}
              onChange={(e) => setParentWarehouseId(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Entrepôt source (opt.)</option>
              {stores
                .filter((st) => st.storeType === 'warehouse')
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
            </select>
            <button
              type="submit"
              className="col-span-3 px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              Ajouter un établissement
            </button>
          </form>
        </div>

        {/* Team & RBAC */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Utilisateurs &amp; Permissions ({members.length})
            </h2>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            {members.map((m) => (
              <div key={m.membershipId} className="py-2 flex items-center justify-between">
                <div>
                  <p className="font-medium text-slate-900">{m.fullName}</p>
                  <p className="text-slate-500">{m.email}</p>
                </div>
                <div className="text-right">
                  <span className="font-mono font-medium text-slate-800">{m.role}</span>
                  <p className="text-[11px] text-slate-500">
                    {m.storeIds.length === 0 ? 'Toutes boutiques' : `${m.storeIds.length} boutique(s)`}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddMember} className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
            <input
              required
              type="email"
              value={memberEmail}
              onChange={(e) => setMemberEmail(e.target.value)}
              placeholder="Email collaborateur"
              className="px-3 py-2 border border-slate-300 rounded-lg"
            />
            <input
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
              placeholder="Nom complet"
              className="px-3 py-2 border border-slate-300 rounded-lg"
            />
            <select
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value as 'manager' | 'cashier' | 'stock_clerk')}
              className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="manager">Gérant (Manager)</option>
              <option value="cashier">Caissier (POS)</option>
              <option value="stock_clerk">Magasinier (Stocks)</option>
            </select>
            <select
              value={memberStoreId}
              onChange={(e) => setMemberStoreId(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Toutes les boutiques</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  Uniquement : {s.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="col-span-2 px-4 py-2 font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Habiliter le collaborateur
            </button>
          </form>
        </div>
      </div>

      {/* Offline / Flutter Sync Bridge */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-emerald-700" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Passerelle Hors-Ligne &amp; Prêt pour Flutter
              </h2>
              <p className="text-xs text-slate-500">
                Le serveur PostgreSQL reste la source de vérité · Idempotence par clientOperationId
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onToggleOfflineMode}
              className={`px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                offlineMode
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              {offlineMode ? 'Désactiver simulation hors-ligne' : 'Simuler mode hors-ligne POS'}
            </button>
            <button
              type="button"
              onClick={handleSyncOfflineQueue}
              disabled={offlineQueue.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Synchroniser ({offlineQueue.length})</span>
            </button>
          </div>
        </div>

        {syncLog && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
            {syncLog}
          </div>
        )}

        {offlineQueue.length > 0 && (
          <div className="divide-y divide-slate-100 text-xs">
            {offlineQueue.map((op) => (
              <div key={op.clientOperationId} className="py-2 flex justify-between">
                <span className="font-mono text-slate-800">{op.clientOperationId}</span>
                <span className="text-amber-700 font-medium">
                  En attente de confirmation serveur · {formatDateTime(op.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Audit Log */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Journal d’audit des actions sensibles
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-left">
                <th className="py-2 font-medium">Horodatage</th>
                <th className="py-2 font-medium">Action</th>
                <th className="py-2 font-medium">Entité</th>
                <th className="py-2 font-medium">Utilisateur</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.slice(0, 20).map((log) => (
                <tr key={log.id}>
                  <td className="py-2 text-slate-500">{formatDateTime(log.createdAt)}</td>
                  <td className="py-2 font-mono font-medium text-slate-900">{log.action}</td>
                  <td className="py-2 text-slate-600">{log.entityType}</td>
                  <td className="py-2 text-slate-700">{log.userName || log.userEmail || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
