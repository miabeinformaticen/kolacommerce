# Installation Locale sur Windows 11 (PostgreSQL 16 + Node.js)

Ce guide explique comment exécuter **KolaCommerce** localement sur Windows 11 avec PostgreSQL 16.

## 1. Vérifier les outils installés (PowerShell)
```powershell
node -v
npm -v
psql --version
```
Prérequis recommandés : **Node.js 20+ (LTS)** et **PostgreSQL 16** (`psql`, `pg_dump`, `pg_restore` dans le `PATH`).

## 2. Créer la base et l'utilisateur PostgreSQL 16
Dans SQL Shell (`psql`) avec l'utilisateur `postgres` :
```sql
CREATE USER commerce_app WITH PASSWORD 'mot_de_passe_local_securise';
CREATE DATABASE commerce_platform OWNER commerce_app;
\c commerce_platform
GRANT ALL PRIVILEGES ON SCHEMA public TO commerce_app;
```

## 3. Configurer les variables d'environnement
Copiez `.env.example` vers `.env` à la racine du projet :
```powershell
Copy-Item .env.example .env
```
Renseignez `.env` :
```env
SQL_HOST=localhost
SQL_PORT=5432
SQL_USER=commerce_app
SQL_PASSWORD=mot_de_passe_local_securise
SQL_DB_NAME=commerce_platform
SQL_ADMIN_USER=postgres
SQL_ADMIN_PASSWORD=votre_mot_de_passe_postgres
GEMINI_API_KEY=votre_cle_gemini_serveur_optionnelle
```

## 4. Installer les dépendances et appliquer le schéma (36 tables)
```powershell
npm install
npx drizzle-kit push --config=src/db/drizzle.config.ts --force
```

## 5. Exécuter les contrôles qualité & tests PostgreSQL
```powershell
npm run lint
npm run build
npm test
```

## 6. Démarrer l'application (Port 3000)
```powershell
npm run dev
```
Ouvrez `http://localhost:3000` dans votre navigateur.

## 7. Option Docker Desktop sur Windows 11
```powershell
docker compose up -d --build
docker compose exec app npx drizzle-kit push --force --config=src/db/drizzle.config.ts
```
