import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, Key, ShieldCheck, Sliders, Download, Trash2, CheckCircle2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { CompanyRecord, SaasOverview } from '../types/commerce.ts';
import { formatDateShort, formatFcfa } from '../utils/format.ts';

interface SaasComplianceViewProps {
  company: CompanyRecord;
  uiLang: 'fr' | 'en';
  canManageBilling: boolean;
  canManageCompany: boolean;
  onRefresh: () => Promise<void>;
}

export function SaasComplianceView({
  company,
  uiLang,
  canManageBilling,
  canManageCompany,
  onRefresh,
}: SaasComplianceViewProps) {
  const isEn = uiLang === 'en';
  const [overview, setOverview] = useState<SaasOverview | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');

  // Branding & settings
  const [documentFooter, setDocumentFooter] = useState(company.documentFooter ?? '');
  const [defaultDocLanguage, setDefaultDocLanguage] = useState<'fr' | 'en'>(
    company.defaultDocLanguage ?? 'fr',
  );
  const [aiProvider, setAiProvider] = useState<'gemini' | 'local'>(company.aiProvider ?? 'gemini');
  const [rccm, setRccm] = useState(company.rccm ?? '');
  const [nif, setNif] = useState(company.nif ?? '');

  // API keys
  const [apiKeys, setApiKeys] = useState<
    Array<{ id: number; name: string; keyPrefix: string; scopes: string[]; isActive: boolean; createdAt: string }>
  >([]);
  const [newKeyName, setNewKeyName] = useState('');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  // Compliance
  const [consents, setConsents] = useState<Array<{ id: number; consentType: string; accepted: boolean; createdAt: string }>>([]);
  const [dataRequests, setDataRequests] = useState<Array<{ id: number; requestType: string; status: string; createdAt: string }>>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [subRes, compRes, keyRes] = await Promise.all([
      authFetch(`/api/v1/companies/${company.id}/subscription`),
      authFetch(`/api/v1/companies/${company.id}/compliance`),
      authFetch(`/api/v1/companies/${company.id}/api-keys`),
    ]);
    if (subRes.ok) setOverview(await subRes.json());
    if (compRes.ok) {
      const data = await compRes.json();
      setConsents(data.consents ?? []);
      setDataRequests(data.dataRequests ?? []);
    }
    if (keyRes.ok) {
      const data = await keyRes.json();
      setApiKeys(data.apiKeys ?? []);
    }
  }, [company.id]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleChangePlan = async (planCode: 'essential' | 'pro' | 'network') => {
    setError(null);
    setMessage(null);
    const res = await authFetch(`/api/v1/companies/${company.id}/subscription/change`, {
      method: 'POST',
      body: JSON.stringify({ planCode, billingCycle, paymentProvider: 'tmoney' }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Error updating plan');
      return;
    }
    setMessage(
      isEn
        ? `Plan switched to ${planCode.toUpperCase()}. Invoice ${data.invoice.invoiceNumber} generated.`
        : `Plan basculé vers ${planCode.toUpperCase()}. Facture SaaS ${data.invoice.invoiceNumber} générée.`,
    );
    await loadAll();
    await onRefresh();
  };

  const handlePaySaasInvoice = async (invoiceId: number) => {
    const ref = window.prompt(
      isEn ? 'Enter Mobile Money / bank reference:' : 'Saisissez la référence réelle TMoney / Flooz / virement :',
      `TM-${Date.now().toString().slice(-6)}`,
    );
    if (!ref || ref.trim().length < 4) return;
    const res = await authFetch(`/api/v1/companies/${company.id}/subscription/invoices/${invoiceId}/pay`, {
      method: 'POST',
      body: JSON.stringify({ externalReference: ref.trim(), paymentMethod: 'tmoney' }),
    });
    if (res.ok) {
      await loadAll();
      await onRefresh();
    }
  };

  const handleToggleModule = async (moduleKey: string, enabled: boolean) => {
    setError(null);
    const res = await authFetch(`/api/v1/companies/${company.id}/modules/${moduleKey}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Cannot update module');
      return;
    }
    await loadAll();
    await onRefresh();
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await authFetch(`/api/v1/companies/${company.id}/settings`, {
      method: 'PATCH',
      body: JSON.stringify({
        documentFooter,
        defaultDocLanguage,
        aiProvider,
        rccm,
        nif,
      }),
    });
    if (res.ok) {
      setMessage(isEn ? 'Company settings saved.' : 'Paramètres entreprise enregistrés.');
      await onRefresh();
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    const res = await authFetch(`/api/v1/companies/${company.id}/api-keys`, {
      method: 'POST',
      body: JSON.stringify({ name: newKeyName.trim(), scopes: ['catalog:read', 'inventory:read'] }),
    });
    const data = await res.json();
    if (res.ok) {
      setNewKeyName('');
      setRevealedKey(data.rawKey);
      await loadAll();
    } else {
      setError(data.error || 'Error creating API key');
    }
  };

  const handleRevokeApiKey = async (keyId: number) => {
    const res = await authFetch(`/api/v1/companies/${company.id}/api-keys/${keyId}`, {
      method: 'DELETE',
    });
    if (res.ok) await loadAll();
  };

  const handleRecordConsent = async (consentType: 'terms_of_service' | 'privacy_policy' | 'ai_processing') => {
    const res = await authFetch(`/api/v1/companies/${company.id}/consents`, {
      method: 'POST',
      body: JSON.stringify({ consentType, version: '2026.1', accepted: true }),
    });
    if (res.ok) await loadAll();
  };

  const handleExportData = async () => {
    const res = await authFetch(`/api/v1/companies/${company.id}/compliance/export`);
    if (!res.ok) return;
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kolacommerce-export-${company.id}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    await loadAll();
  };

  const handleDeletionRequest = async () => {
    const res = await authFetch(`/api/v1/companies/${company.id}/compliance/delete-request`, {
      method: 'POST',
      body: JSON.stringify({
        notes: 'Demande d’effacement / anonymisation des données utilisateur (conformité Togo / RGPD)',
      }),
    });
    if (res.ok) {
      setMessage(
        isEn
          ? 'Deletion request logged for regulated legal retention review.'
          : 'Demande d’effacement enregistrée pour traitement conforme aux obligations légales comptables.',
      );
      await loadAll();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          {isEn ? 'SaaS Subscription, Modules & Compliance' : 'Abonnement SaaS, Modules & Conformité'}
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          {isEn
            ? '3 commercial plans with 14-day free trial, modular toggles, external API keys & legal data governance'
            : '3 plans avec essai gratuit 14 jours, activation modulaire, clés API et gouvernance des données'}
        </p>
      </div>

      {error && <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">{error}</div>}
      {message && (
        <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">{message}</div>
      )}

      {/* Quotas & Subscription Plans */}
      {overview && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-emerald-700" />
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  {isEn ? 'Active Plan:' : 'Formule active :'} {overview.currentPlan?.name} ({overview.subscription?.status})
                </h2>
                <p className="text-xs text-slate-500">
                  {isEn ? 'Period ends:' : 'Fin de période / essai :'} {formatDateShort(overview.subscription?.currentPeriodEnd)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                  billingCycle === 'monthly' ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-700'
                }`}
              >
                {isEn ? 'Monthly' : 'Mensuel'}
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                  billingCycle === 'annual' ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-700'
                }`}
              >
                {isEn ? 'Annual (-17%)' : 'Annuel (2 mois offerts)'}
              </button>
            </div>
          </div>

          {/* Usage Quotas */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-slate-500">{isEn ? 'Establishments' : 'Établissements'}</p>
              <p className="font-mono font-bold text-slate-900 text-base mt-0.5 tabular-nums">
                {overview.usage.storesCount} / {overview.currentPlan?.maxStores}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-slate-500">{isEn ? 'Users' : 'Utilisateurs'}</p>
              <p className="font-mono font-bold text-slate-900 text-base mt-0.5 tabular-nums">
                {overview.usage.usersCount} / {overview.currentPlan?.maxUsers}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-slate-500">{isEn ? 'Products' : 'Produits'}</p>
              <p className="font-mono font-bold text-slate-900 text-base mt-0.5 tabular-nums">
                {overview.usage.productsCount} / {overview.currentPlan?.maxProducts}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-slate-500">{isEn ? 'AI Calls (month)' : 'Appels IA (mois)'}</p>
              <p className="font-mono font-bold text-slate-900 text-base mt-0.5 tabular-nums">
                {overview.usage.aiCallsThisMonth} / {overview.currentPlan?.maxAiCallsMonth}
              </p>
            </div>
          </div>

          {/* 3 Plans */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {overview.plans.map((p) => {
              const isCurrent = p.id === overview.currentPlan?.id;
              const price = billingCycle === 'annual' ? p.annualPriceFcfa : p.monthlyPriceFcfa;
              return (
                <div
                  key={p.id}
                  className={`p-4 rounded-xl border flex flex-col justify-between space-y-4 ${
                    isCurrent ? 'border-emerald-600 bg-emerald-50/40' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-base font-bold text-slate-900">{p.name}</h3>
                      {isCurrent && (
                        <span className="text-[11px] font-semibold text-emerald-700">
                          {isEn ? 'Current' : 'Actif'}
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                      {formatFcfa(price)}
                      <span className="text-xs font-normal text-slate-500">
                        /{billingCycle === 'annual' ? (isEn ? 'yr' : 'an') : isEn ? 'mo' : 'mois'}
                      </span>
                    </p>
                    <ul className="space-y-1 text-xs text-slate-600 pt-2">
                      {p.features.map((f, idx) => (
                        <li key={idx}>• {f}</li>
                      ))}
                    </ul>
                  </div>

                  {canManageBilling && (
                    <button
                      type="button"
                      onClick={() => handleChangePlan(p.code)}
                      className={`w-full py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                        isCurrent
                          ? 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                          : 'bg-emerald-700 text-white hover:bg-emerald-800'
                      }`}
                    >
                      {isCurrent
                        ? isEn
                          ? 'Renew / Generate Invoice'
                          : 'Renouveler / Facturer'
                        : isEn
                          ? `Select ${p.name}`
                          : `Choisir ${p.name}`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* SaaS Invoices (Separate from client commercial sales) */}
          {overview.saasInvoices.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <h3 className="text-xs font-semibold text-slate-700">
                {isEn ? 'SaaS Billing Invoices (Separate from store accounting)' : 'Factures d’abonnement SaaS (séparées des ventes boutiques)'}
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {overview.saasInvoices.map((inv) => (
                  <div key={inv.id} className="py-2 flex items-center justify-between">
                    <div>
                      <span className="font-mono font-semibold text-slate-900">{inv.invoiceNumber}</span>
                      <span className="text-slate-500 ml-2">{formatDateShort(inv.issuedAt)}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono tabular-nums font-semibold">{formatFcfa(inv.amountFcfa)}</span>
                      <span className={inv.status === 'paid' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                        {inv.status}
                      </span>
                      {inv.status !== 'paid' && canManageBilling && (
                        <button
                          type="button"
                          onClick={() => handlePaySaasInvoice(inv.id)}
                          className="text-emerald-700 hover:underline font-medium cursor-pointer"
                        >
                          {isEn ? 'Confirm payment' : 'Confirmer règlement'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modular Activation & Company Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {overview && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-700" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                {isEn ? 'Modular Feature Toggles' : 'Activation Modulaire par Entreprise'}
              </h2>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {overview.modules.map((mod) => (
                <div key={mod.key} className="py-2.5 flex items-center justify-between">
                  <div>
                    <p className="font-medium text-slate-900">{isEn ? mod.labelEn : mod.labelFr}</p>
                    <p className="text-[11px] font-mono text-slate-400">{mod.key}</p>
                  </div>
                  <button
                    type="button"
                    disabled={mod.core || !canManageCompany}
                    onClick={() => handleToggleModule(mod.key, !mod.enabled)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                      mod.enabled
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                  >
                    {mod.enabled ? (isEn ? 'Enabled' : 'Activé') : isEn ? 'Disabled' : 'Désactivé'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Company Branding, Doc Lang & AI Provider */}
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs">
          <h2 className="font-display text-base font-semibold text-slate-900">
            {isEn ? 'Branding, Document Language & AI Engine' : 'Identité Légale, Langue Documents & Moteur IA'}
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">RCCM</label>
              <input value={rccm} onChange={(e) => setRccm(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">NIF</label>
              <input value={nif} onChange={(e) => setNif(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {isEn ? 'Default Document Language' : 'Langue par défaut des PDF'}
              </label>
              <select
                value={defaultDocLanguage}
                onChange={(e) => setDefaultDocLanguage(e.target.value as 'fr' | 'en')}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="fr">Français (FR)</option>
                <option value="en">English (EN)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {isEn ? 'Default AI Engine' : 'Moteur IA par défaut'}
              </label>
              <select
                value={aiProvider}
                onChange={(e) => setAiProvider(e.target.value as 'gemini' | 'local')}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="gemini">Gemini (Serveur)</option>
                <option value="local">Moteur local déterministe</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              {isEn ? 'Document Footer Mention' : 'Pied de page devis / factures'}
            </label>
            <input
              value={documentFooter}
              onChange={(e) => setDocumentFooter(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          {canManageCompany && (
            <button type="submit" className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer">
              {isEn ? 'Save Settings' : 'Enregistrer les paramètres'}
            </button>
          )}
        </form>
      </div>

      {/* API Keys & Legal Compliance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* API Keys */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs">
          <div className="flex items-center gap-2">
            <Key className="w-4 h-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              {isEn ? 'External Integration API Keys (v1)' : 'Clés API Externes (v1/external)'}
            </h2>
          </div>

          {revealedKey && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 font-mono break-all text-amber-950">
              {isEn ? 'Copy now (shown once):' : 'Copiez cette clé maintenant (affichée une seule fois) :'} {revealedKey}
            </div>
          )}

          <form onSubmit={handleCreateApiKey} className="flex gap-2">
            <input
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder={isEn ? 'Key label (e.g. ERP Sync)' : 'Nom de la clé (ex : Synchronisation ERP)'}
              className="flex-1 px-3 py-2 border border-slate-300 rounded-lg"
            />
            <button type="submit" className="px-4 py-2 font-semibold text-white bg-slate-900 rounded-lg cursor-pointer">
              {isEn ? 'Generate' : 'Générer'}
            </button>
          </form>

          <div className="divide-y divide-slate-100">
            {apiKeys.map((k) => (
              <div key={k.id} className="py-2 flex items-center justify-between">
                <div>
                  <p className="font-medium text-slate-900">{k.name}</p>
                  <p className="font-mono text-slate-500">{k.keyPrefix}...</p>
                </div>
                {k.isActive ? (
                  <button
                    type="button"
                    onClick={() => handleRevokeApiKey(k.id)}
                    className="text-red-600 hover:underline cursor-pointer"
                  >
                    {isEn ? 'Revoke' : 'Révoquer'}
                  </button>
                ) : (
                  <span className="text-slate-400">{isEn ? 'Revoked' : 'Révoquée'}</span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Legal & Compliance */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              {isEn ? 'Legal, Privacy & Data Governance' : 'Conformité Légale, Confidentialité & Données'}
            </h2>
          </div>

          <p className="text-slate-600 leading-relaxed">
            {isEn
              ? 'Adapted for Togo (Law No. 2019-014 on personal data protection & OHADA accounting retention) and GDPR portability standards. Note: Final validation by local legal counsel is recommended prior to commercial launch.'
              : 'Cadre adapté au Togo (Loi n°2019-014 sur la protection des données à caractère personnel, rétention comptable OHADA/UEMOA) et bonnes pratiques RGPD. Mentions préparatoires : validation juridique formelle recommandée avant mise en production commerciale.'}
          </p>

          <div className="flex flex-wrap gap-2">
            {(
              [
                ['terms_of_service', isEn ? 'Accept Terms' : 'Valider CGU'],
                ['privacy_policy', isEn ? 'Accept Privacy Policy' : 'Politique Confidentialité'],
                ['ai_processing', isEn ? 'Consent AI Analysis' : 'Consentement Traitement IA'],
              ] as const
            ).map(([cType, label]) => {
              const accepted = consents.some((c) => c.consentType === cType && c.accepted);
              return (
                <button
                  key={cType}
                  type="button"
                  onClick={() => handleRecordConsent(cType)}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border cursor-pointer ${
                    accepted
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-white border-slate-300 text-slate-700'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleExportData}
              className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isEn ? 'Export Company Data (JSON)' : 'Exporter toutes les données (JSON)'}</span>
            </button>
            <button
              type="button"
              onClick={handleDeletionRequest}
              className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isEn ? 'Request Data Deletion' : 'Demander l’effacement des données'}</span>
            </button>
          </div>

          {dataRequests.length > 0 && (
            <div className="text-[11px] text-slate-500 pt-1">
              {isEn ? 'Recent compliance requests:' : 'Dernières demandes :'} {dataRequests.slice(0, 3).map((r) => `${r.requestType} (${r.status})`).join(' · ')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
