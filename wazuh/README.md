# Wazuh/Oiseau — configuration boundary

Ce dossier contient les éléments versionnés nécessaires au raccordement de la stack de détection. La stack Wazuh officielle nécessite également un bundle de certificats et des fichiers de configuration dépendant de la version des images ; ces éléments doivent être générés avant l’activation des services Wazuh dans le Compose final.

## Contrat d’intégration

- fichier lu : `/var/log/supportdesk/app.log` ;
- format : une ligne JSON par événement ;
- montage : volume `supportdesk-logs` en lecture seule côté manager ;
- champ d’événement : `event_type` ;
- champ source : `source_ip` ;
- règles custom : `../rules/sentinelx-local.xml` ;
- plage d’identifiants : `100000–120000`.

## Préparation locale

1. Choisir une version unique pour manager, indexer et dashboard.
2. Générer les certificats avec l’outil officiel de la même version.
3. Générer les configurations manager/indexer/dashboard.
4. Monter la règle custom dans le manager.
5. Déclarer le fichier `app.log` comme `json` dans `ossec.conf`.
6. Lancer la stack complète.
7. Tester une ligne avec `wazuh-logtest`.
8. Rejouer les trois runbooks et vérifier les alertes dans le dashboard.

La configuration ne doit pas utiliser `localhost` pour les communications entre conteneurs.
