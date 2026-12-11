# Analyse du projet — état consolidé

KolaCommerce est un monolithe TypeScript modulaire : React 19/Vite/Tailwind côté navigateur; Express 4 côté API; PostgreSQL 16 avec Drizzle; Firebase client et Admin pour l’identité; Zod pour des validations de routes. Le serveur sert le frontend Vite en développement et `dist` en production, expose 8 routeurs sous `/api/v1` et alias `/api`. Schéma relationnel Drizzle comprenant sociétés, boutiques, memberships, catalogue, stocks/mouvements, achats, clients, caisse, ventes, documents et SaaS.

Modules frontend : tableau de bord, POS, catalogue/inventaire, documents, intelligence, finances, achats/clients, conformité, onboarding et synchronisation. Backend : organisation, catalogue, inventaire, achats/clients, POS/finance, documents, intelligence, SaaS. Auth Firebase est synchronisée à `users`; le middleware contrôle membership, permission et portée boutique. Moteur commerce utilise transactions et verrous pour des flux métier, mais la couverture d’intégration est réduite.

CI et Docker sont désormais configurés Bun avec `bun.lock` conservé et installation gelée. La route de paiement client est désactivée en attendant vérification fournisseur réelle. État Git initial du lot : modifications non commitées d’audits antérieurs, préservées.
