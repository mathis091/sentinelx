# Attack Plan — Path traversal

## Règles d’engagement

- Attaque limitée au conteneur SupportDesk local.
- Cible autorisée : `http://127.0.0.1:3000`.
- Ne pas lire de fichier sensible réel sur l’hôte.
- Utiliser uniquement un chemin de démonstration contrôlé.

## Périmètre

`GET /kb/view?doc=...`.

## Vecteur

Paramètre `doc` contenant `../` ou une variante URL-encodée.

## Outil

`curl` et le script `scripts/attacks/path-traversal.sh`.

## Critères de succès

- Une alerte path traversal est générée.
- La règle attendue est `100030` ou la règle finale documentée.
- La sévérité est au minimum de niveau 10.
- L’alerte apparaît en moins de 2 minutes.

## Critères d’arrêt

- Arrêter dès l’apparition de l’alerte.
- Ne pas poursuivre vers des chemins système.
- Arrêter si un fichier hors périmètre est effectivement retourné.

## Mapping MITRE ATT&CK

`T1006 — Direct Volume Access`.
