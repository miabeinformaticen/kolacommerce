# Audit technique consolidé

## Confirmé et traité dans le dépôt
- Proxy Express auparavant illimité : `server.ts` limite désormais les sauts via `TRUST_PROXY_HOPS`, défaut 0. Vérification statique seulement.
- Paiement SaaS : référence fournie par le client ne constituant pas preuve. Route de paiement retourne 501 sans mutation jusqu’à webhook/API fournisseur authentifié.
- `/me` chargeait toutes les boutiques/modules puis filtrait; les lectures SQL sont maintenant restreintes aux companies du membership actif.
- `canAccessStore` autorisait tout membre non-owner lorsque `storeIds=[]`; maintenant refus pour une boutique ciblée. `requireCompanyAccess` rejette les IDs invalides et vérifie en base que la boutique ciblée appartient au companyId de la route.
- Pipeline npm/Bun incohérent : Docker et CI alignés Bun frozen; `bun.lock` préservé.

## Constats et limites restantes
| Gravité | Statut | Zone | Impact / suite |
|---|---|---|---|
| Critique | Bloqué fonctionnellement par conception sûre | Paiement SaaS | Pas de paiement automatique tant qu’un fournisseur, ses clés sandbox, signatures/webhooks et contrat API ne sont pas disponibles. |
| Élevée | Revue non exhaustive | Routes de ressources imbriquées | Contrôler chaque requête par companyId, et storeId si applicable; tests tenant complets manquent. |
| Élevée | Couverture manquante | POS, remboursements, achats, dépenses, documents | Exécuter cas de concurrence/transactions sous PostgreSQL CI. |
| Moyenne | Risque confirmé | Rate limiter en mémoire | Non partagé multi-instance, Map sans TTL/borne ferme. |
| Moyenne | Opérationnel | Migrations | CI utilise push Drizzle sur DB éphémère, à valider; stratégie de migration versionnée à renforcer. |
| Moyenne | Données personnelles | Export conformité | Export borné à 500 ventes/200 logs peut être incomplet. |

## Sécurité et architecture
Firebase Admin vérifie les tokens; API keys stockées hachées SHA-256; Zod est employé sur plusieurs endpoints. Éviter d’exposer détails SQL. Vérifier que tous les endpoints sensibles appliquent permission dédiée. Les contraintes uniques existent sur memberships, SKU et stocks; relations/contraintes globales nécessitent audit plus approfondi. Aucun scan CVE ni audit visuel/accessibilité n’a été exécuté. Aucun constat hypothétique présenté comme bug certain.
