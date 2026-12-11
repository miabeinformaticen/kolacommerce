# Architecture Logicielle — KolaCommerce

## 1. Vue d'ensemble modulaire
KolaCommerce repose sur une architecture modulaire séparation stricte **Frontend React/Vite** ↔ **API REST versionnée `/api/v1/*` (Express + TypeScript)** ↔ **PostgreSQL 16 via Drizzle ORM**.

### Couches Backend (`src/`)
- **`src/db/`** : Schéma relationnel PostgreSQL (`schema.ts`, 36 tables), connexion poolée (`index.ts`) et configuration Drizzle (`drizzle.config.ts`) compatible Cloud SQL Unix socket (AI Studio) et TCP (`SQL_PORT=5432`, Windows 11 / Docker).
- **`src/middleware/`** :
  - `auth.ts` : Vérification JWT Firebase Admin (`requireAuth`), contrôle d'appartenance entreprise + RBAC + scope établissement (`requireCompanyAccess`), journal d'audit (`recordAuditLog`), authentification par clé API SHA-256 (`requireApiKey`).
  - `security.ts` : En-têtes HTTP de durcissement (`securityHeaders`), rate limiting en mémoire (`apiRateLimiter`, `aiRateLimiter`, `externalApiRateLimiter`), validation stricte des corps JSON via Zod v4 (`validateBody`).
- **`src/services/`** :
  - `permissions.ts` : Matrice RBAC granulaire (`owner`, `manager`, `cashier`, `stock_clerk`) + permissions étendues (`documents.manage`, `intelligence.read`, `ai.use`, `billing.manage`, `api_keys.manage`).
  - `commerce-engine.ts` : Moteur transactionnel ACID (`executeSaleTx`, `transferStockTx`, `adjustStoreStockTx`, `confirmMobileMoneyPaymentTx`, `refundSaleTx`) avec verrous pessimistes `FOR UPDATE`, tarification par boutique (`store_product_prices`), contrôle du plafond de crédit (`customers.credit_limit`) et idempotence stricte.
  - `intelligence.ts` :
    - Prévisions de rupture 30 jours (`computeInventoryForecasts`).
    - Audit déterministe d'anomalies (`runAnomalyScan`).
    - Parseur de commandes vocales métier FR/EN (`resolveVoiceCommand`).
    - Assistant IA multi-fournisseurs (`askCommercialAssistant`) supportant **Gemini serveur (`gemini-4-hydrogen`)** et **moteur local déterministe (`local`)**, strictement filtré par les boutiques et permissions RBAC de l'utilisateur appelant.
  - `saas.ts` : Catalogue de 9 modules activables (`company_modules`), 3 formules (`Essentiel`, `Pro`, `Réseau`) avec essai 14 jours, contrôle de quotas (`checkPlanQuota`) et middleware `requireModuleEnabled`.
  - `seed.ts` : Provisionnement transactionnel de l'entreprise modèle togolaise (`Togo Négoce & Distribution` : entrepôt central `ENT-LOM` + boutiques Lomé & Kara, devis, facture, stock, clients, fournisseurs).
- **`src/routes/`** : 8 routeurs découplés montés sous `/api/v1` (et `/api` pour rétrocompatibilité).

### Couches Frontend (`src/`)
- **Internationalisation indépendante (`src/i18n/translations.ts`)** : La langue de l'interface (`uiLang` : `fr` | `en`) est indépendante de la langue des documents commerciaux PDF (`company.defaultDocLanguage` ou choix par document).
- **Vues métier (`src/components/`)** :
  - `DashboardView.tsx` : Bascule Vue Propriétaire / Vue Gérant.
  - `PosView.tsx` : Caisse tactile + lecteur code-barres + dictée vocale rapide + tarification boutique + file hors-ligne.
  - `CatalogInventoryView.tsx` : Catalogue, tarification spécifique par boutique, QR codes produits, inventaires, lots, transferts inter-entrepôts.
  - `DocumentsView.tsx` : Devis, factures, bons de livraison PDF bilingues avec QR de vérification publique.
  - `IntelligenceView.tsx` : Prévisions 30j, audit anomalies, assistant IA multi-fournisseurs et commandes vocales.
  - `SaasComplianceView.tsx` : Formules d'abonnement, facturation SaaS séparée, activation modulaire, clés API externes et conformité légale.
