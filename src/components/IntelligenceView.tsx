import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Mic,
  RefreshCw,
  Sparkles,
  TrendingDown,
  Check,
  Send,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { AnomalyAlertRecord, CompanyRecord, ForecastRow } from '../types/commerce.ts';
import { formatDateTime, formatFcfa } from '../utils/format.ts';

interface IntelligenceViewProps {
  company: CompanyRecord;
  selectedStoreId: number | 'all';
  uiLang: 'fr' | 'en';
  canUseAi: boolean;
}

export function IntelligenceView({
  company,
  selectedStoreId,
  uiLang,
  canUseAi,
}: IntelligenceViewProps) {
  const isEn = uiLang === 'en';
  const [alerts, setAlerts] = useState<AnomalyAlertRecord[]>([]);
  const [forecasts, setForecasts] = useState<ForecastRow[]>([]);
  const [forecastSummary, setForecastSummary] = useState({
    criticalCount: 0,
    warningCount: 0,
    dormantCount: 0,
    totalSuggestedReorderCost: 0,
  });

  const [aiProvider, setAiProvider] = useState<'gemini' | 'local'>(company.aiProvider ?? 'gemini');
  const [prompt, setPrompt] = useState('');
  const [aiMessages, setAiMessages] = useState<
    Array<{ role: 'user' | 'assistant'; text: string; meta?: string }>
  >([]);
  const [aiLoading, setAiLoading] = useState(false);

  const [voiceInput, setVoiceInput] = useState('');
  const [voiceResult, setVoiceResult] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadIntelligence = useCallback(async () => {
    const storeQuery = selectedStoreId !== 'all' ? `?storeId=${selectedStoreId}` : '';
    const [anomRes, fcRes] = await Promise.all([
      authFetch(`/api/v1/companies/${company.id}/anomalies`),
      authFetch(`/api/v1/companies/${company.id}/forecasts${storeQuery}`),
    ]);
    if (anomRes.ok) {
      const data = await anomRes.json();
      setAlerts(data.alerts ?? []);
    }
    if (fcRes.ok) {
      const data = await fcRes.json();
      setForecasts(data.forecasts ?? []);
      setForecastSummary(
        data.summary ?? {
          criticalCount: 0,
          warningCount: 0,
          dormantCount: 0,
          totalSuggestedReorderCost: 0,
        },
      );
    }
  }, [company.id, selectedStoreId]);

  useEffect(() => {
    void loadIntelligence();
  }, [loadIntelligence]);

  const handleRunScan = async () => {
    setError(null);
    const res = await authFetch(`/api/v1/companies/${company.id}/anomalies/scan`, {
      method: 'POST',
      body: JSON.stringify({
        storeId: selectedStoreId !== 'all' ? selectedStoreId : undefined,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setAlerts(data.alerts ?? []);
    } else {
      const err = await res.json().catch(() => ({}));
      setError(err.error || 'Scan error');
    }
  };

  const handleAlertStatus = async (alertId: number, status: 'acknowledged' | 'resolved') => {
    const res = await authFetch(`/api/v1/companies/${company.id}/anomalies/${alertId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) await loadIntelligence();
  };

  const handleAskAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || aiLoading) return;
    setError(null);
    const userMsg = prompt.trim();
    setAiMessages((prev) => [...prev, { role: 'user', text: userMsg }]);
    setPrompt('');
    setAiLoading(true);
    try {
      const res = await authFetch(`/api/v1/companies/${company.id}/ai/assistant`, {
        method: 'POST',
        body: JSON.stringify({
          prompt: userMsg,
          language: uiLang,
          provider: aiProvider,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI service unavailable');
      setAiMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.answer,
          meta: `${data.provider} · ${data.model} · ${data.contextStats?.accessibleStores ?? 0} store(s)`,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur assistant IA');
    } finally {
      setAiLoading(false);
    }
  };

  const handleDailySummary = async () => {
    if (aiLoading) return;
    setError(null);
    setAiLoading(true);
    try {
      const res = await authFetch(`/api/v1/companies/${company.id}/ai/daily-summary`, {
        method: 'POST',
        body: JSON.stringify({ language: uiLang, provider: aiProvider }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Impossible de générer le bilan');
      setAiMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.answer,
          meta: `${isEn ? 'Daily briefing' : 'Bilan du jour'} · ${data.provider} (${data.model})`,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur résumé IA');
    } finally {
      setAiLoading(false);
    }
  };

  const handleVoiceSubmit = async (transcriptToParse: string) => {
    if (!transcriptToParse.trim()) return;
    const res = await authFetch(`/api/v1/companies/${company.id}/voice/parse`, {
      method: 'POST',
      body: JSON.stringify({ transcript: transcriptToParse.trim(), language: uiLang }),
    });
    if (res.ok) {
      const data = await res.json();
      setVoiceResult(data.summaryText);
    }
  };

  const startBrowserVoice = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setError(
        isEn
          ? 'Speech recognition is not supported by this browser. Type your command below.'
          : 'La dictée vocale n’est pas supportée sur ce navigateur. Saisissez votre commande ci-dessous.',
      );
      return;
    }
    const rec = new Rec();
    rec.lang = uiLang === 'en' ? 'en-US' : 'fr-FR';
    setListening(true);
    rec.onresult = (e) => {
      const text = e.results[0]?.[0]?.transcript ?? '';
      setVoiceInput(text);
      void handleVoiceSubmit(text);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {isEn ? 'Intelligence, Forecasts & AI Assistant' : 'IA Commerciale, Prévisions & Anomalies'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {isEn
              ? 'Deterministic anomaly scanning, 30-day stockout forecasts & RBAC-scoped Gemini analyst'
              : 'Détection déterministe d’anomalies, horizon de rupture à 30 jours et analyste Gemini cloisonné par RBAC'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRunScan}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{isEn ? 'Run Anomaly Scan' : 'Lancer audit anomalies'}</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">{error}</div>
      )}

      {/* Forecast KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">{isEn ? 'Critical Stockouts' : 'Ruptures critiques (<=7j)'}</p>
          <p className="font-mono text-2xl font-bold text-red-700 tabular-nums mt-1">
            {forecastSummary.criticalCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">{isEn ? 'Reorder Watch' : 'À surveiller (<=14j)'}</p>
          <p className="font-mono text-2xl font-bold text-amber-700 tabular-nums mt-1">
            {forecastSummary.warningCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">{isEn ? 'Dormant Products' : 'Articles dormants (30j)'}</p>
          <p className="font-mono text-2xl font-bold text-slate-800 tabular-nums mt-1">
            {forecastSummary.dormantCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">{isEn ? 'Est. Reorder Budget' : 'Budget réapprovisionnement'}</p>
          <p className="font-mono text-xl font-bold text-emerald-700 tabular-nums mt-1">
            {formatFcfa(forecastSummary.totalSuggestedReorderCost)}
          </p>
        </div>
      </div>

      {/* AI Assistant & Voice Command */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {canUseAi && (
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-emerald-700" />
                <h2 className="font-display text-base font-semibold text-slate-900">
                  {isEn ? 'Multi-Provider Commercial AI' : 'Assistant Commercial IA Multi-Fournisseurs'}
                </h2>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <select
                  value={aiProvider}
                  onChange={(e) => setAiProvider(e.target.value as 'gemini' | 'local')}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-slate-50 font-medium"
                >
                  <option value="gemini">Gemini (Serveur)</option>
                  <option value="local">{isEn ? 'Local Engine' : 'Moteur Local'}</option>
                </select>
                <button
                  type="button"
                  onClick={handleDailySummary}
                  disabled={aiLoading}
                  className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Daily Briefing' : 'Bilan du jour'}</span>
                </button>
              </div>
            </div>

            <div className="h-60 overflow-y-auto space-y-3 bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs">
              {aiMessages.length === 0 ? (
                <p className="text-slate-500">
                  {isEn
                    ? 'Ask a question about your sales, margins, stockouts, or click "Daily Briefing". Only stores & permissions assigned to your account are shared with AI.'
                    : 'Posez une question sur vos ventes, marges ou ruptures, ou cliquez sur « Bilan du jour ». Seules vos boutiques et permissions autorisées sont transmises à l’IA.'}
                </p>
              ) : (
                aiMessages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-lg ${
                      m.role === 'user'
                        ? 'bg-emerald-700 text-white ml-8'
                        : 'bg-white border border-slate-200 text-slate-800 mr-8'
                    }`}
                  >
                    <p className="whitespace-pre-line leading-relaxed">{m.text}</p>
                    {m.meta && <p className="text-[11px] text-slate-400 mt-1.5 font-mono">{m.meta}</p>}
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAskAi} className="flex gap-2 text-xs">
              <input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  isEn
                    ? 'Ex: Which products should I reorder first this week?'
                    : 'Ex : Quels produits dois-je commander en priorité cette semaine ?'
                }
                className="flex-1 px-3 py-2 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                disabled={aiLoading}
                className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{aiLoading ? '...' : isEn ? 'Ask' : 'Analyser'}</span>
              </button>
            </form>
          </div>
        )}

        {/* Voice Command Panel */}
        <div className={`${canUseAi ? 'lg:col-span-5' : 'lg:col-span-12'} bg-white border border-slate-200 rounded-xl p-5 space-y-4`}>
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Mic className="w-4 h-4 text-emerald-700" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                {isEn ? 'Voice Command Center' : 'Commandes Vocales Métier'}
              </h2>
            </div>
            <button
              type="button"
              onClick={startBrowserVoice}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                listening
                  ? 'bg-red-50 border-red-300 text-red-700'
                  : 'bg-slate-900 border-slate-900 text-white'
              }`}
            >
              {listening ? (isEn ? 'Listening...' : 'Écoute...') : isEn ? 'Speak' : 'Dicter'}
            </button>
          </div>

          <p className="text-xs text-slate-500">
            {isEn
              ? 'Try: "today sales", "low stock", "check stock rice", or "add 2 wax".'
              : 'Exemples : « ventes du jour », « alertes stock », « stock riz parfumé », « ajouter 2 sucre ».'}
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleVoiceSubmit(voiceInput);
            }}
            className="flex gap-2 text-xs"
          >
            <input
              value={voiceInput}
              onChange={(e) => setVoiceInput(e.target.value)}
              placeholder={isEn ? 'Voice transcript or command...' : 'Transcription ou commande rapide...'}
              className="flex-1 px-3 py-2 border border-slate-300 rounded-lg"
            />
            <button
              type="submit"
              className="px-3 py-2 font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer"
            >
              {isEn ? 'Run' : 'Exécuter'}
            </button>
          </form>

          {voiceResult && (
            <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-950 font-medium">
              {voiceResult}
            </div>
          )}
        </div>
      </div>

      {/* Anomaly Detection Alerts */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600" />
          <h2 className="font-display text-base font-semibold text-slate-900">
            {isEn ? 'Detected Operational & Financial Anomalies' : 'Anomalies Opérationnelles & Financières'} ({alerts.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-left">
                <th className="py-2 font-medium">{isEn ? 'Severity' : 'Criticité'}</th>
                <th className="py-2 font-medium">{isEn ? 'Anomaly' : 'Anomalie'}</th>
                <th className="py-2 font-medium">{isEn ? 'Metric' : 'Mesure'}</th>
                <th className="py-2 font-medium">{isEn ? 'Status' : 'Statut'}</th>
                <th className="py-2 font-medium text-right">{isEn ? 'Action' : 'Action'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {alerts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    {isEn
                      ? 'No anomalies logged. Run a scan above to inspect registers, margins, and stock movements.'
                      : 'Aucune anomalie détectée. Lancez un audit pour analyser les caisses, remises et mouvements.'}
                  </td>
                </tr>
              ) : (
                alerts.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <td className="py-2.5">
                      <span
                        className={`font-mono font-semibold uppercase ${
                          a.severity === 'critical' ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {a.severity}
                      </span>
                    </td>
                    <td className="py-2.5">
                      <p className="font-semibold text-slate-900">{a.title}</p>
                      <p className="text-slate-600">{a.description}</p>
                      <p className="text-[11px] text-slate-400">{formatDateTime(a.createdAt)}</p>
                    </td>
                    <td className="py-2.5 font-mono text-slate-800">{a.metricValue}</td>
                    <td className="py-2.5 text-slate-600">{a.status}</td>
                    <td className="py-2.5 text-right">
                      {a.status !== 'resolved' && (
                        <button
                          type="button"
                          onClick={() => handleAlertStatus(a.id, 'resolved')}
                          className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Resolve' : 'Résoudre'}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Predictive Replenishment Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <TrendingDown className="w-4 h-4 text-emerald-700" />
          <h2 className="font-display text-base font-semibold text-slate-900">
            {isEn ? '30-Day Stock Velocity & Replenishment Forecasts' : 'Prévisions de Rupture & Réapprovisionnement (30j)'}
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-left">
                <th className="py-2 font-medium">{isEn ? 'Product' : 'Produit'}</th>
                <th className="py-2 font-medium text-right">{isEn ? 'Stock' : 'Stock'}</th>
                <th className="py-2 font-medium text-right">{isEn ? 'Sold 30d' : 'Vendus 30j'}</th>
                <th className="py-2 font-medium text-right">{isEn ? 'Daily Rate' : 'Rythme / jour'}</th>
                <th className="py-2 font-medium text-right">{isEn ? 'Days Left' : 'Jours restants'}</th>
                <th className="py-2 font-medium">{isEn ? 'Status' : 'Diagnostic'}</th>
                <th className="py-2 font-medium text-right">{isEn ? 'Suggested PO' : 'Qté conseillée'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {forecasts.slice(0, 20).map((f) => (
                <tr key={f.productId} className="hover:bg-slate-50">
                  <td className="py-2.5 font-medium text-slate-900">
                    {f.productName} <span className="font-mono text-slate-400">· {f.sku}</span>
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{f.currentStock}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{f.qtySold30d}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{f.dailyVelocity}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">
                    {f.daysUntilStockout !== null ? `${f.daysUntilStockout} j` : '—'}
                  </td>
                  <td className="py-2.5">
                    <span
                      className={`font-semibold ${
                        f.status === 'critical'
                          ? 'text-red-700'
                          : f.status === 'warning'
                            ? 'text-amber-700'
                            : f.status === 'dormant'
                              ? 'text-slate-500'
                              : 'text-emerald-700'
                      }`}
                    >
                      {f.status}
                    </span>
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                    {f.suggestedOrderQty > 0 ? `+${f.suggestedOrderQty} (${formatFcfa(f.estimatedOrderCost)})` : '—'}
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
