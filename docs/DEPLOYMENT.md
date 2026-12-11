# Guide de Déploiement — Docker, CI/CD & Cloud

## 1. Déploiement Docker Compose (Auto-hébergement / VPS / Serveur Entreprise)
1. Copiez `.env.example` vers `.env` et renseignez au minimum `SQL_PASSWORD` et `GEMINI_API_KEY` (si vous activez Gemini).
2. Construisez et démarrez la stack (`PostgreSQL 16` + `KolaCommerce Node 22`) :
   ```bash
   docker compose up -d --build
   ```
3. Appliquez le schéma PostgreSQL dans le conteneur applicatif :
   ```bash
   docker compose exec app npx drizzle-kit push --force --config=src/db/drizzle.config.ts
   ```
4. Vérifiez la santé de l'API :
   ```bash
   curl http://localhost:3000/api/v1/health
   ```

## 2. Déploiement Cloud Run + Cloud SQL
- Le `Dockerfile` multi-étapes produit une image Node.js 22 légère compilant le frontend (`npm run build`) et démarrant Express (`npm start`) sur le port `3000` (configurable via `PORT`).
- Sur Cloud Run avec Cloud SQL Auth Proxy (Unix Socket), renseignez `SQL_HOST=/cloudsql/<PROJECT>:<REGION>:<INSTANCE>` et **laissez `SQL_PORT` vide**.
- En environnement TCP standard (RDS, VPS, Docker, Windows 11), renseignez `SQL_HOST` et `SQL_PORT=5432`.

## 3. Pipeline CI/CD GitHub Actions (`.github/workflows/ci.yml`)
À chaque `push` ou `pull_request` sur `main` / `master`, le pipeline exécute automatiquement :
1. Démarrage d'un service `postgres:16-alpine`.
2. Vérification TypeScript (`npm run lint`).
3. Compilation production Vite (`npm run build`).
4. Application du schéma (`drizzle-kit push --force`).
5. Exécution complète des tests d'intégration PostgreSQL et HTTP (`npm test`).
