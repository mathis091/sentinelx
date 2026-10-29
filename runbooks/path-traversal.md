# Runbook — Path traversal

## Préconditions

```bash
docker compose up -d supportdesk
curl -fsS -c /tmp/sentinelx.cookies -X POST http://127.0.0.1:3000/login \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data 'email=jdupont%40supportdesk.local&password=User_123' \
  -o /dev/null
```

## Exécution

```bash
curl -i -b /tmp/sentinelx.cookies \
  'http://127.0.0.1:3000/kb/view?doc=..%2F..%2Foutside-demo.html'
```

## Résultat attendu

- La requête est journalisée.
- `url` ou `doc` contient le motif `../` décodé ou encodé.
- Une règle path traversal est déclenchée.
- Aucun fichier sensible réel n’est ciblé.

## Arrêt

Arrêter après l’apparition de l’alerte ou immédiatement si une ressource hors périmètre est retournée.
