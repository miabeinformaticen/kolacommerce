import React, { useCallback, useEffect, useState } from 'react';
import { FileText, Plus, Printer, QrCode, ArrowRight, CheckCircle2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  CommercialDocumentRecord,
  CompanyRecord,
  CustomerRecord,
  ProductRecord,
  StoreRecord,
} from '../types/commerce.ts';
import { downloadCommercialDocumentPdf, formatDateShort, formatFcfa } from '../utils/format.ts';

interface DocumentsViewProps {
  company: CompanyRecord;
  stores: StoreRecord[];
  customers: CustomerRecord[];
  products: ProductRecord[];
  uiLang: 'fr' | 'en';
}

export function DocumentsView({
  company,
  stores,
  customers,
  products,
  uiLang,
}: DocumentsViewProps) {
  const isEn = uiLang === 'en';
  const [docs, setDocs] = useState<CommercialDocumentRecord[]>([]);
  const [filterType, setFilterType] = useState<string>('all');
  const [showCreate, setShowCreate] = useState(false);

  const [docType, setDocType] = useState<'quote' | 'invoice' | 'delivery_note'>('quote');
  const [docLang, setDocLang] = useState<'fr' | 'en'>(company.defaultDocLanguage ?? 'fr');
  const [storeId, setStoreId] = useState(stores[0] ? String(stores[0].id) : '');
  const [customerId, setCustomerId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [selectedProductId, setSelectedProductId] = useState(products[0] ? String(products[0].id) : '');
  const [lineQty, setLineQty] = useState('1');
  const [draftItems, setDraftItems] = useState<
    Array<{ productId: number; sku: string; description: string; quantity: number; unitPrice: number }>
  >([]);

  const [qrPreview, setQrPreview] = useState<{ docNumber: string; qrDataUrl: string; token: string } | null>(null);
  const [verifyTokenInput, setVerifyTokenInput] = useState('');
  const [verifyResult, setVerifyResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDocuments = useCallback(async () => {
    const res = await authFetch(`/api/v1/companies/${company.id}/documents`);
    if (res.ok) {
      const data = await res.json();
      setDocs(data.documents ?? []);
    }
  }, [company.id]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const addDraftItem = () => {
    const prod = products.find((p) => String(p.id) === selectedProductId);
    if (!prod) return;
    const qty = Math.max(1, Math.round(Number(lineQty || 1)));
    const price = prod.storeSellingPrice ?? prod.sellingPrice;
    setDraftItems((prev) => [
      ...prev,
      { productId: prod.id, sku: prod.sku, description: prod.name, quantity: qty, unitPrice: price },
    ]);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (draftItems.length === 0) {
      setError(isEn ? 'Add at least one line item.' : 'Ajoutez au moins une ligne au document.');
      return;
    }

    const res = await authFetch(`/api/v1/companies/${company.id}/documents`, {
      method: 'POST',
      body: JSON.stringify({
        storeId: Number(storeId),
        customerId: customerId ? Number(customerId) : null,
        docType,
        language: docLang,
        discountAmount: Number(discountAmount || 0),
        dueDate,
        notes,
        items: draftItems,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Erreur création document');
      return;
    }
    setDraftItems([]);
    setNotes('');
    setShowCreate(false);
    await loadDocuments();
  };

  const handleDownloadPdf = async (doc: CommercialDocumentRecord) => {
    let qrDataUrl: string | undefined;
    const res = await authFetch(`/api/v1/companies/${company.id}/documents/${doc.id}/qr`);
    if (res.ok) {
      const data = await res.json();
      qrDataUrl = data.qrDataUrl;
    }
    const storeName = stores.find((s) => s.id === doc.storeId)?.name || doc.storeName || '';
    downloadCommercialDocumentPdf(doc, company, storeName, qrDataUrl);
  };

  const handleShowQr = async (doc: CommercialDocumentRecord) => {
    const res = await authFetch(`/api/v1/companies/${company.id}/documents/${doc.id}/qr`);
    if (res.ok) {
      const data = await res.json();
      setQrPreview({
        docNumber: doc.docNumber,
        qrDataUrl: data.qrDataUrl,
        token: data.verificationToken,
      });
    }
  };

  const handleConvertQuote = async (docId: number, targetType: 'invoice' | 'delivery_note') => {
    const res = await authFetch(`/api/v1/companies/${company.id}/documents/${docId}/convert`, {
      method: 'POST',
      body: JSON.stringify({ targetType }),
    });
    if (res.ok) await loadDocuments();
  };

  const handleMarkPaid = async (docId: number) => {
    const res = await authFetch(`/api/v1/companies/${company.id}/documents/${docId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'paid' }),
    });
    if (res.ok) await loadDocuments();
  };

  const handleVerifyToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTokenInput.trim()) return;
    const res = await fetch(`/api/v1/documents/verify/${encodeURIComponent(verifyTokenInput.trim())}`);
    const data = await res.json();
    if (res.ok && data.valid) {
      setVerifyResult(
        `${isEn ? 'Authentic' : 'Authentique'} : ${data.document.docNumber} · ${data.document.companyName} · ${formatFcfa(data.document.totalAmount)}`,
      );
    } else {
      setVerifyResult(data.error || (isEn ? 'Invalid verification token.' : 'Document introuvable.'));
    }
  };

  const visibleDocs = filterType === 'all' ? docs : docs.filter((d) => d.docType === filterType);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {isEn ? 'Commercial Documents & QR Verification' : 'Devis, Factures & Bons de Livraison'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {isEn
              ? 'Independent FR/EN document language, company branding & authenticity QR tokens'
              : 'Langue de document indépendante (FR/EN), en-tête légal RCCM/NIF et QR code de vérification'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate(!showCreate)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isEn ? 'New Document' : 'Nouveau document'}</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">{error}</div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {isEn ? 'Document Type' : 'Type de document'}
              </label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as 'quote' | 'invoice' | 'delivery_note')}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="quote">{isEn ? 'Quote' : 'Devis'}</option>
                <option value="invoice">{isEn ? 'Invoice' : 'Facture'}</option>
                <option value="delivery_note">{isEn ? 'Delivery Note' : 'Bon de livraison'}</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {isEn ? 'Document Language' : 'Langue du document'}
              </label>
              <select
                value={docLang}
                onChange={(e) => setDocLang(e.target.value as 'fr' | 'en')}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white font-semibold"
              >
                <option value="fr">Français (FR)</option>
                <option value="en">English (EN)</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {isEn ? 'Store' : 'Établissement'}
              </label>
              <select
                value={storeId}
                onChange={(e) => setStoreId(e.target.value)}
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
              <label className="block font-medium text-slate-700 mb-1">
                {isEn ? 'Customer' : 'Client'}
              </label>
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">{isEn ? 'Walk-in' : 'Client comptoir'}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {isEn ? 'Due Date' : 'Échéance / Validité'}
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-slate-100 text-xs">
            <div className="flex-1 min-w-48">
              <label className="block font-medium text-slate-700 mb-1">
                {isEn ? 'Add Product Line' : 'Ajouter un article'}
              </label>
              <select
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {formatFcfa(p.storeSellingPrice ?? p.sellingPrice)}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-24">
              <label className="block font-medium text-slate-700 mb-1">{isEn ? 'Qty' : 'Qté'}</label>
              <input
                type="number"
                min={1}
                value={lineQty}
                onChange={(e) => setLineQty(e.target.value)}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={addDraftItem}
              className="px-4 py-2 font-medium bg-slate-900 text-white rounded-lg cursor-pointer"
            >
              {isEn ? 'Add Line' : 'Ajouter ligne'}
            </button>
          </div>

          {draftItems.length > 0 && (
            <div className="divide-y divide-slate-100 text-xs border border-slate-200 rounded-lg px-3">
              {draftItems.map((it, idx) => (
                <div key={`${it.productId}-${idx}`} className="py-2 flex justify-between">
                  <span>
                    {it.quantity} x {it.description}
                  </span>
                  <span className="font-mono tabular-nums font-semibold">
                    {formatFcfa(it.quantity * it.unitPrice)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={isEn ? 'Conditions / notes...' : 'Conditions / mentions...'}
              className="sm:col-span-2 px-3 py-2 border border-slate-300 rounded-lg"
            />
            <input
              type="number"
              min={0}
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
              placeholder={isEn ? 'Discount (FCFA)' : 'Remise (FCFA)'}
              className="px-3 py-2 font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              {isEn ? 'Issue Document' : 'Émettre le document'}
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-3 py-2 text-xs text-slate-600 cursor-pointer"
            >
              {isEn ? 'Cancel' : 'Annuler'}
            </button>
          </div>
        </form>
      )}

      {qrPreview && (
        <div className="bg-white border border-emerald-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img src={qrPreview.qrDataUrl} alt={qrPreview.docNumber} className="w-24 h-24 border border-slate-200 rounded-lg" />
            <div className="text-xs space-y-1">
              <p className="font-display text-sm font-bold text-slate-900">
                QR d’authenticité — {qrPreview.docNumber}
              </p>
              <p className="font-mono text-slate-600">Token : {qrPreview.token}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setQrPreview(null)}
            className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            {isEn ? 'Close' : 'Fermer'}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 text-xs">
          {(
            [
              ['all', isEn ? 'All' : 'Tous'],
              ['quote', isEn ? 'Quotes' : 'Devis'],
              ['invoice', isEn ? 'Invoices' : 'Factures'],
              ['delivery_note', isEn ? 'Delivery Notes' : 'Bons de livraison'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterType(key)}
              className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                filterType === key ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <form onSubmit={handleVerifyToken} className="flex items-center gap-2 text-xs">
          <input
            value={verifyTokenInput}
            onChange={(e) => setVerifyTokenInput(e.target.value)}
            placeholder={isEn ? 'Verify token...' : 'Vérifier un jeton QR...'}
            className="px-3 py-1.5 font-mono border border-slate-300 rounded-lg bg-white"
          />
          <button
            type="submit"
            className="px-3 py-1.5 font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            {isEn ? 'Verify' : 'Vérifier'}
          </button>
        </form>
      </div>

      {verifyResult && (
        <div className="p-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800">
          {verifyResult}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 text-left">
                <th className="py-3 px-4 font-medium">{isEn ? 'Number' : 'Numéro'}</th>
                <th className="py-3 px-4 font-medium">{isEn ? 'Type' : 'Type'}</th>
                <th className="py-3 px-4 font-medium">{isEn ? 'Lang' : 'Langue'}</th>
                <th className="py-3 px-4 font-medium">{isEn ? 'Customer' : 'Client'}</th>
                <th className="py-3 px-4 font-medium">{isEn ? 'Date' : 'Date'}</th>
                <th className="py-3 px-4 font-medium">{isEn ? 'Status' : 'Statut'}</th>
                <th className="py-3 px-4 font-medium text-right">{isEn ? 'Amount' : 'Montant'}</th>
                <th className="py-3 px-4 font-medium text-right">{isEn ? 'Actions' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleDocs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    {isEn ? 'No commercial documents issued yet.' : 'Aucun document commercial émis.'}
                  </td>
                </tr>
              ) : (
                visibleDocs.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                      <span className="inline-flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-emerald-700" />
                        {d.docNumber}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{d.docType}</td>
                    <td className="py-3 px-4 font-mono uppercase text-slate-600">{d.language}</td>
                    <td className="py-3 px-4 text-slate-800">{d.customerName || '—'}</td>
                    <td className="py-3 px-4 text-slate-500">{formatDateShort(d.createdAt)}</td>
                    <td className="py-3 px-4 font-medium text-slate-700">{d.status}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatFcfa(d.totalAmount)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        {d.docType === 'quote' && d.status !== 'accepted' && (
                          <button
                            type="button"
                            onClick={() => handleConvertQuote(d.id, 'invoice')}
                            className="inline-flex items-center gap-1 text-emerald-700 hover:underline cursor-pointer"
                            title={isEn ? 'Convert to Invoice' : 'Convertir en Facture'}
                          >
                            <ArrowRight className="w-3 h-3" />
                            <span>{isEn ? 'Invoice' : 'Facturer'}</span>
                          </button>
                        )}
                        {d.docType === 'invoice' && d.status !== 'paid' && (
                          <button
                            type="button"
                            onClick={() => handleMarkPaid(d.id)}
                            className="inline-flex items-center gap-1 text-emerald-700 hover:underline cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{isEn ? 'Paid' : 'Payée'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleShowQr(d)}
                          className="text-slate-600 hover:text-slate-900 cursor-pointer"
                          title="QR Code"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadPdf(d)}
                          className="text-slate-700 hover:text-slate-900 cursor-pointer"
                          title="PDF"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
