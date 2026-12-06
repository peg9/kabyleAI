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

## Installer sur un serveur Windows

1. Installez Node.js 20 ou plus (nodejs.org) et copiez le dossier `pointage` sur le serveur, par exemple dans `C:\Pointage`.
2. Ouvrez PowerShell en administrateur dans ce dossier :
   ```powershell
   Set-ExecutionPolicy -Scope Process Bypass
   .\windows\installer-serveur.ps1 -MotDePasseAdmin "un-mot-de-passe-long"
   ```
   Le script écrit `.env` (lisible par les administrateurs seulement), ouvre le port 3000 du pare-feu pour les réseaux de domaine et privé, et crée la tâche planifiée `Pointage` qui démarre avec Windows, sous le compte SYSTEM, avec relance automatique.
3. Les employés ouvrent `http://NOM-DU-SERVEUR:3000/`. Donnez un nom DNS ou une IP fixe au serveur.
4. Sauvegardez le fichier `data\pointage.json` (copie planifiée vers un autre disque ou le NAS).

## Arrivée automatique à l'ouverture de session

À l'ouverture de session Windows, le poste signale l'arrivée au serveur. Si le salarié a déjà un pointage ce jour-là (redémarrage après le déjeuner), rien n'est ajouté. Par défaut, seuls les jours du lundi au vendredi sont acceptés (`AUTO_DAYS=1,2,3,4,5` dans `.env`). Le déjeuner et le départ restent des clics manuels.

1. Dans `/admin`, section Salariés, cliquez sur « Jeton du poste » : la page affiche la commande à copier. Le jeton n'est affiché qu'une fois, le serveur n'en garde que l'empreinte, et un nouveau jeton révoque l'ancien.
2. Copiez le dossier `windows` sur le poste du salarié, ouvrez PowerShell dans sa session, collez la commande :
   ```powershell
   .\installer-poste.ps1 -Serveur http://NOM-DU-SERVEUR:3000 -Jeton "le-jeton"
   ```
3. Test immédiat : `Start-ScheduledTask -TaskName 'Pointage arrivée'`, puis regardez la journée dans `/admin`. L'arrivée y apparaît avec la mention (auto).

Pour un parc plus grand, le même script `arrivee-auto.ps1` peut être déployé par GPO comme script d'ouverture de session.

## Sécurité à respecter

- Le mot de passe admin et les codes passent en clair sur HTTP. Installez le serveur sur le réseau interne uniquement, ou placez-le derrière HTTPS. Exemple avec Caddy, qui obtient le certificat tout seul : `pointage.votre-domaine.fr { reverse_proxy localhost:3000 }`.
- Ne l'exposez pas à Internet sans HTTPS.
- Les codes personnels sont stockés hachés (scrypt). Cinq codes faux bloquent le salarié cinq minutes.
- Aucune biométrie, aucune géolocalisation : compatible avec la doctrine CNIL sur le pointage.

## Tests

```bash
npm test
```
