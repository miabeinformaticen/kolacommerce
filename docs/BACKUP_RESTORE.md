# Sauvegardes, Restauration et Isolation RLS PostgreSQL

## 1. Sauvegarde logique (`pg_dump`)
### Windows 11 PowerShell
```powershell
$date = Get-Date -Format "yyyyMMdd_HHmmss"
New-Item -ItemType Directory -Force -Path .\backups | Out-Null
pg_dump -h localhost -p 5432 -U postgres -F c -b -v -f ".\backups\kolacommerce_$date.dump" commerce_platform
```

### Linux / Docker Compose
```bash
mkdir -p ./backups
docker compose exec -T db pg_dump -U "${SQL_USER:-commerce_app}" -F c "${SQL_DB_NAME:-commerce_platform}" > "./backups/kolacommerce_$(date +%Y%m%d_%H%M%S).dump"
```

## 2. Restauration testée (`pg_restore`)
Toujours valider la restauration sur une base temporaire avant toute intervention en production :
```powershell
createdb -h localhost -p 5432 -U postgres commerce_platform_restore_test
pg_restore -h localhost -p 5432 -U postgres -d commerce_platform_restore_test -v ".\backups\kolacommerce_YYYYMMDD_HHMMSS.dump"
```
Contrôle d'intégrité post-restauration :
```sql
SELECT COUNT(*) FROM companies;
SELECT COUNT(*) FROM sales;
SELECT COUNT(*) FROM stock_movements;
SELECT COUNT(*) FROM commercial_documents;
```

## 3. Stratégie RPO / RTO recommandée
- **Sauvegarde quotidienne automatisée** + export chiffré hors site (objet Cloud Storage / S3).
- **Point-in-Time Recovery (PITR)** activé sur Cloud SQL pour un RPO < 5 minutes.
- **Test trimestriel de restauration** documenté sur base isolée.

## 4. Politique de Row-Level Security (RLS) PostgreSQL
Consultez `docs/sql/rls_policies.sql` pour activer une deuxième barrière d'isolation moteur (`app.current_company_id`) en complément de l'API Express.
