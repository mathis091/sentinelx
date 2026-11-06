# CONTRACT.md - Contrat technique SentinelX

> **Statut : VALIDÉ v1.1**
> Toute modification après validation passe par une PR qui incrémente la version (voir [§11](#11-gestion-du-contrat)).

| Version | Date | Auteur | Changement |
|---|---|---|---|
| 0.1 | 2026-10-19 | - | Brouillon initial |
| 0.2 | 2026-10-20 | - | Fichiers statiques hors logs/métriques (montage du logger imposé), champ `login` pour corréler les événements d'auth, `body` décodé, IDOR sur `/tickets/:id`, XSS et `/kb/*.html` non authentifié dans la cartographie, booléens Wazuh |
| 0.3 | 2026-10-20 | - | Décisions §12 : `srcip` retenu, une ligne par requête, Wazuh figé en 4.14.9 |
| 0.4 | 2026-10-28 | - | Client Prometheus : `@prometheus-io/client` (successeur officiel de `prom-client`, déprécié) ; Node.js 20 → 22 (requis par la bibliothèque, Node 20 en fin de vie) |
| 0.5 | 2026-10-29 | - | Résultats `wazuh-logtest` (§3.8) : décodage `json` et `srcip` validés ; nos logs passent par la règle Suricata 86600 → 100001 en est l'enfant ; `user` décodé en `dstuser` |
| 0.6 | 2026-10-29 | - | Règle de base renumérotée **100001 → 100000** : l'ID 100001 est déjà pris par la règle d'exemple sshd du `local_rules.xml` livré avec Wazuh |
| 0.7 | 2026-10-30 | - | `/metrics` ni loggé **ni compté** (§3.6, conforme au code) ; Prometheus `v3.15.1` et Grafana `13.3.0` figés (§5.1) |
| 0.8 | 2026-10-31 | - | `DB_PATH` (§7) : base en mémoire pour les tests ; `app.js` exporte l'app et n'écoute que lancé directement |
| 0.9 | 2026-11-01 | - | Script de trafic réaliste figé (§10, §12) : Node 22 sans dépendance, 5 users / 5 req/s / 60 s, IPs `203.0.113.10..14` |
| 0.10 | 2026-11-02 | - | Étape 3 : filtres du dashboard Wazuh (`docs/dashboard/`) ; arborescence §9 et §8.1 alignées sur le dépôt réel (pas de `wazuh/decoders/`, décodeur `json` natif) |
| 0.11 | 2026-11-03 | - | Bonus étape 3 : rapport d'incident (`docs/reports/incident-report.md`) et fiches de triage par règle (`docs/playbooks/`) |
| 0.12 | 2026-11-03 | - | Bonus étape 3 : mesure de la latence de détection (`scripts/measure-dwell.sh`, `docs/reports/dwell-time.md`) |
| 0.13 | 2026-11-04 | - | Bonus étape 3 : healthchecks + `depends_on: service_healthy` sur tous les services, mesure du cold-start (`scripts/measure-coldstart.sh`, `docs/reports/cold-start.md`) |
| 1.0 | 2026-11-04 | - | Contrat validé ; §12 clos (rotation de `app.log` non nécessaire) ; compose unique à la racine (`supportdesk/docker-compose.yml` retiré) ; test de reprise (`scripts/perf/recovery-test.sh`) |
| 1.1 | 2026-11-06 | - | §10 : historique local des runs de tests (`docs/tests/test-runs.md`, ignoré par git) ; non fonctionnels : autocannon retenu (k6 écarté), reprise ajoutée |

---

## 1. Objet et périmètre

Ce document fixe les décisions partagées entre les deux chantiers :

- **Instrumentation** de l'application SupportDesk (logs JSON + endpoint `/metrics`) ;
- **Détection** (Wazuh) et **observabilité** (Prometheus + Grafana).

Tout ce qui est produit par un chantier et consommé par l'autre (format de log, noms de métriques, ports, chemins, variables d'environnement, plages d'ID de règles) est défini ici. **Si ce n'est pas dans le contrat, ce n'est pas garanti.**

Application cible : `supportdesk/` (Node.js 22, image `node:22-alpine`, Express 4, SQLite via better-sqlite3, vues EJS).

---

## 2. Cartographie des endpoints

| Méthode | Route (pattern) | Auth | Sensible | `event_type` émis |
|---|---|---|---|---|
| GET | `/` | – | – | `http_request` |
| GET | `/login` | – | – | `http_request` |
| POST | `/login` | – | ⚠️ brute force | `auth_success` / `auth_failure` |
| GET | `/logout` | – | – | `logout` |
| GET | `/dashboard` | user | – | `http_request` |
| GET | `/tickets` | user | ⚠️ SQLi (`status`, `priority`, `sort`) | `ticket_list` |
| POST | `/tickets/search` | user | ⚠️ SQLi (`search`) | `ticket_search` |
| GET | `/tickets/:id` | user | ⚠️ IDOR (pas de contrôle du propriétaire) | `ticket_view` |
| GET | `/tickets/:id/export` | user | ⚠️ IDOR | `ticket_export` |
| POST | `/tickets/:id/comment` | user | ⚠️ XSS stockée | `ticket_comment` |
| GET | `/profile` | user | – | `http_request` |
| POST | `/profile` | user | ⚠️ XSS stockée (`display_name`) | `profile_update` |
| GET | `/kb` | user | – | `http_request` |
| GET | `/kb/view` | user | ⚠️ path traversal (`doc`) ; sans `doc` → 500 | `kb_view` / `server_error` |
| GET | `/kb/*.html`, `/bootstrap/*` | – | ⚠️ `/kb/*.html` accessible **sans authentification** (`express.static`) | *(non loggé, voir §3.6)* |
| GET | `/admin` | admin | – | `admin_access` |
| POST | `/admin/fetch` | admin | ⚠️ SSRF (`url`) | `admin_fetch` |
| GET | `/metrics` | – | – | *(non loggé, voir §3.6)* |

> Points de rendu de la XSS stockée (sortie EJS non échappée `<%-`) : `comment.content` (`ticket-detail.ejs`), `display_name` (`layout.ejs`, `tickets.ejs`), contenu du document (`kb-view.ejs`). La charge utile est donc loggée à l'écriture (`body` de `ticket_comment` / `profile_update`), pas à l'affichage.

---

## 3. Contrat de logs

### 3.1 Principes

1. **Une ligne JSON par requête HTTP** (+ les événements de cycle de vie de l'application). Pas de JSON multi-lignes, pas de texte libre mélangé.
2. Chaque ligne porte **un seul `event_type`** : le plus spécifique applicable (ex. un login raté produit `auth_failure`, pas `http_request` + `auth_failure`).
3. **Schéma plat** : pas d'objet imbriqué, pas de tableau, pas de `.` dans les noms de clés → compatibilité directe avec le décodeur JSON natif de Wazuh (`<field name="event_type">` dans les règles).
4. **Types stables** : un champ a toujours le même type (un `status_code` est toujours un entier, jamais `"401"`).
5. Un champ sans valeur est **omis** (pas de `null`, pas de chaîne vide), sauf les champs obligatoires qui ont toujours une valeur.
6. Noms de clés en `snake_case`, encodage UTF-8, horodatage en UTC.

### 3.2 Destination

| Élément | Valeur |
|---|---|
| Sortie | **stdout** (pour `docker compose logs`) **et** fichier |
| Fichier (dans le conteneur) | `/var/log/supportdesk/app.log` (variable `LOG_FILE`) |
| Volume Docker | `supportdesk-logs` (nommé), monté en **lecture seule** dans `wazuh.manager` sur `/var/log/supportdesk` |
| Format Wazuh | `<localfile><log_format>json</log_format><location>/var/log/supportdesk/app.log</location></localfile>` |
| Montage du middleware | Dans `app.js`, **après** `session` et **avant** les routers (consigne de `middleware/logger.js`). La ligne est écrite sur `res.on('finish')`. Conséquence : voir §3.6 (fichiers statiques). |

### 3.3 Schéma des champs

**Champs obligatoires** (présents sur toute ligne) :

| Champ | Type | Exemple | Description |
|---|---|---|---|
| `timestamp` | string (ISO 8601 UTC, ms) | `"2026-10-19T14:32:11.423Z"` | Instant de **fin** de traitement de la requête |
| `level` | string (enum) | `"WARN"` | `DEBUG` \| `INFO` \| `WARN` \| `ERROR` (voir §3.5) |
| `service` | string | `"supportdesk"` | Constante, permet à la règle de base Wazuh de filtrer nos logs |
| `event_type` | string (enum) | `"auth_failure"` | Voir §3.4 |
| `message` | string | `"Failed login attempt"` | Description lisible par un humain |

**Champs HTTP** (présents sur tout événement lié à une requête) :

| Champ | Type | Exemple | Description |
|---|---|---|---|
| `request_id` | string (UUID v4) | `"9b2f…"` | Identifiant unique de la requête, aussi renvoyé dans le header `X-Request-Id` (corrélation log ↔ alerte ↔ métrique) |
| `srcip` | string (IPv4/IPv6) | `"203.0.113.42"` | IP client retenue par Express (`req.ip`, `trust proxy` activé) - voir §6 |
| `socket_ip` | string | `"172.18.0.1"` | IP de la connexion TCP (`req.socket.remoteAddress`), avant prise en compte de `X-Forwarded-For` |
| `forwarded_for` | string | `"203.0.113.42, 10.0.0.1"` | Valeur brute du header `X-Forwarded-For`, si présent |
| `method` | string | `"POST"` | Méthode HTTP |
| `endpoint` | string | `"/tickets/42/export"` | Chemin réel **sans** query string |
| `route` | string | `"/tickets/:id/export"` | Pattern Express de la route ; `"unmatched"` si aucune route ne correspond |
| `status_code` | integer | `302` | Code HTTP de la réponse |
| `duration_ms` | number | `12.4` | Durée de traitement en millisecondes |
| `user_agent` | string | `"curl/8.4.0"` | Header `User-Agent` (tronqué à 512 caractères) |
| `query` | string | `"status=open' OR 1=1--"` | Query string brute, **décodée** (tronquée à 2048 caractères) |
| `body` | string | `"email=admin@supportdesk.local&password=***"` | Corps du formulaire sérialisé `clé=valeur&…`, **décodé** comme `query` (sinon `'` devient `%27` et les règles SQLi/XSS ne voient pas la charge utile), **mots de passe masqués** (tronqué à 2048 caractères) |

**Champs d'identité** (si connus) :

| Champ | Type | Exemple | Description |
|---|---|---|---|
| `user` | string | `"admin"` | **Toujours le username** du compte : celui de la session, ou celui du compte visé pour `auth_success` / `auth_failure` (`bad_password`) ; `"anonymous"` si non authentifié ou compte inconnu (`unknown_user`) |
| `login` | string | `"admin@supportdesk.local"` | Email soumis au formulaire, sur `auth_success` **et** `auth_failure`. Champ de corrélation des règles d'authentification (`<same_field>login</same_field>`, ex. connexion réussie après brute force), car il existe même pour un compte inconnu |
| `user_id` | integer | `1` | ID de l'utilisateur en session |
| `role` | string | `"admin"` | `user` \| `admin` |

**Champs métier** (selon l'`event_type`) :

| Champ | Type | Émis par | Description |
|---|---|---|---|
| `resource_id` | integer | `ticket_*` | ID du ticket ciblé |
| `resource_owner_id` | integer | `ticket_view`, `ticket_export` | `created_by` du ticket - permet de détecter l'**IDOR** (`user_id` ≠ `resource_owner_id`) |
| `ownership_mismatch` | boolean | `ticket_view`, `ticket_export` | `true` si un `user` non admin accède au ticket d'un autre |
| `doc` | string | `kb_view` | Paramètre `doc` demandé (path traversal) |
| `target_url` | string | `admin_fetch` | URL demandée au serveur (SSRF) |
| `target_host` | string | `admin_fetch` | Hôte extrait de `target_url` |
| `result_count` | integer | `ticket_list`, `ticket_search` | Nombre de lignes renvoyées (un `UNION`/`OR 1=1` gonfle ce chiffre) |
| `error` | string | `server_error` | Message de l'exception (tronqué à 1024 caractères, sans stack trace) |
| `failure_reason` | string | `auth_failure` | `unknown_user` \| `bad_password` (renseigné par la route via `res.locals`, le middleware seul ne peut pas le savoir) |

### 3.4 Catalogue des `event_type`

| `event_type` | Déclencheur | `level` |
|---|---|---|
| `app_start` | Démarrage de l'application | `INFO` |
| `http_request` | Requête sans type métier plus spécifique | selon `status_code` |
| `auth_success` | `POST /login` réussi | `INFO` |
| `auth_failure` | `POST /login` échoué (⚠️ répond **302** vers `/login?error=1`, pas 401 : instrumenté **dans la route**, qui renseigne `failure_reason` et `login`) | `WARN` |
| `logout` | `GET /logout` (la session est détruite avant `finish` : `user` / `user_id` / `role` sont relevés à l'entrée de la requête) | `INFO` |
| `auth_required` | Accès à une route protégée sans session (redirection vers `/login`) | `WARN` |
| `access_denied` | Route admin refusée (`403`) | `WARN` |
| `admin_access` | Accès autorisé à `/admin` | `INFO` |
| `admin_fetch` | `POST /admin/fetch` | `WARN` |
| `ticket_list` | `GET /tickets` | `INFO` |
| `ticket_search` | `POST /tickets/search` | `INFO` |
| `ticket_view` | `GET /tickets/:id` | `INFO` (`WARN` si `ownership_mismatch`) |
| `ticket_export` | `GET /tickets/:id/export` | `INFO` (`WARN` si `ownership_mismatch`) |
| `ticket_comment` | `POST /tickets/:id/comment` | `INFO` |
| `profile_update` | `POST /profile` | `INFO` |
| `kb_view` | `GET /kb/view` | `INFO` (`WARN` si 404) |
| `not_found` | Réponse `404` hors cas métier ci-dessus | `WARN` |
| `server_error` | Réponse `500` (gestionnaire d'erreurs global) | `ERROR` |

> L'application **ne classe pas** les attaques (pas de champ `attack=sqli`) : elle rapporte des faits. La qualification est le rôle de Wazuh. Cela évite de dupliquer la logique de détection et garde les règles testables.

### 3.5 Niveau (`level`) par défaut

| Condition | `level` |
|---|---|
| `status_code` 2xx / 3xx | `INFO` |
| `status_code` 4xx | `WARN` |
| `status_code` 5xx | `ERROR` |
| Cas listés au §3.4 | priment sur cette table |

`LOG_LEVEL` (défaut `INFO`) filtre les lignes émises. `DEBUG` n'est jamais utilisé pendant les mesures de faux positifs.

### 3.6 Données exclues et masquées

- **Mots de passe** : toute clé contenant `password` (insensible à la casse) est remplacée par `***` dans `body` et `query`.
- **Cookies / header `Authorization` / secret de session** : jamais loggés.
- **`/metrics`** : non loggé (scrapé toutes les 15 s par Prometheus, ce serait du bruit pur). Il n'est pas non plus compté dans les métriques : le logger s'arrête dès l'entrée pour ce chemin et c'est lui qui alimente les métriques (§4).
- **Fichiers statiques** servis avec succès par `express.static` (`/bootstrap/*`, `/kb/*.html`) : **non loggés et non comptés dans les métriques**, car `express.static` est monté avant le logger, comme l'impose le squelette (`middleware/logger.js`, voir §3.2). Une requête vers un fichier statique **inexistant** continue jusqu'au logger et produit un `not_found` (404) : les scans restent visibles. Limite connue : l'accès non authentifié aux pages `/kb/*.html` n'est pas tracé.

### 3.7 Exemples de référence

```json
{"timestamp":"2026-10-19T14:32:11.423Z","level":"WARN","service":"supportdesk","event_type":"auth_failure","message":"Failed login attempt","request_id":"0f8c2a4e-5b7d-4e1a-9c3f-2d6b8e1a7f40","srcip":"203.0.113.42","socket_ip":"172.18.0.1","forwarded_for":"203.0.113.42","method":"POST","endpoint":"/login","route":"/login","status_code":302,"duration_ms":3.1,"user_agent":"hydra","body":"email=admin@supportdesk.local&password=***","user":"admin","login":"admin@supportdesk.local","failure_reason":"bad_password"}
```

```json
{"timestamp":"2026-10-19T14:40:02.118Z","level":"WARN","service":"supportdesk","event_type":"ticket_export","message":"Ticket exported by non-owner","request_id":"5a1d9e33-2c4b-4f7a-8e6d-1b9c0a2f3e57","srcip":"198.51.100.7","socket_ip":"172.18.0.1","method":"GET","endpoint":"/tickets/3/export","route":"/tickets/:id/export","status_code":200,"duration_ms":4.8,"user_agent":"Mozilla/5.0","user":"jdupont","user_id":2,"role":"user","resource_id":3,"resource_owner_id":5,"ownership_mismatch":true}
```

```json
{"timestamp":"2026-10-19T14:45:57.902Z","level":"ERROR","service":"supportdesk","event_type":"server_error","message":"Unhandled error","request_id":"c7e2b8f1-9a3d-4c6e-b5f0-8d1a2e4c6b93","srcip":"198.51.100.7","socket_ip":"172.18.0.1","method":"GET","endpoint":"/tickets","route":"/tickets","status_code":500,"duration_ms":1.9,"user_agent":"sqlmap/1.8","query":"status=open' UNION SELECT 1,2,3--","user":"jdupont","user_id":2,"role":"user","error":"SQLITE_ERROR: SELECTs to the left and right of UNION do not have the same number of result columns"}
```

### 3.8 Compatibilité Wazuh - testé le 2026-10-29 (`wazuh-logtest`, Wazuh 4.14.9)

- [x] Une ligne de chaque exemple du §3.7 passe dans `/var/ossec/bin/wazuh-logtest` et est décodée par le décodeur `json`.
- [x] `event_type`, `status_code`, `endpoint`, `query` sont visibles comme champs décodés (la charge utile SQLi de `query` arrive intacte, apostrophes comprises). Leur présence dans l'alerte du dashboard (`data.*`) reste à vérifier au dry-run.
- [x] `srcip` est bien reconnu comme le champ IP source natif de Wazuh : `<same_srcip/>` est utilisable dans les règles de fréquence.
- [ ] Une ligne de 2048+ caractères n'est pas tronquée de façon à casser le JSON.
- [x] Les booléens et entiers sont comparés comme du texte par Wazuh (constaté : `ownership_mismatch: 'true'`, `status_code: '302'`, `duration_ms: '3.100000'`) : `ownership_mismatch: true` se teste avec `<field name="ownership_mismatch">true</field>`, `status_code` avec `<field name="status_code">^5</field>`. Côté application, les types restent stricts (§3.1).

**Comportements de Wazuh constatés au test** (à respecter dans toutes les règles) :

- **Règle parente Suricata 86600.** La règle native `86600` (niveau 0, « Suricata messages ») capte tout JSON contenant `timestamp` et `event_type`, donc tous nos logs. Une règle personnalisée qui ne s'y rattache pas n'est jamais évaluée. La règle de base `100000` est donc une enfant de 86600 (`<if_sid>86600</if_sid>` + `service = supportdesk`), et toutes nos règles descendent de 100000. **Pas 100001** : cet ID est déjà utilisé par la règle d'exemple (sshd) du `local_rules.xml` fourni par Wazuh, chargé avant notre fichier ; un doublon fait ignorer notre règle (`WARNING: (7612): Rule ID '100001' is duplicated`) et toute notre arborescence. Pas de collision avec les sous-règles Suricata : elles testent `event_type` = `alert`, `http`, `dns`, `tls`, qu'on n'utilise pas. **Ne jamais créer d'`event_type` portant l'un de ces noms.**
- **`user` → `dstuser`.** Wazuh range le champ `user` dans son champ natif `dstuser`. Dans les règles : `<user>`, `<same_user/>` ou `<field name="dstuser">`, jamais `<field name="user">`. Dans le dashboard : `data.dstuser`. Côté application, le nom `user` ne change pas.

> Écart volontaire par rapport à l'exemple du sujet : `source_ip` → **`srcip`**, pour profiter du champ natif de Wazuh. Décision validée (§12) et vérifiée techniquement par le test ci-dessus.

---

## 4. Contrat de métriques (`/metrics`)

### 4.1 Exposition

| Élément | Valeur |
|---|---|
| URL | `GET http://supportdesk:3000/metrics` (même port que l'application) |
| Format | Prometheus text exposition format `text/plain; version=0.0.4` |
| Implémentation | Bibliothèque officielle **`@prometheus-io/client`** (dépôt `prometheus/client_js`, successeur de `prom-client` qui est déprécié sur npm ; même API). Pas de génération manuelle du texte : un format non conforme est ignoré silencieusement par Prometheus. Requiert Node.js ≥ 22 |
| Authentification | Aucune (réseau local de TP). En production, il faudrait la restreindre au réseau interne. |
| Intervalle de scrape | 15 s |

### 4.2 Métriques applicatives

| Nom | Type | Labels | Description |
|---|---|---|---|
| `supportdesk_http_requests_total` | Counter | `method`, `route`, `status_code` | Nombre de requêtes HTTP traitées |
| `supportdesk_http_request_duration_seconds` | Histogram | `method`, `route` | Latence. Buckets : `0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5` |
| `supportdesk_auth_attempts_total` | Counter | `result` (`success` \| `failure`) | Tentatives de connexion |
| `supportdesk_security_events_total` | Counter | `event_type` | Événements `auth_failure`, `auth_required`, `access_denied`, `not_found`, `server_error`, `admin_fetch`, et `ticket_*` avec `ownership_mismatch` |
| `supportdesk_app_info` | Gauge (=1) | `version` | Version de l'application instrumentée (`v1`, `v2`…) |

**Métriques par défaut** : `collectDefaultMetrics()` de `@prometheus-io/client` (CPU, mémoire, event loop, GC - préfixes `process_` et `nodejs_`).

### 4.3 Règles de cardinalité (obligatoires)

- `route` utilise **le pattern Express** (`/tickets/:id`), jamais le chemin réel (`/tickets/42`). Les routes étant montées dans des sous-routers, le pattern complet est `req.baseUrl + req.route.path` (`req.route.path` seul donne `/:id/export`). Requête sans route correspondante → `route="unmatched"`. Les fichiers statiques n'atteignent pas le middleware (§3.6) et n'apparaissent donc pas dans les métriques.
- **Jamais** d'IP, d'utilisateur, d'ID de ticket, de query string ou de `request_id` dans un label. Ces informations vont dans les logs, pas dans les métriques.
- Unités de base Prometheus : secondes (pas de millisecondes), suffixe `_total` pour les counters.

### 4.4 Requêtes PromQL de référence (pour les dashboards)

```promql
# Taux de requêtes par route
sum by (route) (rate(supportdesk_http_requests_total[1m]))
# Taux d'échecs d'authentification
rate(supportdesk_auth_attempts_total{result="failure"}[1m])
# Ratio d'erreurs 5xx
sum(rate(supportdesk_http_requests_total{status_code=~"5.."}[5m])) / sum(rate(supportdesk_http_requests_total[5m]))
# Latence p95 par route
histogram_quantile(0.95, sum by (le, route) (rate(supportdesk_http_request_duration_seconds_bucket[5m])))
```

---

## 5. Infrastructure Docker

### 5.1 Services et ports

| Service (nom compose) | Image | Port conteneur | Port hôte | Rôle |
|---|---|---|---|---|
| `supportdesk` | build `./supportdesk` | 3000 | **3000** | Application |
| `prometheus` | `prom/prometheus` | 9090 | **9090** | Collecte des métriques |
| `grafana` | `grafana/grafana` | 3000 | **3001** | Dashboards (3001 côté hôte pour éviter le conflit avec l'appli) |
| `wazuh.manager` | `wazuh/wazuh-manager` | 1514, 1515, 55000 | 1514, 1515, 55000 | Analyse des logs, règles |
| `wazuh.indexer` | `wazuh/wazuh-indexer` | 9200 | 9200 | Stockage des alertes (OpenSearch) |
| `wazuh.dashboard` | `wazuh/wazuh-dashboard` | 5601 | **443** | Interface Wazuh (`https://localhost`) |

Versions d'images : **figées** (pas de `latest`) dans le `docker-compose.yml` final. Prometheus **`v3.15.1`**, Grafana **`13.3.0`** (datasource Prometheus provisionnée par fichier, `grafana/provisioning/`). Wazuh : toutes les images de la stack à la même version **`4.14.9`** (`wazuh/wazuh-manager:4.14.9`, `wazuh/wazuh-indexer:4.14.9`, `wazuh/wazuh-dashboard:4.14.9`). Configuration de référence : dépôt `wazuh/wazuh-docker`, tag `v4.14.9`, dossier `single-node`. La 5.0 (encore en release candidate) est écartée.

> ⚠️ Ressources : la stack complète demande **8 à 12 Go de RAM** (l'indexer Wazuh seul ~4 Go). Wazuh met 5 à 15 min à être opérationnel au premier démarrage. Sous Windows, vérifier la mémoire allouée à WSL2 (`.wslconfig`).

### 5.2 Réseaux

| Réseau | Membres | Rôle |
|---|---|---|
| `sentinelx-net` (bridge) | tous les services | Communication interne par nom de service (`http://supportdesk:3000/metrics`, `http://prometheus:9090` depuis Grafana) |

Un seul réseau pour la V1 (simplicité). Séparation app / monitoring envisageable plus tard.

### 5.3 Volumes

| Volume | Monté dans | Rôle |
|---|---|---|
| `supportdesk-logs` | `supportdesk:/var/log/supportdesk` (rw), `wazuh.manager:/var/log/supportdesk` (ro) | Partage des logs applicatifs avec Wazuh |
| `prometheus-data` | `prometheus:/prometheus` | Rétention des métriques |
| `grafana-data` | `grafana:/var/lib/grafana` | État de Grafana |
| volumes Wazuh | selon la stack officielle single-node | Données manager / indexer |

La base SQLite reste **dans le conteneur** de l'application (non persistée) : un `docker compose down && up` repart du seed, ce qui garantit des tests reproductibles.

---

## 6. Adresse IP source

- L'application a `app.set('trust proxy', true)` : `req.ip` prend la première IP de `X-Forwarded-For` si le header est présent, sinon l'IP de la connexion.
- Sans header, en Docker Desktop, toutes les requêtes venant de l'hôte apparaissent avec l'**IP de la passerelle du bridge** (ex. `172.18.0.1`) → toutes les attaques sembleraient venir de la même IP.
- **Décision V1** :
  - `srcip` = `req.ip` ;
  - les scripts d'attaque et de trafic qui simulent plusieurs clients envoient un header `X-Forwarded-For` explicite ;
  - `socket_ip` et `forwarded_for` sont **toujours** loggés pour garder la trace de l'IP réelle.
- **Risque connu** : `X-Forwarded-For` est falsifiable par n'importe quel client. Un attaquant peut faire tourner les IP pour contourner une règle de brute force par IP. Ce contournement est documenté et servira au bonus « passer sous le radar » (piste de durcissement : règle sur `socket_ip`, ou par compte `login` indépendamment de l'IP).

---

## 7. Variables d'environnement

Fichier `.env` à la racine (**non versionné**) ; un `.env.example` versionné liste toutes les variables avec des valeurs factices.

| Variable | Service | Défaut | Description |
|---|---|---|---|
| `PORT` | supportdesk | `3000` | Port d'écoute HTTP |
| `SESSION_SECRET` | supportdesk | *(obligatoire)* | Secret de session Express |
| `NODE_ENV` | supportdesk | `production` | Environnement Node |
| `LOG_LEVEL` | supportdesk | `INFO` | Niveau minimum émis |
| `LOG_FILE` | supportdesk | `/var/log/supportdesk/app.log` | Chemin du fichier de logs |
| `DB_PATH` | supportdesk | `supportdesk/supportdesk.db` | Base SQLite (`:memory:` dans les tests) |
| `APP_VERSION` | supportdesk | `v1` | Exposé dans `supportdesk_app_info` |
| `GF_SECURITY_ADMIN_USER` | grafana | `admin` | Compte admin Grafana |
| `GF_SECURITY_ADMIN_PASSWORD` | grafana | *(obligatoire)* | Mot de passe admin Grafana |
| `INDEXER_USERNAME` / `INDEXER_PASSWORD` | wazuh | *(obligatoire)* | Identifiants de l'indexer |
| `API_USERNAME` / `API_PASSWORD` | wazuh | *(obligatoire)* | Identifiants de l'API Wazuh |
| `DASHBOARD_USERNAME` / `DASHBOARD_PASSWORD` | wazuh | *(obligatoire)* | Identifiants du dashboard |

---

## 8. Conventions de détection (Wazuh)

### 8.1 Plages d'ID de règles personnalisées

Wazuh réserve la plage **100000–120000** aux règles locales.

| Plage | Catégorie |
|---|---|
| 100000–100009 | Règles de base : 100000 = tout log avec `service = supportdesk`, enfant de la règle native 86600 (voir §3.8) ; toutes les autres règles en descendent (`<if_sid>100000</if_sid>` ou héritage indirect). **100001 est interdit** (déjà utilisé par l'exemple de `local_rules.xml`) |
| 100010–100099 | Dry-run / tests de chaîne |
| 100100–100199 | Authentification (brute force, credential stuffing, connexion après échecs) |
| 100200–100299 | Injection SQL |
| 100300–100399 | Path traversal / LFI |
| 100400–100499 | Contrôle d'accès (IDOR, accès admin refusé, `auth_required` en rafale) |
| 100500–100599 | SSRF |
| 100600–100699 | XSS |
| 100700–100799 | Reconnaissance / scan (rafales de 404, user-agents d'outils) |
| 100800–100899 | Disponibilité (rafales de 5xx, flood) |
| 100900–100999 | Corrélations / scénarios chaînés |

Fichier : `wazuh/rules/supportdesk_rules.xml`. Aucun décodeur personnalisé : le décodeur `json` natif suffit (§3.8), donc pas de dossier `wazuh/decoders/`. Groupe commun à toutes les règles : `supportdesk,`.

### 8.2 Échelle de sévérité

| Niveau Wazuh | Signification | Exemples |
|---|---|---|
| 0–2 | Ignoré / informatif | Requête normale |
| 3–5 | Événement notable isolé | Un `auth_failure`, un `not_found` |
| 6–9 | Suspicion d'attaque | Payload SQLi dans `query`, `../` dans `doc`, user-agent `sqlmap` |
| 10–12 | Attaque probable / en cours | Brute force (seuil atteint), IDOR répété, SSRF vers une IP interne |
| 13–15 | Compromission probable | Connexion réussie après un brute force, exfiltration après accès |

Chaque règle documente : description, `event_type` ciblé, seuil (`frequency`/`timeframe`), niveau, technique MITRE ATT&CK, justification du seuil.

---

## 9. Arborescence du dépôt

```
sentinelx-4/
├── CONTRACT.md
├── README.md                 # Installation et utilisation
├── docker-compose.yml        # Stack complète (étape 3)
├── .env.example
├── supportdesk/              # Application instrumentée
│   └── tests/                # Tests fonctionnels / non fonctionnels
├── prometheus/prometheus.yml
├── grafana/
│   ├── provisioning/         # Datasources et dashboards provisionnés
│   └── dashboards/*.json
├── wazuh/
│   ├── rules/
│   └── config/               # ossec.conf (localfile), etc.
├── scripts/
│   ├── traffic/              # Script de trafic réaliste (référence faux positifs)
│   ├── attacks/              # Scripts d'attaque
│   ├── perf/                 # Tests de charge / disponibilité (autocannon) / reprise
│   ├── dry-run.sh            # Validation de la chaîne de détection
│   ├── measure-fp.sh         # Mesure des faux positifs (étape 3)
│   ├── measure-dwell.sh      # Mesure de la latence de détection (dwell time)
│   └── measure-coldstart.sh  # Mesure du temps de démarrage de la stack
└── docs/
    ├── attack-plans/         # Un fichier par scénario (template du sujet)
    ├── runbooks/             # Un fichier par scénario
    ├── tests/                # Rapports de tests et de couverture
    ├── reports/              # Qualification des alertes, incident report
    ├── dashboard/            # Filtres du dashboard Wazuh (démo)
    └── playbooks/            # Fiches de triage par règle
```

---

## 10. Tests et qualité

| Élément | Décision |
|---|---|
| Framework | **Jest** + **supertest** |
| Lancement | `npm test` (couverture : `npm test -- --coverage`) |
| Historique des runs | Chaque `npm test` ajoute date/heure (UTC), résultat et tests en échec à `docs/tests/test-runs.md` (reporter `supportdesk/tests/run-log-reporter.js`) ; fichier local, ignoré par git |
| Couverture cible | ≥ **80 %** des lignes sur `routes/` et `middleware/` (taux documenté dans `docs/tests/`) |
| Endpoints critiques couverts en priorité | `POST /login`, `GET /tickets`, `POST /tickets/search`, `GET /tickets/:id/export`, `GET /kb/view`, `POST /admin/fetch`, `GET /metrics` |
| Tests du contrat | Un test vérifie que chaque ligne de log est un JSON valide avec les champs obligatoires, et un test vérifie que `/metrics` est parsable (format Prometheus) |
| Non fonctionnels (étape 2) | Performance (**autocannon**, `scripts/perf/load-test.sh`), disponibilité, sécurité, reprise (`scripts/perf/recovery-test.sh`) ; résultats dans `docs/tests/non-functional.md` |
| Script de trafic réaliste | **Node 22** (`fetch` natif, sans dépendance), `scripts/traffic/traffic.js` : 5 utilisateurs, 5 req/s, 60 s (~300 requêtes), IPs clientes `203.0.113.10..14`. Trafic 100 % légitime → référence faux positifs. Paramètres détaillés dans `scripts/traffic/README.md` |

---

## 11. Gestion du contrat

- **Branches** : `main` protégée ; travail sur `feat/…`, `fix/…`, `docs/…` ; fusion par PR relue par au moins un autre membre.
- **Commits** : messages courts au présent, préfixés (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
- **Modifier le contrat** : PR dédiée qui met à jour la table de versions en tête de fichier. Un changement **cassant** (renommer un champ, changer un type, changer un port) doit être validé par toute l'équipe, car il impacte les règles Wazuh et les dashboards.

---

## 12. Points ouverts à trancher en équipe

- [x] Valider `srcip` (champ natif Wazuh) plutôt que `source_ip` (exemple du sujet) → **`srcip`** retenu.
- [x] Une ligne par requête (proposé) ou un log HTTP + un log métier séparés ? → **une ligne par requête**.
- [x] Version exacte de Wazuh à figer → **4.14.9** (dernière stable, voir §5.1).
- [x] Outil et paramètres du script de trafic réaliste → **Node 22 sans dépendance**, 5 users / 5 req/s / 60 s, IPs `203.0.113.10..14` (voir §10).
- [x] Rotation du fichier `app.log` → **non nécessaire** : ~150 k lignes (test de charge complet) font de l'ordre de 100 Mo, logcollector lit le fichier en incrémental, et `docker compose down -v` remet le volume à zéro entre deux campagnes. À prévoir seulement pour un service longue durée (hors périmètre).

---

## 13. Validation

| Membre | Rôle | Validé (date) |
|---|---|---|
| Mathis | Instrumentation (logs, métriques) et détection (règles Wazuh) | 2026-10-19 |
| Kilian | Attaques (plans et runbooks) | 2026-10-19 |
| Sacha | Tests (fonctionnels et non fonctionnels) | 2026-10-19 |
