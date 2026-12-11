# Documentation API REST v1 — KolaCommerce

Base URL : `/api/v1` (alias rétrocompatible `/api` également monté).

Toutes les routes `/api/v1/companies/:companyId/*` exigent `Authorization: Bearer <Firebase_ID_Token>` et vérifient l'appartenance active dans `company_memberships`, les permissions RBAC, l'activation éventuelle du module et les boutiques autorisées (`storeIds`).

## 1. Santé & Plans Publics
- `GET /api/v1/health` — État de l'API et version (`v1`).
- `GET /api/v1/saas/plans` — Liste des 3 formules SaaS (`essential`, `pro`, `network`) et du catalogue des 9 modules.
- `GET /api/v1/documents/verify/:token` — Vérification publique d'authenticité d'un devis/facture/bon de livraison via son jeton QR.

## 2. Identité, Préférences & Organisation
- `GET /api/v1/me` — Profil utilisateur (`preferredLanguage`), entreprises accessibles, modules activés et établissements autorisés.
- `PATCH /api/v1/me/preferences` — Enregistre la langue UI préférée (`fr` | `en`).
- `POST /api/v1/companies` — Création entreprise + établissement initial + initialisation essai SaaS 14 jours.
- `POST /api/v1/companies/seed-demo` — Génération transactionnelle de l'entreprise modèle togolaise (`Togo Négoce & Distribution`).
- `PATCH /api/v1/companies/:companyId/settings` — Mise à jour identité légale (`rccm`, `nif`), pied de page PDF, `defaultDocLanguage` et `aiProvider`.
- `GET /api/v1/companies/:companyId/stores` · `POST /api/v1/companies/:companyId/stores` · `PATCH /api/v1/companies/:companyId/stores/:storeId` — Gestion multi-établissements (`retail`, `warehouse`, `pos`, `parentWarehouseId`).
- `GET /api/v1/companies/:companyId/members` · `POST /api/v1/companies/:companyId/members` · `PATCH /api/v1/companies/:companyId/members/:membershipId` — RBAC et affectation par boutique.
- `GET /api/v1/companies/:companyId/audit-logs` — Journal d'audit.

## 3. Catalogue & Tarification Multi-Boutiques
- `GET /api/v1/companies/:companyId/categories` · `POST /api/v1/companies/:companyId/categories`
- `GET /api/v1/companies/:companyId/products` · `POST /api/v1/companies/:companyId/products` · `PATCH /api/v1/companies/:companyId/products/:productId`
- `PUT /api/v1/companies/:companyId/stores/:storeId/prices` — Définition d'un prix de vente spécifique à un établissement.
- `GET /api/v1/companies/:companyId/products/:productId/price-history`
- `POST /api/v1/companies/:companyId/products/import-csv`

## 4. Stocks & Entrepôts
- `GET /api/v1/companies/:companyId/inventory/overview` — Stocks par établissement et valorisation.
- `GET /api/v1/companies/:companyId/inventory/movements` — Grand livre immuable.
- `POST /api/v1/companies/:companyId/inventory/adjustments` — Entrée, sortie, ajustement, avarie ou perte justifiée (`FOR UPDATE` + `idempotencyKey`).
- `GET /api/v1/companies/:companyId/inventory/batches` — Lots et péremptions.
- `GET /api/v1/companies/:companyId/inventory/transfers` · `POST /api/v1/companies/:companyId/inventory/transfers` — Transferts inter-établissements.
- `GET /api/v1/companies/:companyId/inventory/counts` · `POST /api/v1/companies/:companyId/inventory/counts`

## 5. Achats, Fournisseurs & Clients
- `GET /api/v1/companies/:companyId/suppliers` · `POST /api/v1/companies/:companyId/suppliers`
- `GET /api/v1/companies/:companyId/purchase-orders` · `POST /api/v1/companies/:companyId/purchase-orders` · `POST /api/v1/companies/:companyId/purchase-orders/:poId/receive`
- `POST /api/v1/companies/:companyId/supplier-payments`
- `GET /api/v1/companies/:companyId/customers` · `POST /api/v1/companies/:companyId/customers` · `PATCH /api/v1/companies/:companyId/customers/:customerId` (`creditLimit`) · `GET /api/v1/companies/:companyId/customers/:customerId/history` · `POST /api/v1/companies/:companyId/customers/:customerId/repay` · `POST /api/v1/companies/:companyId/customers/:customerId/remind`

## 6. POS, Caisse, Finances & Synchronisation Hors-Ligne
- `GET /api/v1/companies/:companyId/registers` · `POST /api/v1/companies/:companyId/registers/open` · `POST /api/v1/companies/:companyId/registers/:registerId/close`
- `GET /api/v1/companies/:companyId/cash-movements` · `GET /api/v1/companies/:companyId/expenses` · `POST /api/v1/companies/:companyId/expenses`
- `GET /api/v1/companies/:companyId/sales` · `POST /api/v1/companies/:companyId/sales` · `POST /api/v1/companies/:companyId/payments/:paymentId/confirm` · `POST /api/v1/companies/:companyId/sales/:saleId/refund`
- `GET /api/v1/companies/:companyId/dashboards` · `GET /api/v1/companies/:companyId/notifications` · `GET /api/v1/companies/:companyId/search?q=...`
- `GET /api/v1/companies/:companyId/sync/bootstrap` · `POST /api/v1/companies/:companyId/sync/batch`

## 7. Devis, Factures & QR Codes
- `GET /api/v1/companies/:companyId/documents` · `POST /api/v1/companies/:companyId/documents`
- `POST /api/v1/companies/:companyId/documents/:docId/convert` — Conversion devis → facture ou bon de livraison.
- `PATCH /api/v1/companies/:companyId/documents/:docId/status`
- `GET /api/v1/companies/:companyId/documents/:docId/qr` — Image PNG Data URL du QR de vérification.

## 8. Intelligence, Prévisions, Vocal & IA
- `GET /api/v1/companies/:companyId/anomalies` · `POST /api/v1/companies/:companyId/anomalies/scan` · `PATCH /api/v1/companies/:companyId/anomalies/:alertId`
- `GET /api/v1/companies/:companyId/forecasts` — Horizon de rupture 30 jours et quantités conseillées.
- `GET /api/v1/companies/:companyId/products/:productId/qr` — Étiquette QR produit.
- `POST /api/v1/companies/:companyId/voice/parse` — Résolution de commandes vocales métier FR/EN.
- `POST /api/v1/companies/:companyId/ai/assistant` · `POST /api/v1/companies/:companyId/ai/daily-summary` — Assistant IA (`gemini` / `local`) limité au périmètre RBAC.

## 9. SaaS, Modules, API Externe & Conformité
- `GET /api/v1/companies/:companyId/subscription` · `POST /api/v1/companies/:companyId/subscription/change` · `POST /api/v1/companies/:companyId/subscription/invoices/:invoiceId/pay`
- `PATCH /api/v1/companies/:companyId/modules/:moduleKey`
- `GET /api/v1/companies/:companyId/api-keys` · `POST /api/v1/companies/:companyId/api-keys` · `DELETE /api/v1/companies/:companyId/api-keys/:keyId`
- `GET /api/v1/external/catalog` · `GET /api/v1/external/stocks` *(Authentification `x-api-key` ou `Authorization: Bearer kc_...`, soumis à activation du module `api_access` et rate limiting)*.
- `GET /api/v1/companies/:companyId/compliance` · `POST /api/v1/companies/:companyId/consents` · `GET /api/v1/companies/:companyId/compliance/export` · `POST /api/v1/companies/:companyId/compliance/delete-request`
