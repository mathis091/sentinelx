# SentinelX

SentinelX instrumente une application SupportDesk volontairement vulnérable afin d’observer les requêtes, d’exposer des métriques Prometheus et de préparer la détection d’attaques avec Wazuh/Oiseau.

## Architecture actuelle

```text
SupportDesk :3000
    ├── logs JSON -> volume supportdesk-logs
    └── /metrics -> Prometheus :9090 -> Grafana :3001

Wazuh/Oiseau : configuration et règles versionnées dans wazuh/ et rules/
              service actif à finaliser avant la soutenance
```

Le Compose principal est [`docker-compose.yml`](./docker-compose.yml). Il démarre actuellement SupportDesk, Prometheus et Grafana sur le réseau `sentinelx-net`.

## Lancer la stack

```bash
docker compose up -d
docker compose ps
```

Endpoints :

- SupportDesk : <http://localhost:3000>
- Prometheus : <http://localhost:9090>
- Grafana : <http://localhost:3001>
- métriques : <http://localhost:3000/metrics>

Arrêter la stack :

```bash
docker compose down
```

## Tester l’instrumentation

```bash
docker compose build supportdesk
docker run --rm sentinelx-supportdesk npm test
```

Les tests vérifient l’endpoint `/metrics` et l’événement `auth_failure` malgré une réponse HTTP `302`.

Exemple de log :

```bash
curl -sS -o /dev/null -w '%{http_code}\n' \
  -X POST http://localhost:3000/login \
  -H 'X-Forwarded-For: 203.0.113.42' \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data 'email=admin%40supportdesk.local&password=bad'

docker compose logs --no-color supportdesk
```

Les logs sont écrits sur stdout et dans le volume `supportdesk-logs` sous `/var/log/supportdesk/app.log`.

## Rejouer les attaques

Les scripts sont limités à l’instance Docker locale par défaut :

```bash
sh scripts/attacks/brute-force.sh
sh scripts/attacks/sql-injection.sh
sh scripts/attacks/path-traversal.sh
```

Les plans et les commandes détaillées sont dans [`plans/`](./plans/) et [`runbooks/`](./runbooks/).

## Générer du trafic normal

```bash
sh scripts/traffic/helpdesk-traffic.sh
```

Ce trafic sert de base pour la mesure des faux positifs. La durée, le volume et le résultat doivent être ajoutés au rapport final après stabilisation du script.

## Fichiers importants

- contrat : [`CONTRACT.md`](./CONTRACT.md) ;
- audit et checklist : [`AUDIT_VALIDATION.md`](./AUDIT_VALIDATION.md) ;
- Compose : [`docker-compose.yml`](./docker-compose.yml) ;
- métriques : [`supportdesk/metrics.js`](./supportdesk/metrics.js) ;
- logs : [`supportdesk/middleware/logger.js`](./supportdesk/middleware/logger.js) ;
- Prometheus : [`monitoring/prometheus/prometheus.yml`](./monitoring/prometheus/prometheus.yml) ;
- dashboard Grafana : [`monitoring/grafana/dashboards/supportdesk.json`](./monitoring/grafana/dashboards/supportdesk.json) ;
- règles custom : [`rules/sentinelx-local.xml`](./rules/sentinelx-local.xml) ;
- préparation Wazuh : [`wazuh/README.md`](./wazuh/README.md).

## Dernier bloc avant validation finale

Il reste à activer la stack Wazuh/Oiseau dans le Compose avec des certificats et des configurations compatibles avec une version unique de Wazuh, puis à exécuter les trois runbooks et à documenter les alertes réellement observées.
