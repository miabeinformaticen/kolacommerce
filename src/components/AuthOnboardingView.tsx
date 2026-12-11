import React, { useState } from 'react';
import { Building2, Store, ShieldCheck, ArrowRight, Sparkles } from 'lucide-react';
import { signInWithGoogle, authFetch } from '../lib/firebase.ts';

interface AuthScreenProps {
  loading: boolean;
  error: string | null;
}

export function SignInScreen({ loading, error }: AuthScreenProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setSigningIn(true);
    setLocalError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error(err);
      setLocalError('La connexion Google a été interrompue ou refusée.');
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            KolaCommerce
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <span className="whitespace-nowrap shrink-0">Multi-Entreprises</span>
            <span className="whitespace-nowrap shrink-0">POS &amp; Mobile Money</span>
            <span className="whitespace-nowrap shrink-0">Stocks &amp; Achats</span>
            <span className="whitespace-nowrap shrink-0">Finances FCFA</span>
          </nav>
          <button
            type="button"
            onClick={handleSignIn}
            disabled={loading || signingIn}
            className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            {signingIn ? 'Connexion...' : 'Se connecter'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="text-xs font-medium text-emerald-700 tracking-wide">
            Plateforme Commerciale SaaS · Togo &amp; Afrique de l’Ouest · FCFA
          </p>
          <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 leading-tight">
            Pilotez vos boutiques, vos stocks et votre caisse depuis une seule plateforme.
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
            Conçue pour les commerces et réseaux de distribution togolais : séparation stricte entre entreprises, point de vente rapide avec espèces et Mobile Money (TMoney / Flooz), inventaires physiques, achats fournisseurs et suivi réel de la marge et de la trésorerie.
          </p>

          {(error || localError) && (
            <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {localError || error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={handleSignIn}
              disabled={loading || signingIn}
              className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              <span>{signingIn ? 'Ouverture de Google...' : 'Accéder à mon espace avec Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-8 border-t border-slate-200">
            <div>
              <p className="text-sm font-semibold text-slate-900">Isolation PostgreSQL</p>
              <p className="text-xs text-slate-500 mt-1">
                Données cloisonnées par entreprise et accès vérifiés par boutique.
              </p>
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">POS &amp; Mobile Money</p>
              <p className="text-xs text-slate-500 mt-1">
                Validation explicite TMoney / Flooz sans simulation de paiement.
              </p>
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">Rigueur Financière</p>
              <p className="text-xs text-slate-500 mt-1">
                Distinction claire entre chiffre d’affaires, marge brute et trésorerie.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs text-slate-500">Aperçu Opérationnel</p>
              <p className="font-display text-base font-semibold text-slate-900">
                Togo Négoce · Assigamé &amp; Kara
              </p>
            </div>
            <span className="text-xs font-mono text-emerald-700 font-medium">XOF / FCFA</span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="aspect-square rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
              <img
                src="/src/assets/images/prod_riz_parfume_1796955479612.jpg"
                alt="Riz parfumé 25 kg"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="aspect-square rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
              <img
                src="/src/assets/images/prod_pagne_wax_1796955480850.jpg"
                alt="Pagne Wax Hollandais"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className="space-y-2 text-xs text-slate-600 pt-2 border-t border-slate-100">
            <div className="flex justify-between">
              <span>Riz Parfumé Jasmin 25 kg</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">15 500 FCFA</span>
            </div>
            <div className="flex justify-between">
              <span>Pagne Wax Hollandais 6 Yards</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">28 500 FCFA</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

interface OnboardingProps {
  userEmail: string;
  onCompleted: () => Promise<void>;
}

export function OnboardingView({ userEmail, onCompleted }: OnboardingProps) {
  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [rccm, setRccm] = useState('');
  const [nif, setNif] = useState('');
  const [city, setCity] = useState('Lomé');
  const [phone, setPhone] = useState('+228 ');
  const [storeName, setStoreName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await authFetch('/api/companies', {
        method: 'POST',
        body: JSON.stringify({ name, legalName, rccm, nif, city, phone, storeName }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur lors de la création');
      await onCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSeedDemo = async () => {
    setSeeding(true);
    setError(null);
    try {
      const res = await authFetch('/api/companies/seed-demo', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur lors du chargement de la démo');
      await onCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-12 px-6">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="space-y-2">
          <p className="text-xs text-slate-500">Connecté en tant que {userEmail}</p>
          <h1 className="font-display text-3xl font-bold text-slate-900">
            Configuration initiale de votre espace commercial
          </h1>
          <p className="text-sm text-slate-600">
            Créez votre première entreprise et sa boutique principale, ou chargez l’entreprise modèle togolaise pour tester immédiatement l’ensemble des modules.
          </p>
        </div>

        {error && (
          <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <form
            onSubmit={handleCreate}
            className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
              <Building2 className="w-5 h-5 text-emerald-700" />
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Nouvelle entreprise
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nom commercial *
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex : Établissements Kodjo & Fils"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Raison sociale
                </label>
                <input
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder="SARL / Entreprise Individuelle"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Téléphone
                </label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  RCCM (optionnel)
                </label>
                <input
                  value={rccm}
                  onChange={(e) => setRccm(e.target.value)}
                  placeholder="TG-LFW-01-..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  NIF (optionnel)
                </label>
                <input
                  value={nif}
                  onChange={(e) => setNif(e.target.value)}
                  placeholder="100..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ville principale
                </label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="Lomé">Lomé</option>
                  <option value="Kara">Kara</option>
                  <option value="Sokodé">Sokodé</option>
                  <option value="Atakpamé">Atakpamé</option>
                  <option value="Kpalimé">Kpalimé</option>
                  <option value="Dapaong">Dapaong</option>
                  <option value="Tsévié">Tsévié</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nom de la 1re boutique
                </label>
                <input
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="Ex : Boutique Assigamé"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || seeding}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Création en cours...' : 'Créer mon entreprise et démarrer'}
            </button>
          </form>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="flex items-center gap-2.5">
                <Store className="w-5 h-5 text-slate-700" />
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  Environnement de démonstration
                </h2>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Générez immédiatement une entreprise complète dans PostgreSQL avec deux boutiques actives (Lomé Assigamé &amp; Kara), 6 produits tarifés en FCFA, des lots avec péremptions, des fournisseurs, des clients B2B/particuliers et une caisse ouverte.
              </p>
              <ul className="space-y-2 text-xs text-slate-600">
                <li className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Compte administrateur propriétaire rattaché à {userEmail}</span>
                </li>
                <li className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Données réelles prêtes pour le POS, les transferts et les rapports PDF</span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={handleSeedDemo}
              disabled={seeding || submitting}
              className="w-full py-2.5 px-4 text-sm font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {seeding ? 'Initialisation PostgreSQL...' : 'Charger la démo Togo Négoce'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
