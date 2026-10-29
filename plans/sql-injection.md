# Attack Plan — SQL injection

## Règles d’engagement

- Attaque limitée au conteneur SupportDesk local.
- Cible autorisée : `http://127.0.0.1:3000`.
- Aucun outil ne doit viser une autre machine.
- Le payload reste limité à la détection et ne doit pas supprimer de données.

## Périmètre

`POST /tickets/search` après authentification locale.

## Vecteur

Payload de test contenant `UNION SELECT` ou `OR 1=1` dans le champ `search`.

## Outil

`curl` et le script `scripts/attacks/sql-injection.sh`.

## Critères de succès

- Une alerte SQL injection est générée.
- La règle attendue est `100020` ou la règle finale documentée.
- La sévérité est au minimum de niveau 10.
- L’alerte apparaît en moins de 2 minutes.

## Critères d’arrêt

- Arrêter dès l’apparition de l’alerte.
- Ne pas tenter de modification ou suppression SQL.
- Arrêter si l’application devient indisponible.

## Mapping MITRE ATT&CK

`T1190 — Exploit Public-Facing Application`.
