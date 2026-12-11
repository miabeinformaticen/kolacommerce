# Plan de Maintenance, Évolution & Maîtrise des Coûts

## 1. Maintenance Préventive & Évolutive
- **Hebdomadaire** : Vérification des journaux d'erreurs API, saturation disque PostgreSQL, consommation `ai_usage_logs` et taux d'échec des synchronisations hors-ligne.
- **Mensuelle** : Audit de dépendances (`npm audit --omit=dev`), mise à jour mineure Node.js / PostgreSQL, revue des index SQL sur `sales` et `stock_movements`.
- **Trimestrielle** : Test complet de restauration `pg_restore` sur environnement de staging et rotation des clés techniques externes.

## 2. Maîtrise des Coûts d'Infrastructure (Estimation indicative pour démarrage Afrique de l'Ouest)
- **Palier Démarrage (10 à 50 PME)** :
  - 1 serveur applicatif Cloud Run / VPS 2 vCPU, 2–4 Go RAM : **~10 000 à 20 000 FCFA / mois** (~15–30 EUR).
  - 1 instance PostgreSQL managée (scale-to-zero ou entrée de gamme, 10–20 Go SSD) : **~10 000 à 25 000 FCFA / mois** (~15–38 EUR).
  - Stockage sauvegardes chiffrées : **< 3 000 FCFA / mois**.
  - **Appels IA Gemini** : Encadrés par quotas mensuels stricts par formule (`Essentiel`: 30/mois, `Pro`: 300/mois, `Réseau`: 2 500/mois) + option moteur local sans coût API.
- **Modèle économique SaaS intégré (`subscription_plans`)** :
  - **Essentiel** : 15 000 FCFA / mois (essai gratuit 14 jours).
  - **Pro** : 39 000 FCFA / mois (essai gratuit 14 jours).
  - **Réseau** : 89 000 FCFA / mois (essai gratuit 14 jours).
  - *Point mort infrastructure estimé dès 2 à 3 clients payants.*
