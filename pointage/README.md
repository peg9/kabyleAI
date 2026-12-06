# Pointage

Application web de pointage : Arrivée, Déjeuner, Départ. Aucune dépendance, un seul processus Node, les données tiennent dans un fichier JSON.

- Salariés : `http://serveur:3000/` (nom, code personnel, un bouton)
- Administration : `http://serveur:3000/admin` (mot de passe `ADMIN_PASSWORD`) : heures du mois, export CSV pour la paie, correction avec motif, gestion des salariés et des codes.

## Déployer avec Docker (recommandé)

```bash
cp .env.example .env        # puis éditez ADMIN_PASSWORD
docker compose up -d --build
```

Les données vivent dans le volume `pointage-data`. Sauvegarde :

```bash
docker compose cp pointage:/data/pointage.json ./sauvegarde-$(date +%F).json
```

## Déployer sans Docker

Node 20 ou plus :

```bash
ADMIN_PASSWORD='un-mot-de-passe-long' PORT=3000 node server.js
```

Pour le garder actif au redémarrage, un service systemd suffit (`ExecStart=/usr/bin/node /opt/pointage/server.js`, `Environment=ADMIN_PASSWORD=...`, `Restart=always`).

## Sécurité à respecter

- Le mot de passe admin et les codes passent en clair sur HTTP. Installez le serveur sur le réseau interne uniquement, ou placez-le derrière HTTPS. Exemple avec Caddy, qui obtient le certificat tout seul : `pointage.votre-domaine.fr { reverse_proxy localhost:3000 }`.
- Ne l'exposez pas à Internet sans HTTPS.
- Les codes personnels sont stockés hachés (scrypt). Cinq codes faux bloquent le salarié cinq minutes.
- Aucune biométrie, aucune géolocalisation : compatible avec la doctrine CNIL sur le pointage.

## Tests

```bash
npm test
```
