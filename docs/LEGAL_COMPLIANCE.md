# Conformité Légale, Données Personnelles & Conservation Comptable

> **Avertissement important** : Les éléments ci-dessous constituent une architecture technique de conformité préparatoire adaptée au marché togolais et ouest-africain. Une revue formelle par un conseil juridique local (et l'IPDCP le cas échéant) est recommandée avant l'exploitation commerciale à grande échelle.

## 1. Protection des Données Personnelles (Togo — Loi n°2019-014 & Bonnes pratiques RGPD)
- **Consentements tracés (`user_consents`)** : Enregistrement horodaté par entreprise et utilisateur pour les CGU, la politique de confidentialité et le traitement analytique IA.
- **Droit d'accès et portabilité (`GET /api/v1/companies/:companyId/compliance/export`)** : Export JSON structuré des données de l'entreprise (établissements, catalogue, clients, ventes, audit).
- **Droit à l'effacement / anonymisation (`POST /api/v1/companies/:companyId/compliance/delete-request`)** : Enregistrement tracé dans `data_requests` et `audit_logs` permettant de traiter la demande tout en respectant les obligations légales de conservation comptable.

## 2. Conservation Comptable & Fiscale (Espace UEMOA / OHADA)
- Les factures, reçus, écritures de caisse et mouvements de stock (`sales`, `commercial_documents`, `stock_movements`, `audit_logs`) sont conservés sans altération silencieuse (les annulations passent par des écritures compensatoires `refunded` / mouvements inverses).
- Les factures SaaS de la plateforme (`saas_invoices`) sont strictement séparées des recettes commerciales des boutiques clientes.
- Les documents commerciaux embarquent les mentions légales paramétrables (`RCCM`, `NIF`, pied de page) et un jeton de vérification d'authenticité par QR code.
