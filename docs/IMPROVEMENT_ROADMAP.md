# Feuille de route consolidée

## P0
- [x] Ne pas accepter une déclaration client comme confirmation de paiement; endpoint suspendu jusqu’à authentification du prestataire.
- [x] Refuser l’accès boutique non explicitement autorisé; vérifier appartenance boutique/entreprise.

## P1
- [x] Filtrer `/me` en SQL par companies du membership actif.
- [ ] Tests API multi-tenant sur tous les routeurs (lectures et mutations, documents, finances, exports, SaaS).
- [ ] Auditer chemins de retours/remboursements et opérations sous concurrence PostgreSQL.
- [ ] Implémenter webhook authentifié fournisseur avec event ID unique, montant/devise/commande vérifiés, journal durable et réconciliation quand credentials/contrat disponibles.

## P2
- [x] Bun unifié dans scripts/Docker/CI et lockfile gelé.
- [x] Tests unitaires permissions ajoutés, à exécuter avec Bun.
- [ ] Remplacer rate limiter mémoire pour déploiement multi-instance; TTL/limite mémoire en attendant.
- [ ] Migrations versionnées non destructives et CI sur DB jetable.
- [ ] Export conformité paginé/complétude traçable.

## P3
- [ ] Audit responsive, accessibilité et interactions réelles de tous les composants.
- [ ] Mesures de performance, métriques/alertes et exercice de restauration.
- [ ] Audit dépendances et tests frontend/end-to-end.
