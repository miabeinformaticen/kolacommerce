# Rapport de Sécurité — KolaCommerce

## 1. Contrôles d'Authentification & Isolation Multi-Entreprises
- **JWT Firebase Admin (`src/middleware/auth.ts`)** : Vérification cryptographique des jetons `Authorization: Bearer <token>` côté serveur sur toutes les routes protégées.
- **Cloisonnement strict par entreprise (`company_memberships`)** : Chaque route `/api/v1/companies/:companyId/*` vérifie que l'utilisateur appartient activement à l'entreprise cible et possède la permission RBAC requise (`permissions.ts`), ainsi que l'accès à la boutique demandée (`storeIds`).
- **Row-Level Security PostgreSQL (`docs/sql/rls_policies.sql`)** : Barrière complémentaire au niveau moteur PostgreSQL (`app.current_company_id`).

## 2. Sécurité API, Validation & Anti-Abus
- **En-têtes HTTP (`src/middleware/security.ts`)** : `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
- **Validation stricte des entrées** : Schémas **Zod v4** (`validateBody`) sur les créations/modifications (documents, paramètres entreprise, préférences, abonnements, clés API, consentements, clients, magasins).
- **Limitation de débit (Rate Limiting)** :
  - `apiRateLimiter` (180 req/min par IP sur `/api/v1` et `/api`)
  - `aiRateLimiter` (20 req/min par utilisateur sur `/ai/*`)
  - `externalApiRateLimiter` (60 req/min par clé API sur `/external/*`)
- **Clés API externes (`api_keys`)** : Génération aléatoire (`crypto.randomBytes`), affichage du secret en clair une seule fois à la création, stockage exclusif du hash **SHA-256** en base et vérification des scopes (`catalog:read`, `inventory:read`).

## 3. Sécurité IA & Clés Sensibles
- **Secrets strictement côté serveur** : `GEMINI_API_KEY`, `SQL_USER`, `SQL_PASSWORD` ne sont jamais exposés dans le bundle Vite (`VITE_*`) ni dans le frontend.
- **Cloisonnement IA (RBAC Context Scoping)** : `askCommercialAssistant` injecte uniquement les chiffres des établissements autorisés à l'utilisateur (`storeIds`) et masque les marges/trésorerie si l'utilisateur ne dispose pas de `finance.read`.
- **Aucune simulation frauduleuse** : Les règlements Mobile Money (`tmoney`, `flooz`) restent `pending_external` jusqu'à confirmation explicite avec référence opérateur ; si `GEMINI_API_KEY` est absente, le fournisseur Gemini renvoie HTTP `503` (sans fausse réponse IA).

## 4. Intégrité Transactionnelle
- Verrous pessimistes `SELECT ... FOR UPDATE` sur `store_stocks` et `cash_registers` pour empêcher les ventes concurrentes en stock négatif.
- Clés d'idempotence (`idempotency_key`) uniques sur les ventes et la synchronisation hors-ligne.
