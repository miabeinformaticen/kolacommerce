# AUDIT SPRINT 0 — État initial et architecture validée

## 1. Analyse du dépôt existant au démarrage
- **État constaté** : Dépôt de démarrage vierge React 19 + Vite 8 + Express 4 + TypeScript (`package.json`, `vite.config.ts`, `index.html`, `src/App.tsx`). Aucun module Python/Alembic ou schéma existant n'était présent.
- **Décision d'architecture validée** :
  - Conservation du socle **Node.js / TypeScript + Express + Vite + React** natif du dépôt, connecté à une véritable instance **PostgreSQL (Cloud SQL)** via **Drizzle ORM** (`drizzle-orm/node-postgres` + `pg`) et sécurisé par **Firebase Auth (Google OAuth)** vérifié côté serveur (`firebase-admin`).
  - Portabilité totale vers **Windows 11 + PostgreSQL 16 local** grâce à la configuration paramétrée (`SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`).

## 2. Défauts prévenus dès la conception
- **Isolation multi-entreprises** : Chaque table métier porte une clé étrangère `company_id` vérifiée par le middleware `requireCompanyAccess()` qui contrôle l'appartenance active (`company_memberships`), les permissions granulaires et le périmètre `store_ids`.
- **Concurrence et intégrité stock** : Verrouillage pessimiste PostgreSQL (`SELECT ... FOR UPDATE`) ordonné par `product_id` pour prévenir les interblocages et tout passage en stock négatif.
- **Paiements Mobile Money (TMoney / Flooz)** : Aucune simulation de confirmation automatique. Les paiements sans référence opérateur vérifiée restent au statut `pending_external` jusqu'à confirmation explicite.
- **Rigueur financière** : Séparation explicite dans la base et l'interface entre Chiffre d'affaires, Coût des marchandises vendues (COGS), Marge brute, Dépenses et Trésorerie nette.
