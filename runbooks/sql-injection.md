# Runbook — SQL injection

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
curl -i -b /tmp/sentinelx.cookies -X POST http://127.0.0.1:3000/tickets/search \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "search=' UNION SELECT 1,2,3--"
```

## Résultat attendu

- La requête est reçue par SupportDesk.
- Le payload est présent dans `body`.
- Une règle SQL injection est déclenchée.
- Aucun ordre destructif n’est envoyé à SQLite.

## Arrêt

Arrêter dès que la trace et l’alerte sont observées.
