import React, { useState } from 'react';
import { Download, Upload, Plus, History, ArrowRightLeft, ClipboardCheck, QrCode } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  CategoryRecord,
  ProductRecord,
  StockMovementRow,
  StockRow,
  StoreRecord,
} from '../types/commerce.ts';
import { downloadCsv, formatDateTime, formatFcfa } from '../utils/format.ts';

interface CatalogViewProps {
  companyId: number;
  stores: StoreRecord[];
  categories: CategoryRecord[];
  products: ProductRecord[];
  onRefresh: () => Promise<void>;
}

export function CatalogView({
  companyId,
  stores,
  categories,
  products,
  onRefresh,
}: CatalogViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [unit, setUnit] = useState('unité');
  const [costPrice, setCostPrice] = useState('1000');
  const [sellingPrice, setSellingPrice] = useState('1500');
  const [minStockAlert, setMinStockAlert] = useState('5');
  const [initialStoreId, setInitialStoreId] = useState(stores[0] ? String(stores[0].id) : '');
  const [initialQty, setInitialQty] = useState('0');
  const [priceHistory, setPriceHistory] = useState<Array<{
    id: number;
    oldSellingPrice: number;
    newSellingPrice: number;
    reason: string;
    createdAt: string;
  }> | null>(null);
  const [historyProductName, setHistoryProductName] = useState('');
  const [qrPreview, setQrPreview] = useState<{ name: string; sku: string; qrDataUrl: string } | null>(null);
  const [priceStoreId, setPriceStoreId] = useState(stores[0] ? String(stores[0].id) : '');
  const [error, setError] = useState<string | null>(null);

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await authFetch(`/api/companies/${companyId}/products`, {
        method: 'POST',
        body: JSON.stringify({
          name,
          sku,
          barcode,
          categoryId: categoryId ? Number(categoryId) : null,
          unit,
          costPrice: Number(costPrice),
          sellingPrice: Number(sellingPrice),
          minStockAlert: Number(minStockAlert),
          initialStockStoreId: initialStoreId ? Number(initialStoreId) : undefined,
          initialStockQty: Number(initialQty),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur création produit');
      setShowForm(false);
      setName('');
      setSku('');
      setBarcode('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    }
  };

  const handleQuickPriceUpdate = async (product: ProductRecord) => {
    const newPriceStr = window.prompt(
      `Nouveau prix de vente (FCFA) pour "${product.name}" :`,
      String(product.sellingPrice),
    );
    if (!newPriceStr) return;
    const nextSell = Number(newPriceStr);
    if (!Number.isFinite(nextSell) || nextSell < 0) return;

    const res = await authFetch(`/api/companies/${companyId}/products/${product.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        sellingPrice: nextSell,
        priceChangeReason: 'Ajustement tarifaire manuel',
      }),
    });
    if (res.ok) await onRefresh();
  };

  const loadPriceHistory = async (product: ProductRecord) => {
    setHistoryProductName(product.name);
    const res = await authFetch(`/api/companies/${companyId}/products/${product.id}/price-history`);
    if (res.ok) {
      const data = await res.json();
      setPriceHistory(data.history ?? []);
    }
  };

  const handleLoadProductQr = async (product: ProductRecord) => {
    const res = await authFetch(`/api/v1/companies/${companyId}/products/${product.id}/qr`);
    if (res.ok) {
      const data = await res.json();
      setQrPreview({ name: product.name, sku: product.sku, qrDataUrl: data.qrDataUrl });
    }
  };

  const handleSetStorePrice = async (product: ProductRecord) => {
    if (!priceStoreId) return;
    const storeName = stores.find((s) => String(s.id) === priceStoreId)?.name ?? 'Boutique';
    const current =
      product.storePrices?.find((sp) => String(sp.storeId) === priceStoreId)?.sellingPrice ??
      product.sellingPrice;
    const nextStr = window.prompt(
      `Tarif spécifique "${storeName}" pour ${product.name} (FCFA) :`,
      String(current),
    );
    if (!nextStr) return;
    const sellingPrice = Math.max(0, Math.round(Number(nextStr)));
    const res = await authFetch(`/api/v1/companies/${companyId}/stores/${priceStoreId}/prices`, {
      method: 'PUT',
      body: JSON.stringify({ productId: product.id, sellingPrice }),
    });
    if (res.ok) await onRefresh();
  };

  const handleExportCsv = () => {
    downloadCsv(
      `catalogue-produits-${Date.now()}.csv`,
      ['SKU', 'Code-barres', 'Nom', 'Catégorie', 'Unité', 'Prix achat', 'Prix vente', 'Stock total'],
      products.map((p) => [
        p.sku,
        p.barcode,
        p.name,
        p.categoryName,
        p.unit,
        p.costPrice,
        p.sellingPrice,
        p.totalQuantity,
      ]),
    );
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return;
    const sep = lines[0].includes(';') ? ';' : ',';
    const rows = lines.slice(1).map((line) => {
      const cols = line.split(sep).map((c) => c.replace(/^"|"$/g, '').trim());
      return {
        sku: cols[0],
        barcode: cols[1],
        name: cols[2],
        unit: cols[4] || 'unité',
        costPrice: Number(cols[5] || 0),
        sellingPrice: Number(cols[6] || 0),
      };
    });
    const res = await authFetch(`/api/companies/${companyId}/products/import-csv`, {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
    if (res.ok) await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Catalogue &amp; Tarifs</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {products.length} référence(s) · Prix exprimés en FCFA · Historique tarifaire audité
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0">
            <Upload className="w-3.5 h-3.5" />
            <span>Importer CSV</span>
            <input type="file" accept=".csv" onChange={handleImportCsv} className="hidden" />
          </label>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exporter CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setShowForm(!showForm)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nouveau produit</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
          {error}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleCreateProduct}
          className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Nom du produit *</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">SKU</label>
            <input
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="Auto si vide"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Code-barres</label>
            <input
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Général</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Unité</label>
            <input
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Prix d’achat (FCFA)</label>
            <input
              type="number"
              min={0}
              value={costPrice}
              onChange={(e) => setCostPrice(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Prix de vente (FCFA)</label>
            <input
              type="number"
              min={0}
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Seuil alerte stock</label>
            <input
              type="number"
              min={0}
              value={minStockAlert}
              onChange={(e) => setMinStockAlert(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Boutique stock initial</label>
            <select
              value={initialStoreId}
              onChange={(e) => setInitialStoreId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Quantité initiale</label>
            <input
              type="number"
              min={0}
              value={initialQty}
              onChange={(e) => setInitialQty(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              Enregistrer
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3 py-2 text-xs text-slate-600 cursor-pointer"
            >
              Annuler
            </button>
          </div>
        </form>
      )}

      {qrPreview && (
        <div className="bg-white border border-emerald-200 rounded-xl p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img src={qrPreview.qrDataUrl} alt={qrPreview.sku} className="w-20 h-20 border border-slate-200 rounded-lg" />
            <div className="text-xs">
              <p className="font-semibold text-slate-900">{qrPreview.name}</p>
              <p className="font-mono text-slate-500">SKU : {qrPreview.sku}</p>
              <a
                href={qrPreview.qrDataUrl}
                download={`qr-${qrPreview.sku}.png`}
                className="inline-block mt-1 text-emerald-700 hover:underline font-medium"
              >
                Télécharger étiquette QR
              </a>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setQrPreview(null)}
            className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            Fermer
          </button>
        </div>
      )}

      {stores.length > 1 && (
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-slate-600 font-medium">
            Tarification par établissement (optionnel) :
          </span>
          <select
            value={priceStoreId}
            onChange={(e) => setPriceStoreId(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded-lg bg-slate-50"
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {priceHistory && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Historique des prix — {historyProductName}
            </h3>
            <button
              type="button"
              onClick={() => setPriceHistory(null)}
              className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Fermer
            </button>
          </div>
          {priceHistory.length === 0 ? (
            <p className="text-xs text-slate-500">Aucune modification tarifaire enregistrée.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {priceHistory.map((h) => (
                <div key={h.id} className="py-2 flex justify-between">
                  <span>
                    {formatFcfa(h.oldSellingPrice)} → <strong>{formatFcfa(h.newSellingPrice)}</strong> ({h.reason})
                  </span>
                  <span className="text-slate-500">{formatDateTime(h.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 text-left">
                <th className="py-3 px-4 font-medium">SKU</th>
                <th className="py-3 px-4 font-medium">Produit</th>
                <th className="py-3 px-4 font-medium">Catégorie</th>
                <th className="py-3 px-4 font-medium text-right">Coût d’achat</th>
                <th className="py-3 px-4 font-medium text-right">Prix vente</th>
                <th className="py-3 px-4 font-medium text-right">Stock total</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono text-slate-600">{p.sku}</td>
                  <td className="py-3 px-4 font-medium text-slate-900">
                    {p.name}
                    {p.barcode && (
                      <span className="block text-[11px] font-mono text-slate-400">{p.barcode}</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-slate-600">{p.categoryName}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatFcfa(p.costPrice)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {formatFcfa(p.storeSellingPrice ?? p.sellingPrice)}
                    {p.storePrices && p.storePrices.length > 0 && (
                      <span className="block text-[10px] font-normal text-emerald-700">
                        +{p.storePrices.length} tarif(s) boutique
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {p.totalQuantity} {p.unit}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleQuickPriceUpdate(p)}
                        className="text-emerald-700 hover:underline font-medium cursor-pointer"
                      >
                        Tarif
                      </button>
                      {stores.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleSetStorePrice(p)}
                          className="text-slate-600 hover:underline cursor-pointer"
                        >
                          Prix site
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleLoadProductQr(p)}
                        className="text-slate-500 hover:text-slate-900 cursor-pointer"
                        title="QR Code produit"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => loadPriceHistory(p)}
                        className="text-slate-500 hover:text-slate-900 cursor-pointer"
                        title="Historique prix"
                      >
                        <History className="w-3.5 h-3.5" />
                      </button>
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

interface InventoryViewProps {
  companyId: number;
  stores: StoreRecord[];
  products: ProductRecord[];
  stocks: StockRow[];
  movements: StockMovementRow[];
  valuation: { totalCostValuation: number; totalRetailValuation: number; lowStockCount: number };
  onRefresh: () => Promise<void>;
}

export function InventoryView({
  companyId,
  stores,
  products,
  stocks,
  movements,
  valuation,
  onRefresh,
}: InventoryViewProps) {
  const [adjStoreId, setAdjStoreId] = useState(stores[0] ? String(stores[0].id) : '');
  const [adjProductId, setAdjProductId] = useState(products[0] ? String(products[0].id) : '');
  const [adjType, setAdjType] = useState('in');
  const [adjQty, setAdjQty] = useState('5');
  const [adjReason, setAdjReason] = useState('');

  const [fromStoreId, setFromStoreId] = useState(stores[0] ? String(stores[0].id) : '');
  const [toStoreId, setToStoreId] = useState(stores[1] ? String(stores[1].id) : '');
  const [trProductId, setTrProductId] = useState(products[0] ? String(products[0].id) : '');
  const [trQty, setTrQty] = useState('5');

  const [countStoreId, setCountStoreId] = useState(stores[0] ? String(stores[0].id) : '');
  const [countValues, setCountValues] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const res = await authFetch(`/api/companies/${companyId}/inventory/adjustments`, {
        method: 'POST',
        body: JSON.stringify({
          storeId: Number(adjStoreId),
          productId: Number(adjProductId),
          movementType: adjType,
          quantity: Number(adjQty),
          reason: adjReason,
          idempotencyKey: `adj-${Date.now()}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Échec ajustement');
      setAdjReason('');
      setSuccess('Mouvement de stock enregistré dans le grand livre.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const res = await authFetch(`/api/companies/${companyId}/inventory/transfers`, {
        method: 'POST',
        body: JSON.stringify({
          fromStoreId: Number(fromStoreId),
          toStoreId: Number(toStoreId),
          items: [{ productId: Number(trProductId), quantity: Number(trQty) }],
          notes: 'Transfert inter-boutiques',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Échec transfert');
      setSuccess('Transfert exécuté de manière atomique entre boutiques.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    }
  };

  const handleValidateCount = async () => {
    setError(null);
    setSuccess(null);
    const items = Object.entries(countValues)
      .filter(([, val]) => val !== '')
      .map(([pid, val]) => ({ productId: Number(pid), countedQty: Number(val) }));
    if (items.length === 0) return;

    try {
      const res = await authFetch(`/api/companies/${companyId}/inventory/counts`, {
        method: 'POST',
        body: JSON.stringify({
          storeId: Number(countStoreId),
          notes: 'Inventaire physique validé',
          items,
          validateNow: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur inventaire');
      setCountValues({});
      setSuccess('Inventaire physique validé et écarts régularisés.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Stocks, Mouvements &amp; Transferts
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Valorisation coût : {formatFcfa(valuation.totalCostValuation)} · Valorisation vente :{' '}
            {formatFcfa(valuation.totalRetailValuation)} · {valuation.lowStockCount} alerte(s)
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              `mouvements-stock-${Date.now()}.csv`,
              ['Date', 'Boutique', 'Produit', 'Type', 'Variation', 'Avant', 'Après', 'Motif'],
              movements.map((m) => [
                formatDateTime(m.createdAt),
                m.storeName,
                m.productName,
                m.movementType,
                m.quantityDelta,
                m.quantityBefore,
                m.quantityAfter,
                m.reason,
              ]),
            )
          }
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>CSV Mouvements</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
          {success}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Justified Stock Adjustment / Damage / Loss */}
        <form
          onSubmit={handleAdjustment}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">
            Ajustement / Entrée / Avarie justifiée
          </h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <select
              value={adjStoreId}
              onChange={(e) => setAdjStoreId(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={adjProductId}
              onChange={(e) => setAdjProductId(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={adjType}
              onChange={(e) => setAdjType(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="in">Entrée manuelle (+)</option>
              <option value="out">Sortie manuelle (-)</option>
              <option value="damage">Produit endommagé (-)</option>
              <option value="loss">Perte / Vol (-)</option>
            </select>
            <input
              type="number"
              min={1}
              value={adjQty}
              onChange={(e) => setAdjQty(e.target.value)}
              placeholder="Quantité"
              className="px-3 py-2 font-mono border border-slate-300 rounded-lg"
            />
            <input
              required
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Motif obligatoire (ex : Casse manutention)"
              className="col-span-2 px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
          >
            Valider le mouvement
          </button>
        </form>

        {/* Inter-Store Transfer */}
        <form
          onSubmit={handleTransfer}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Transfert entre boutiques
            </h2>
          </div>
          {stores.length < 2 ? (
            <p className="text-xs text-slate-500">
              Créez au moins deux boutiques pour effectuer des transferts de stock.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-slate-600 mb-1">Source</label>
                  <select
                    value={fromStoreId}
                    onChange={(e) => setFromStoreId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Destination</label>
                  <select
                    value={toStoreId}
                    onChange={(e) => setToStoreId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <select
                  value={trProductId}
                  onChange={(e) => setTrProductId(e.target.value)}
                  className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={trQty}
                  onChange={(e) => setTrQty(e.target.value)}
                  className="px-3 py-2 font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Exécuter le transfert
              </button>
            </>
          )}
        </form>
      </div>

      {/* Physical Inventory Count */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Inventaire physique rapide
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={countStoreId}
              onChange={(e) => setCountStoreId(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleValidateCount}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              Valider l’inventaire
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-left">
                <th className="py-2 font-medium">Produit</th>
                <th className="py-2 font-medium text-right">Stock théorique</th>
                <th className="py-2 font-medium text-right">Quantité comptée</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stocks
                .filter((st) => String(st.storeId) === countStoreId)
                .map((st) => (
                  <tr key={st.id}>
                    <td className="py-2 font-medium text-slate-900">
                      {st.productName} <span className="text-slate-400 font-mono">· {st.sku}</span>
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums">{st.quantity}</td>
                    <td className="py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        placeholder={String(st.quantity)}
                        value={countValues[st.productId] ?? ''}
                        onChange={(e) =>
                          setCountValues((prev) => ({
                            ...prev,
                            [st.productId]: e.target.value,
                          }))
                        }
                        className="w-24 px-2 py-1 text-right font-mono border border-slate-300 rounded"
                      />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Immutable Stock Movements Ledger */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Journal immuable des mouvements de stock
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-left">
                <th className="py-2 font-medium">Date</th>
                <th className="py-2 font-medium">Boutique</th>
                <th className="py-2 font-medium">Produit</th>
                <th className="py-2 font-medium">Type</th>
                <th className="py-2 font-medium text-right">Variation</th>
                <th className="py-2 font-medium text-right">Avant → Après</th>
                <th className="py-2 font-medium">Motif</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {movements.slice(0, 20).map((m) => (
                <tr key={m.id} className="hover:bg-slate-50">
                  <td className="py-2 text-slate-500">{formatDateTime(m.createdAt)}</td>
                  <td className="py-2 text-slate-700">{m.storeName}</td>
                  <td className="py-2 font-medium text-slate-900">{m.productName}</td>
                  <td className="py-2 font-mono text-slate-600">{m.movementType}</td>
                  <td
                    className={`py-2 text-right font-mono tabular-nums font-semibold ${
                      m.quantityDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-slate-600">
                    {m.quantityBefore} → {m.quantityAfter}
                  </td>
                  <td className="py-2 text-slate-600">{m.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
