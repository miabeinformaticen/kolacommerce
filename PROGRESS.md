# PROGRESS — Suivi Permanent KolaCommerce

| Phase | Module / Périmètre | Statut | Détail & Vérification |
| :--- | :--- | :--- | :--- |
| **Phase 1** | Noyau Identity, Catalog & Inventory | **Terminé · Fonctionnel · Testé** | Schéma Drizzle PostgreSQL appliqué (36 tables), RBAC, produits, prix par établissement, mouvements immuables. |
| **Phase 2** | Sécurité, PostgreSQL, RLS & Isolation multi-entreprises | **Terminé · Fonctionnel · Testé** | Middleware `requireAuth`, `requireCompanyAccess`, `securityHeaders`, rate limiters, validation Zod v4, clés API SHA-256, RLS `docs/sql/rls_policies.sql`. |
| **Phase 3** | Connexion, Frontend, Entreprises & Établissements | **Terminé · Fonctionnel · Testé** | Google Sign-In, onboarding guidé, démo togolaise (`Togo Négoce & Distribution`), entrepôt central (`ENT-LOM`) + boutiques liées, rôles & permissions. |
| **Phase 4** | Gestion avancée des stocks | **Terminé · Fonctionnel · Testé** | Ajustements justifiés, avaries/pertes, lots/péremptions, transferts atomiques `FOR UPDATE`, inventaires physiques, QR codes produits. |
| **Phase 5** | Fournisseurs, Achats & Clients | **Terminé · Fonctionnel · Testé** | Bons de commande, réceptions partielles/complètes, dettes fournisseurs, clients B2B/particuliers, plafonds de crédit (`credit_limit`), relances & fidélité. |
| **Phase 6** | POS, Ventes, Paiements & Caisse | **Terminé · Fonctionnel · Testé** | Scan code-barres, dictée vocale rapide, prix par boutique, remises RBAC, espèces, TMoney/Flooz (confirmation explicite), crédit plafonné, reçus PDF. |
| **Phase 7** | Devis, Factures, Bons de livraison & QR | **Terminé · Fonctionnel · Testé** | Numérotation séquentielle, conversion devis → facture/BL, langue PDF indépendante (`fr`/`en`), QR code d'authenticité + vérification publique `/api/v1/documents/verify/:token`. |
| **Phase 8** | Intelligence, Prévisions, Vocal & IA Multi-Fournisseurs | **Terminé · Fonctionnel · Testé** | Détection déterministe d'anomalies (écarts caisse, remises >25%, ventes sous coût), prévisions de rupture 30j, parser vocal FR/EN, assistant Gemini (`gemini-4-hydrogen`) + moteur local cloisonné par RBAC. |
| **Phase 9** | SaaS, Plans, Quotas, Modules & API Externe | **Terminé · Fonctionnel · Testé** | 3 plans (`Essentiel`, `Pro`, `Réseau`) avec essai 14 jours, facturation SaaS séparée, activation modulaire par entreprise, API `/api/v1/external/*`. |
| **Phase 10** | i18n Indépendante (FR/EN) & Conformité Légale | **Terminé · Fonctionnel · Testé** | Bascule UI FR/EN persistée par utilisateur, langue documents indépendante, consentements, export JSON & demande d'effacement (Loi Togo 2019-014 / RGPD / OHADA). |
| **Phase 11** | DevOps, Docker, CI/CD, Tests & Documentation | **Terminé · Fonctionnel · Testé** | `Dockerfile`, `docker-compose.yml`, `.github/workflows/ci.yml`, suite de tests PostgreSQL + HTTP end-to-end, documentation complète dans `docs/`. |

## Prochaine action
- Déploiement via `docker compose up -d` ou Cloud Run, ou exécution locale Windows 11 via `docs/WINDOWS_LOCAL_SETUP.md`.
