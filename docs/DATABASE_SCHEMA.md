# Schéma Base de Données PostgreSQL — KolaCommerce (36 Tables)

L'ensemble du schéma est géré dans `src/db/schema.ts` avec Drizzle ORM et appliqué via `drizzle-kit push`.

## 1. Identité, Multi-Entreprises & Établissements
1. `users` : Comptes utilisateurs Firebase (`uid`, `email`, `full_name`, `preferred_language`).
2. `companies` : Entreprises isolées (`rccm`, `nif`, `currency`, `logo_url`, `document_footer`, `default_doc_language`, `ai_provider`, paramètres fidélité).
3. `stores` : Boutiques, points de vente et entrepôts centraux (`store_type`: `retail` | `warehouse` | `pos`, `parent_warehouse_id`, `manager_user_id`).
4. `company_memberships` : Appartenance utilisateur ↔ entreprise, rôle, `store_ids[]`, `permissions[]`.
5. `audit_logs` : Journal immuable des actions sensibles.

## 2. Catalogue, Tarification Multi-Boutiques & Inventaire
6. `categories` : Catégories produits par entreprise.
7. `products` : Références (`sku`, `barcode`, `cost_price`, `selling_price`, `min_stock_alert`, `track_batches`).
8. `store_product_prices` : Tarifs de vente spécifiques par établissement (`company_id`, `store_id`, `product_id`, `selling_price`).
9. `product_price_history` : Historique des changements de prix d'achat/vente.
10. `store_stocks` : Stock courant par `(store_id, product_id)` verrouillé via `FOR UPDATE`.
11. `product_batches` : Lots et dates de péremption.
12. `stock_movements` : Grand livre immuable des entrées, sorties, ventes, retours, avaries et transferts.
13. `stock_transfers` : Transferts inter-établissements (`pending` / `completed`).
14. `stock_transfer_items` : Lignes de transfert.
15. `stock_counts` : Sessions d'inventaire physique.
16. `stock_count_items` : Écarts constatés par produit.

## 3. Achats, Fournisseurs & Clients
17. `suppliers` : Fournisseurs et solde dû (`balance_owed`).
18. `purchase_orders` : Bons de commande fournisseurs.
19. `purchase_order_items` : Lignes commandées et quantités reçues.
20. `supplier_payments` : Règlements fournisseurs.
21. `customers` : Clients particuliers / B2B (`loyalty_points`, `credit_balance`, `credit_limit`, `last_reminder_at`, `total_spent`).

## 4. Ventes, POS, Paiements, Caisse & Documents
22. `cash_registers` : Sessions de caisse (`opening_float`, `expected_balance`, `counted_balance`, `discrepancy`).
23. `cash_movements` : Mouvements d'espèces hors/avec ventes.
24. `expenses` : Dépenses opérationnelles par boutique.
25. `sales` : Ventes POS (`idempotency_key` unique par entreprise, totaux, marge via `cost_of_goods`).
26. `sale_items` : Lignes de vente.
27. `sale_payments` : Paiements multi-modes (`cash`, `tmoney`, `flooz`, `card`, `bank_transfer`, `credit`, `loyalty`) avec statut `pending_external` / `confirmed`.
28. `commercial_documents` : Devis, factures proforma/définitives et bons de livraison (`language`: `fr` | `en`, `verification_token` unique pour QR d'authenticité).

## 5. Notifications & Synchronisation Hors-Ligne
29. `notifications` : Alertes automatiques (stock bas, écart caisse, Mobile Money en attente).
30. `sync_operations` : Journal d'idempotence pour la synchronisation batch mobile/offline.

## 6. Intelligence, SaaS, API Externe & Conformité
31. `anomaly_alerts` : Anomalies détectées (`cash_discrepancy`, `abnormal_discount`, `below_cost_sale`, `stock_loss`).
32. `ai_usage_logs` : Historique et consommation d'appels IA par entreprise, utilisateur et fournisseur.
33. `subscription_plans` : Formules SaaS (`essential`, `pro`, `network`) avec quotas et modules inclus.
34. `company_subscriptions` : Abonnement actif ou essai 14 jours de chaque entreprise.
35. `saas_invoices` : Factures d'abonnement SaaS (totalement séparées de la comptabilité commerciale des boutiques).
36. `company_modules`, `api_keys`, `user_consents`, `data_requests` *(36+ tables incluant clés API hashées SHA-256, consentements et demandes d'export/effacement)*.
