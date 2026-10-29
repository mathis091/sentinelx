# Runbook — Brute force de connexion

## Préconditions

```bash
docker compose up -d supportdesk
curl -fsS http://127.0.0.1:3000/login >/dev/null
```

## Exécution

```bash
for attempt in 1 2 3 4 5; do
  curl -sS -o /dev/null -w "%{http_code}\n" -X POST http://127.0.0.1:3000/login \
    -H 'X-Forwarded-For: 203.0.113.42' \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data "email=admin%40supportdesk.local&password=wrong-${attempt}"
done
```

## Résultat attendu

- Cinq réponses `302`.
- Cinq événements `auth_failure` dans le log JSON.
- Une alerte Wazuh liée à la règle de répétition.

## Vérifications

```bash
docker compose logs --no-color supportdesk | tail -20
```

Documenter l’identifiant de règle, la sévérité et l’heure de l’alerte.

## Arrêt

Arrêter après la première alerte ou après cinq tentatives maximum.
