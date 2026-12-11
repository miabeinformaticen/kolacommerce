# Historique des améliorations

## 2026-12-11 — consolidation
- Limitation du proxy de confiance via `TRUST_PROXY_HOPS` (défaut 0).
- Désactivation de la confirmation de facture SaaS à partir de données client (HTTP 501, aucune mutation en attendant fournisseur authentifié).
- Uniformisation Bun dans CI/Docker et installation frozen, lockfile conservé.
- `/me` filtre boutiques/modules en SQL selon companies autorisées.
- Garde boutique refuse portée vide pour rôles non-owner, rejette identifiants incorrects et vérifie l’appartenance entreprise.
- Tests unitaires ajoutés pour portée boutique et permissions; pas encore exécutés faute de Bun local.
