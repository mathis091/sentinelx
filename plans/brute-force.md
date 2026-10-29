# Attack Plan — Brute force de connexion

## Règles d’engagement

- Attaque limitée au conteneur SupportDesk local.
- Cible autorisée : `http://127.0.0.1:3000`.
- Aucun réseau tiers, aucune adresse publique et aucun scan externe.
- Utiliser uniquement les comptes de démonstration du seed.

## Périmètre

`POST /login`.

## Vecteur

Envoi de plusieurs mots de passe invalides pour un même compte et une même adresse source simulée.

## Outil

`curl` et le script `scripts/attacks/brute-force.sh`.

## Critères de succès

- Une alerte Wazuh est générée.
- La règle attendue est `100010` ou la règle finale documentée.
- La sévérité est au minimum de niveau 10.
- L’alerte apparaît en moins de 2 minutes.

## Critères d’arrêt

- Arrêter dès qu’une alerte est visible.
- Arrêter après 10 requêtes maximum.
- Arrêter immédiatement si la cible n’est pas `127.0.0.1`.

## Mapping MITRE ATT&CK

`T1110 — Brute Force`.
