# Choisir où héberger ᴄᴜʀsɪㅤ愛

Ce bot n'est pas une simple API HTTP : c'est un **processus long** qui garde une **connexion WebSocket permanente** vers WhatsApp Web, écrit des fichiers (session `.auth/`, réglages `data/`, yt-dlp dans `data/tools/`) et doit rester en vie 24 h/24. Toutes les plateformes ne conviennent pas.

## 1. Comparatif rapide

| Plateforme | Convient ? | Coût | Pourquoi |
|---|---|---|---|
| **PC / Kali Linux / VPS** | ✅ idéal | 0 € (ou ~4 €/mois VPS) | Processus permanent, disque, système complet, `npm run install:kali` |
| **Northflank (Sandbox)** | ✅ recommandé cloud | gratuit (jusqu'à 20 $/mois) | Service **toujours actif sans mise en veille**, PostgreSQL intégré pour la session |
| **Docker (local ou VPS)** | ✅ | 0 € | Tout est isolé, healthcheck et redémarrage automatiques |
| **Railway** | ✅ avec Hobby | 5 $/mois minimum | Free plan : services mis en veille faute de trafic sortant ; volume 0,5 Go |
| **Fly.io** | ✅ avec carte | ~2–5 $/mois | Free plan 2026 limité (3 Machines, 5 $ de crédit) ; nécessite `fly.toml` |
| **HidenCloud (panel)** | ✅ historique du projet | gratuit (renouvellement hebdo) | Processus long autorisé, mais renouvellement manuel et Node parfois ancien |
| **Render** | ⚠️ avec réserve | 7 $/mois minimum | **Pas de worker gratuit**, et le web gratuit s'endort au bout de 15 min → le bot se déconnecte |
| **Vercel** | ❌ | — | Fonctions éphémères (300 s max sur Hobby) : impossible de garder WhatsApp connecté 24 h/24 |
| **GitHub Actions / Cloudflare Workers** | ❌ | — | Même limite : pas de processus permanent |

> En résumé : si tu veux du gratuit et fiable, **Kali maison ou Northflank**. Render et Vercel sont des pièges pour un bot WhatsApp.

## 2. Ce dont le bot a besoin partout

| Besoin | Détail |
|---|---|
| Un processus | `node index.js`, jamais arrêté volontairement |
| Le port `PORT` (3000) | Tableau de bord + endpoints `/health`, `/ready` |
| Un disque pour `.auth/` **ou** PostgreSQL | Sinon nouveau jumelage à chaque redéploiement |
| Un disque pour `data/` | Réglages, sessions liées, yt-dlp |
| Un réseau sortant vers `web.whatsapp.com:443` | Le seul blocage réseau rédhibitoire |
| Node.js ≥ 20 | 22 recommandé |

### Choisir le stockage : fichier ou PostgreSQL

```dotenv
# Fichiers locaux (Kali, Docker, VPS, HidenCloud)
STORAGE_DRIVER=local

# PostgreSQL (Northflank, Railway, Fly, VPS avec base)
STORAGE_DRIVER=postgres
DATABASE_URL=postgres://user:motdepasse@hote:5432/base
STORAGE_ENCRYPTION_KEY=cle_base64_32_octets
```

Sans PostgreSQL, il faut un **disque persistant** monté sur `.auth/` et `data/`. Sur un hébergeur à système de fichiers éphémère, la session est perdue à chaque redémarrage.

## 3. Déploiement sur Kali / VPS (le plus simple)

Voir le guide détaillé **[KALI.md](KALI.md)**. Résumé :

```bash
git clone https://github.com/TON-COMPTE/bot_cursi.git
cd bot_cursi
npm run install:kali        # apt (ffmpeg), npm, .env, jeton, service systemd
nano .env                   # OWNER_NUMBER=24206XXXXXXX
npm run doctor              # vérifie Node, ffmpeg, DNS/TCP/TLS WhatsApp, port
sudo systemctl enable --now cursi-bot
sudo systemctl status cursi-bot
```

Le tableau de bord est disponible sur `http://localhost:3000` (ou `http://IP-DU-SERVEUR:3000` avec `DASHBOARD_TOKEN`).

Pour un **VPS distant**, un tunnel SSH évite d'exposer le port :

```bash
ssh -R 80:localhost:3000 nokey@localhost.run
```

## 4. Docker (local, VPS ou serveur homelab)

```bash
cp .env.example .env
nano .env
docker compose up -d --build
docker compose logs -f          # journaux en direct
docker compose restart          # redémarrer sans re-jumeler
```

Le `Dockerfile` installe **ffmpeg système** et configure un `HEALTHCHECK` sur `/health`. `docker-compose.yml` conserve `.auth/` et `data/` hors du conteneur : un `docker compose down` ne perd pas la session.

| Point | Détail |
|---|---|
| Port | `3000:3000` |
| Volumes | `./.auth:/app/.auth` et `./data:/app/data` |
| Arrêt | `stop_grace_period: 20s` → fermeture propre de la session WhatsApp |
| PostgreSQL | Ajoute `DATABASE_URL` dans `.env`, `STORAGE_DRIVER=postgres` et retire les volumes `.auth` |

## 5. Northflank (cloud gratuit toujours actif)

Guide complet : **[NORTHFLANK.md](NORTHFLANK.md)**.

Le Sandbox Northflank est le seul hébergement gratuit qui **ne met pas le service en veille**. Le bot reste connecté en permanence (limite : jusqu'à 20 $ de ressources par mois, ce qui correspond à un service `nf-compute-50` de 0,5 vCPU / 1 Go pour ~12 $).

1. Créer le projet et l'addon **PostgreSQL** ;
2. créer le service depuis le dépôt GitHub (Dockerfile fourni) ;
3. lier `POSTGRES_URI` à l'alias `DATABASE_URL` dans un Secret Group ;
4. `STORAGE_DRIVER=postgres`, générer `STORAGE_ENCRYPTION_KEY` (`openssl rand -base64 32`) ;
5. liveness probe `/health` (port 3000) ;
6. récupérer le code de jumelage dans les logs ou sur le tableau de bord.

```bash
# réinitialiser une session déconnectée côté PostgreSQL
CONFIRM_RESET=yes npm run session:reset
```

## 6. Railway

Le **Free plan** offre 5 $ de crédit par mois (sans carte). Un service qui maintient une connexion WebSocket est considéré comme actif et ne s'endort donc pas, mais le crédit peut être consommé selon le RAM/CPU choisi. Pour un bot stable, prévoir le plan **Hobby** (5 $/mois) et un **volume** de 0,5 Go monté sur `/app/persist`.

1. Pousser le dépôt sur GitHub, puis « New Project → Deploy from GitHub » ;
2. Railway détecte le `Dockerfile` ;
3. Variables :

```dotenv
OWNER_NUMBER=24206XXXXXXX
STORAGE_DRIVER=local
AUTH_DIR=/app/persist/auth
DATA_DIR=/app/persist/data
PORT=3000
```

4. Ajouter un **Volume** monté sur `/app/persist` (indispensable si tu utilises le stockage local) ;
5. générer le domaine public et liveness probe `/health`.

> ⚠️ Sans volume, la session est perdue à chaque redéploiement. Alternative : ajouter un PostgreSQL Railway et `STORAGE_DRIVER=postgres`.

## 7. Fly.io

`fly.toml` est fourni. Coût typique : 2 à 4 $/mois pour une Machine 256 Mo partagée + volume 1 Go, couvert par les 5 $ de crédit mensuel (carte requise).

```bash
fly auth login
fly apps create cursi-bot
fly volumes create cursi_data --size 1 --region cdg
fly launch --no-deploy --copy-config
fly secrets set OWNER_NUMBER=24206XXXXXXX DASHBOARD_TOKEN=mon_jeton
fly deploy
fly logs
```

| Réglage | Valeur |
|---|---|
| `internal_port` / `PORT` | 3000 |
| Volume | `cursi_data` → `/data` |
| `AUTH_DIR` / `DATA_DIR` | `/data/auth` et `/data/data` |
| `auto_stop_machines` | `false` (obligatoire : un bot ne doit pas s'éteindre) |
| `min_machines_running` | 1 |

## 8. HidenCloud (panel Node.js)

Le panel PHP/Pterodactyl lance un processus Node ; c'est adapté au bot mais avec deux vigilances :

- **renouvellement hebdomadaire** sur le plan gratuit (sinon le serveur s'éteint) ;
- vérifier la version de Node fournie (`Startup → node -v`) ; si elle est inférieure à 20, passer sur un plan avec Node récent.

Procédure :

1. Compresser le projet **sans `node_modules/`** et **sans `.env`** ;
2. importer dans le gestionnaire de fichiers du panel ;
3. `npm install --omit=dev` dans la console ;
4. créer `.env` (format `nano` ou éditeur du panel) avec `OWNER_NUMBER`, `PORT` fourni par le panel, `STORAGE_DRIVER=local` ;
5. commande de démarrage : `node index.js` ;
6. récupérer le code de jumelage dans la console (onglet logs).

> La mise à jour consiste à remplacer les fichiers de l'application **sans supprimer** `.auth/` et `data/` : voir la section correspondante du README.

## 9. Render

Render ne propose **pas d'instance gratuite pour les background workers**, et ses **web services gratuits s'endortent après 15 minutes sans trafic entrant** : dans les deux cas le bot finit déconnecté, et chaque réveil peut provoquer une reconnexion WhatsApp. Pour être valable il faut :

- un **web service** en plan **Starter (7 $/mois) minimum**, jamais endormi ;
- `PORT` fourni par Render, liveness probe `/health` ;
- **pas** de disque persistant sur le plan gratuit → soit un disque payant, soit PostgreSQL.

Le fichier `render.yaml` fourni est un point de départ pour un plan payant (`plan: starter`, disque `nova-data`).

## 10. Vercel (déconseillé)

Vercel exécute des fonctions éphémères : 300 s maximum sur le plan Hobby, puis la fonction est arrêtée. Impossible de maintenir une session WhatsApp ouverte, et un jumelage ne survit pas à l'instance. Aucune configuration de ce dépôt n'est prévue pour Vercel ; c'est un hébergeur pour sites et API courtes, pas pour un bot de messagerie permanent.

## 11. Domaines et tableau de bord à distance

Par défaut le tableau de bord n'écoute que depuis `localhost`. Pour y accéder :

```dotenv
DASHBOARD_TOKEN=jeton_long_aleatoire     # openssl rand -hex 16
# puis http://hote:3000/?token=jeton_long_aleatoire
```

| Besoin | Solution |
|---|---|
| Réseau local | `http://IP-DE-LA-MACHINE:3000/?token=…` |
| Accès depuis un téléphone, hors réseau | tunnel SSH ou Cloudflare Tunnel, jamais un port ouvert sur la box |
| Hébergement cloud | le tableau de bord est exposé par l'URL publique du service, protégeant par jeton |

Ne mets jamais `DASHBOARD_PUBLIC=1` sur une machine accessible depuis Internet sans jeton.

## 12. Sauvegarde et migration

Ce qui contient l'essentiel (session + réglages) :

```bash
tar czf cursi-backup-$(date +%F).tar.gz .env .auth data/settings.json data/linked-bots
```

Sans `STORAGE_DRIVER=postgres`, un déménagement d'hébergeur = copier ce trio. Avec PostgreSQL, exporter la base (`pg_dump`) et conserver `STORAGE_ENCRYPTION_KEY` : **sans cette clé, les données chiffrées sont illisibles**.

## 13. Dépannage rapide selon l'hébergeur

| Symptôme | Cause probable | Solution |
|---|---|---|
| Nouveau code de jumelage à chaque déploiement | Système de fichiers éphémère | Disque persistant sur `.auth/` ou PostgreSQL |
| `Connection Closed` / reconnexions | Hébergeur qui met en veille ou réseau filtrant | Service « always on », vérifier `npm run doctor` |
| `ffmpeg introuvable` | Image sans ffmpeg | `FFMPEG_PATH` ou Dockerfile fourni |
| `EADDRINUSE` | `PORT` déjà pris | Laisser l'hébergeur injecter `PORT` |
| Tableau de bord 401 | Jeton absent | Ajouter `?token=` ou `DASHBOARD_TOKEN` |
| `ENOTFOUND web.whatsapp.com` | DNS de l'hébergeur | Changer d'hébergeur ou de DNS |

`npm run doctor` fait une grande partie de ce diagnostic (Node, ffmpeg, yt-dlp, DNS/TCP/TLS WhatsApp, `.env`, permissions, port).
