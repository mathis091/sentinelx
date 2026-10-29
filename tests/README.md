# Tests SentinelX

## Lancer les tests

Depuis le dossier `supportdesk/` :

```bash
npm test
```

Les tests actuels vérifient :

- la présence de l’endpoint `/metrics` ;
- la présence du compteur HTTP et de l’histogramme ;
- la réponse `302` d’un login invalide ;
- la production d’un événement `auth_failure` ;
- la prise en compte de `X-Forwarded-For`.

## Familles à compléter

- `functional/` : endpoints métier ;
- `security/` : SQL injection, traversal, session et cookies ;
- `performance/` : latence, erreurs et saturation ;
- `availability/` : arrêt, redémarrage et reprise ;
- `contract/` : schéma JSON et format Prometheus ;
- `detection/` : règles custom et alertes Wazuh.
