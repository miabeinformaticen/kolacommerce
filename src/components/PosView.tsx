import React, { useMemo, useState } from 'react';
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Printer,
  CheckCircle2,
  RotateCcw,
  Package,
  WifiOff,
  Mic,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  CashRegisterRecord,
  CustomerRecord,
  ProductRecord,
  SaleRecord,
  StoreRecord,
} from '../types/commerce.ts';
import { downloadReceiptPdf, formatDateTime, formatFcfa } from '../utils/format.ts';

interface PosViewProps {
  companyId: number;
  companyName: string;
  store: StoreRecord | null;
  products: ProductRecord[];
  customers: CustomerRecord[];
  registers: CashRegisterRecord[];
  sales: SaleRecord[];
  allowDiscount: boolean;
  allowRefund: boolean;
  offlineMode: boolean;
  onQueueOfflineSale: (payload: Record<string, unknown>) => void;
  onRefresh: () => Promise<void>;
}

interface CartItem {
  product: ProductRecord;
  quantity: number;
  discount: number;
}

export function PosView({
  companyId,
  companyName,
  store,
  products,
  customers,
  registers,
  sales,
  allowDiscount,
  allowRefund,
  offlineMode,
  onQueueOfflineSale,
  onRefresh,
}: PosViewProps) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [globalDiscount, setGlobalDiscount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'tmoney' | 'flooz' | 'card' | 'credit'>('cash');
  const [cashTendered, setCashTendered] = useState('');
  const [paidInput, setPaidInput] = useState('');
  const [mobileRef, setMobileRef] = useState('');
  const [confirmMobileNow, setConfirmMobileNow] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<SaleRecord | null>(null);
  const [confirmingPaymentId, setConfirmingPaymentId] = useState<number | null>(null);
  const [confirmRefInput, setConfirmRefInput] = useState('');
  const [voiceListening, setVoiceListening] = useState(false);

  const getEffectivePrice = (p: ProductRecord) => {
    if (store && p.storePrices) {
      const found = p.storePrices.find((sp) => sp.storeId === store.id);
      if (found) return found.sellingPrice;
    }
    return p.storeSellingPrice ?? p.sellingPrice;
  };

  const openRegister = useMemo(
    () => registers.find((r) => r.status === 'open' && (!store || r.storeId === store.id)) ?? null,
    [registers, store],
  );

  const categories = useMemo(() => {
    const set = new Set(products.map((p) => p.categoryName));
    return ['all', ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.isActive) return false;
      if (categoryFilter !== 'all' && p.categoryName !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    });
  }, [products, query, categoryFilter]);

  const addToCart = (product: ProductRecord) => {
    setError(null);
    setCart((prev) => {
      const existing = prev.find((c) => c.product.id === product.id);
      if (existing) {
        return prev.map((c) =>
          c.product.id === product.id ? { ...c, quantity: c.quantity + 1 } : c,
        );
      }
      return [...prev, { product, quantity: 1, discount: 0 }];
    });
  };

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const q = query.trim().toLowerCase();
    if (!q) return;
    const exact = products.find(
      (p) => p.barcode.toLowerCase() === q || p.sku.toLowerCase() === q,
    );
    if (exact) {
      addToCart(exact);
      setQuery('');
    }
  };

  const handlePosVoiceCommand = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setError('Dictée vocale non supportée sur ce navigateur.');
      return;
    }
    const rec = new Rec();
    rec.lang = 'fr-FR';
    setVoiceListening(true);
    rec.onresult = async (e) => {
      const transcript = e.results[0]?.[0]?.transcript ?? '';
      setQuery(transcript);
      const res = await authFetch(`/api/v1/companies/${companyId}/voice/parse`, {
        method: 'POST',
        body: JSON.stringify({ transcript, language: 'fr' }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.intent === 'pos_add' && data.matchedProducts?.length > 0) {
          const matched = products.find((p) => p.id === data.matchedProducts[0].id);
          if (matched) {
            for (let i = 0; i < (data.quantity ?? 1); i++) addToCart(matched);
            setQuery('');
          }
        }
      }
    };
    rec.onend = () => setVoiceListening(false);
    rec.start();
  };

  const subtotal = cart.reduce(
    (sum, item) => sum + Math.max(0, getEffectivePrice(item.product) * item.quantity - item.discount),
    0,
  );
  const effectiveDiscount = allowDiscount ? Math.max(0, globalDiscount) : 0;
  const totalAmount = Math.max(0, subtotal - effectiveDiscount);

  const paymentAmount = paidInput !== '' ? Math.max(0, Math.round(Number(paidInput))) : totalAmount;
  const tenderedAmount =
    cashTendered !== '' ? Math.max(0, Math.round(Number(cashTendered))) : paymentAmount;
  const changeDue =
    paymentMethod === 'cash' && tenderedAmount > paymentAmount
      ? tenderedAmount - paymentAmount
      : 0;

  const handleCheckout = async () => {
    if (!store) {
      setError('Veuillez sélectionner une boutique active dans la barre latérale.');
      return;
    }
    if (cart.length === 0) {
      setError('Ajoutez au moins un article au panier.');
      return;
    }
    if (paymentMethod === 'credit' && !selectedCustomerId) {
      setError('Sélectionnez un client pour une vente à crédit.');
      return;
    }

    const idempotencyKey = `pos-${store.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const payload = {
      storeId: store.id,
      registerId: openRegister?.id ?? null,
      customerId: selectedCustomerId ? Number(selectedCustomerId) : null,
      items: cart.map((c) => ({
        productId: c.product.id,
        quantity: c.quantity,
        discount: c.discount,
      })),
      discountAmount: effectiveDiscount,
      payments: [
        {
          method: paymentMethod,
          amount: paymentAmount,
          tenderedAmount: paymentMethod === 'cash' ? tenderedAmount : paymentAmount,
          externalReference: mobileRef.trim(),
          confirmExternal:
            (paymentMethod === 'tmoney' || paymentMethod === 'flooz') &&
            confirmMobileNow &&
            mobileRef.trim().length >= 4,
        },
      ],
      idempotencyKey,
    };

    if (offlineMode) {
      onQueueOfflineSale(payload);
      setCart([]);
      setPaidInput('');
      setCashTendered('');
      setMobileRef('');
      setGlobalDiscount(0);
      setError(null);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await authFetch(`/api/companies/${companyId}/sales`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Échec de validation de la vente');

      const completedSale: SaleRecord = {
        ...data.sale,
        items: data.items ?? [],
        payments: data.payments ?? [],
      };
      setLastReceipt(completedSale);
      setCart([]);
      setPaidInput('');
      setCashTendered('');
      setMobileRef('');
      setConfirmMobileNow(false);
      setGlobalDiscount(0);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la vente');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmMobilePayment = async (paymentId: number) => {
    setError(null);
    try {
      const res = await authFetch(`/api/companies/${companyId}/payments/${paymentId}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ externalReference: confirmRefInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur confirmation Mobile Money');
      setConfirmingPaymentId(null);
      setConfirmRefInput('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur confirmation');
    }
  };

  const handleRefund = async (saleId: number) => {
    setError(null);
    try {
      const res = await authFetch(`/api/companies/${companyId}/sales/${saleId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Remboursement caisse POS' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur lors du remboursement');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur remboursement');
    }
  };

  const handleQuickOpenRegister = async () => {
    if (!store) return;
    try {
      const res = await authFetch(`/api/companies/${companyId}/registers/open`, {
        method: 'POST',
        body: JSON.stringify({ storeId: store.id, name: `Caisse ${store.code}`, openingFloat: 25000 }),
      });
      if (res.ok) await onRefresh();
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Point de vente (POS)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {store ? `${store.name} · ${store.city}` : 'Sélectionnez une boutique'} ·{' '}
            {openRegister ? `Caisse ouverte (${formatFcfa(openRegister.expectedBalance)})` : 'Aucune caisse ouverte'}
          </p>
        </div>

        {!openRegister && store && (
          <button
            type="button"
            onClick={handleQuickOpenRegister}
            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
          >
            Ouvrir la caisse (25 000 FCFA)
          </button>
        )}
      </div>

      {offlineMode && (
        <div className="p-3.5 rounded-lg border border-amber-300 bg-amber-50 flex items-center gap-3 text-xs text-amber-900">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            Mode hors-ligne actif : les ventes validées ici sont mises en file d’attente locale et ne sont considérées définitives qu’après synchronisation serveur.
          </span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Product Picker */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="relative flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={handleBarcodeEnter}
                  placeholder="Rechercher un produit, SKU ou scanner code-barres (Entrée)..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <button
                type="button"
                onClick={handlePosVoiceCommand}
                title="Commande vocale POS"
                className={`px-3 py-2 border rounded-lg cursor-pointer ${
                  voiceListening
                    ? 'bg-red-50 border-red-300 text-red-700'
                    : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Mic className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                    categoryFilter === cat
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {cat === 'all' ? 'Tous les rayons' : cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {filteredProducts.map((p) => {
              const storeQty = store
                ? p.stockByStore.find((s) => s.storeId === store.id)?.quantity ?? 0
                : p.totalQuantity;
              const outOfStock = storeQty <= 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addToCart(p)}
                  disabled={outOfStock && !offlineMode}
                  className="bg-white border border-slate-200 rounded-xl p-3 text-left hover:border-emerald-600 transition-colors flex flex-col justify-between disabled:opacity-50 cursor-pointer"
                >
                  <div className="aspect-square w-full rounded-lg bg-slate-100 overflow-hidden mb-2.5 flex items-center justify-center">
                    {p.imageUrl ? (
                      <img
                        src={p.imageUrl}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="w-8 h-8 text-slate-400" />
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-900 line-clamp-2">{p.name}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 font-mono">{p.sku}</p>
                  </div>
                  <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums text-xs font-bold text-emerald-700">
                      {formatFcfa(getEffectivePrice(p))}
                    </span>
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        outOfStock ? 'text-red-600' : 'text-slate-500'
                      }`}
                    >
                      {storeQty} {p.unit}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Cart & Multi-Payment */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-emerald-700" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                Panier en cours
              </h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {cart.reduce((s, c) => s + c.quantity, 0)} article(s)
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Client (optionnel sauf crédit / fidélité)
            </label>
            <select
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Client de passage</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.phone || 'Sans tél'} ({c.loyaltyPoints} pts)
                </option>
              ))}
            </select>
          </div>

          {cart.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Cliquez sur un produit ou scannez un code-barres pour démarrer la vente.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {cart.map((item) => (
                <div key={item.product.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-900 truncate">{item.product.name}</p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500">
                      {formatFcfa(getEffectivePrice(item.product))}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev
                            .map((c) =>
                              c.product.id === item.product.id
                                ? { ...c, quantity: c.quantity - 1 }
                                : c,
                            )
                            .filter((c) => c.quantity > 0),
                        )
                      }
                      className="p-1 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-6 text-center text-xs font-mono tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => addToCart(item.product)}
                      className="p-1 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) => prev.filter((c) => c.product.id !== item.product.id))
                      }
                      className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 space-y-2 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Sous-total</span>
              <span className="font-mono tabular-nums">{formatFcfa(subtotal)}</span>
            </div>

            {allowDiscount && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-600">Remise autorisée (FCFA)</span>
                <input
                  type="number"
                  min={0}
                  value={globalDiscount}
                  onChange={(e) => setGlobalDiscount(Math.max(0, Number(e.target.value)))}
                  className="w-28 px-2 py-1 text-right font-mono tabular-nums border border-slate-300 rounded"
                />
              </div>
            )}

            <div className="flex justify-between text-base font-bold text-slate-900 pt-1">
              <span>Total à payer</span>
              <span className="font-mono tabular-nums text-emerald-700">
                {formatFcfa(totalAmount)}
              </span>
            </div>
          </div>

          {/* Payment selector */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <label className="block text-xs font-medium text-slate-700">Mode de règlement</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['cash', 'Espèces'],
                  ['tmoney', 'TMoney'],
                  ['flooz', 'Flooz'],
                  ['card', 'Carte'],
                  ['credit', 'Crédit'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPaymentMethod(key)}
                  className={`px-2 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                    paymentMethod === key
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">
                  Montant affecté (partiel autorisé)
                </label>
                <input
                  type="number"
                  min={0}
                  placeholder={String(totalAmount)}
                  value={paidInput}
                  onChange={(e) => setPaidInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>

              {paymentMethod === 'cash' && (
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">
                    Espèces reçues
                  </label>
                  <input
                    type="number"
                    min={0}
                    placeholder={String(paymentAmount)}
                    value={cashTendered}
                    onChange={(e) => setCashTendered(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
              )}
            </div>

            {paymentMethod === 'cash' && changeDue > 0 && (
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex justify-between text-xs font-semibold text-emerald-900">
                <span>Monnaie à rendre</span>
                <span className="font-mono tabular-nums">{formatFcfa(changeDue)}</span>
              </div>
            )}

            {(paymentMethod === 'tmoney' || paymentMethod === 'flooz') && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <label className="block font-medium text-slate-700">
                  Référence transaction opérateur (optionnel si en attente)
                </label>
                <input
                  value={mobileRef}
                  onChange={(e) => setMobileRef(e.target.value)}
                  placeholder={paymentMethod === 'tmoney' ? 'Ex : TM-98451203' : 'Ex : FZ-77120491'}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
                <label className="flex items-start gap-2 text-[11px] text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmMobileNow}
                    onChange={(e) => setConfirmMobileNow(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Je confirme avoir vérifié le SMS / reçu opérateur réel (sinon la vente reste en attente de confirmation).
                  </span>
                </label>
              </div>
            )}

            <button
              type="button"
              onClick={handleCheckout}
              disabled={submitting || cart.length === 0}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              {submitting
                ? 'Validation transactionnelle...'
                : offlineMode
                  ? 'Mettre en file hors-ligne'
                  : 'Valider la vente et éditer le reçu'}
            </button>
          </div>
        </div>
      </div>

      {/* Printable Receipt Modal/Banner */}
      {lastReceipt && (
        <div
          id="printable-receipt"
          className="bg-white border border-emerald-300 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="space-y-1 text-xs">
            <p className="font-display text-sm font-bold text-slate-900">
              Ticket généré : {lastReceipt.receiptNumber} · Statut : {lastReceipt.status}
            </p>
            <p className="text-slate-600 font-mono tabular-nums">
              Total : {formatFcfa(lastReceipt.totalAmount)} · Payé confirmé : {formatFcfa(lastReceipt.paidAmount)} · Monnaie rendue : {formatFcfa(lastReceipt.changeGiven)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadReceiptPdf(lastReceipt, companyName, store?.name || '')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Télécharger Reçu PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setLastReceipt(null)}
              className="px-3 py-2 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {/* Recent Sales & Pending Mobile Money Confirmation */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Historique récent des ventes &amp; confirmations Mobile Money
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-left">
                <th className="py-2 font-medium">Reçu</th>
                <th className="py-2 font-medium">Date</th>
                <th className="py-2 font-medium">Statut</th>
                <th className="py-2 font-medium text-right">Total</th>
                <th className="py-2 font-medium text-right">Payé</th>
                <th className="py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sales.slice(0, 15).map((s) => {
                const pendingPayment = s.payments?.find((p) => p.status === 'pending_external');
                return (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-2.5 font-mono font-medium text-slate-900">{s.receiptNumber}</td>
                    <td className="py-2.5 text-slate-500">{formatDateTime(s.createdAt)}</td>
                    <td className="py-2.5">
                      <span
                        className={`font-medium ${
                          s.status === 'completed'
                            ? 'text-emerald-700'
                            : s.status === 'refunded'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {s.status === 'completed'
                          ? 'Payée'
                          : s.status === 'pending_payment'
                            ? 'Attente Mobile Money'
                            : s.status === 'partial'
                              ? 'Paiement partiel'
                              : 'Remboursée'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{formatFcfa(s.totalAmount)}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{formatFcfa(s.paidAmount)}</td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        {pendingPayment && confirmingPaymentId !== pendingPayment.id && (
                          <button
                            type="button"
                            onClick={() => setConfirmingPaymentId(pendingPayment.id)}
                            className="inline-flex items-center gap-1 text-amber-700 hover:underline font-medium cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Confirmer {pendingPayment.method.toUpperCase()}</span>
                          </button>
                        )}
                        {pendingPayment && confirmingPaymentId === pendingPayment.id && (
                          <span className="inline-flex items-center gap-1">
                            <input
                              value={confirmRefInput}
                              onChange={(e) => setConfirmRefInput(e.target.value)}
                              placeholder="Réf. opérateur"
                              className="w-28 px-2 py-1 border border-slate-300 rounded text-[11px] font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => handleConfirmMobilePayment(pendingPayment.id)}
                              className="px-2 py-1 bg-emerald-700 text-white rounded text-[11px] cursor-pointer"
                            >
                              OK
                            </button>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => downloadReceiptPdf(s, companyName, store?.name || '')}
                          className="text-slate-600 hover:text-slate-900 cursor-pointer"
                          title="Télécharger le ticket PDF"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        {allowRefund && s.status !== 'refunded' && (
                          <button
                            type="button"
                            onClick={() => handleRefund(s.id)}
                            className="text-red-600 hover:text-red-800 cursor-pointer"
                            title="Rembourser"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
