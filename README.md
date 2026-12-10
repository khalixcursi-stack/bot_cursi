# ᴄᴜʀsɪㅤ愛

Bot WhatsApp multi-appareils écrit en **Node.js 20+** avec **Baileys**. Le projet est inspiré du type de fonctionnalités proposé par Flash‑MD‑V3, mais son code a été reconstruit avec une architecture indépendante et des choix de sécurité plus stricts.

> Le nom `ᴄᴜʀsɪㅤ愛`, le préfixe et tous les textes principaux sont configurables. Aucun numéro développeur, aucune session WhatsApp et aucune clé API ne sont intégrés au code.

## Fonctionnalités

La version actuelle charge **127 commandes** réparties en modules :

- **Général** : menu, aide, ping, état, uptime, informations, propriétaire, sondages;
- **Groupes** : `.automod`, anti-lien facultatif, bannissement persistant `.ban`, `.unban` et `.banlist`, retrait collectif confirmé `.kickall`, bienvenue/départ, ouverture/fermeture, lien, révocation, mentions, promotion, exclusion, demandes d’adhésion et messages éphémères;
- **Médias** : MP3, note vocale `.tovn` (Opus/Ptt), découpage et photos de profil;
- **Stickers** : conversion image/vidéo, sticker vers image et recherche `.stickers <nom>`;
- **Anime** : `.anime <titre>` cherche trois affiches correspondantes; `.waifu`, `.neko`, `.kitsune` et `.husbando` cherchent trois images SFW sur Internet;
- **Recherche** : météo, traduction multi-fallback, GitHub, npm, paroles (lrclib.net), définition FR/EN, Bible, devises, livres Open Library (`.livre`), Wikipédia 10 langues avec image (`.wiki`), Hacker News (`.hn`), Stack Overflow (`.stackoverflow`), cours crypto multi-monnaies (`.crypto`), fiches `.pokemon` et `.country`, YouTube, `.videos <recherche>`, `.images <recherche>` SFW et commande adulte séparée `.nsfw 18+ <recherche>` lorsqu’elle est activée;
- **Fun** : faits sur les chats (`.fact`), photos de chiens (`.dog`), citations (`.quote`), comics `.xkcd`, quiz `.trivia` à réponses cliquables, faits numériques (`.number`), devinettes de prénoms (`.nameguess`) et photos aléatoires (`.picsum`);
- **Téléchargements** : `.play <titre>`, YouTube et réseaux sociaux avec un moteur local yt-dlp sans clé, replis automatiques Cobalt (instances publiques) puis Invidious, diagnostic complet `.dlstatus`, dépôt GitHub et URL directe protégée;
- **IA** : texte, vision et génération d’image via une API compatible OpenAI facultative;
- **WhatsApp** : profil, bio, confidentialité, blocage, suppression, `.save` et filtre automatique `.delword` par groupe;
- **Propriétaire** : mode privé/public, préfixe, sudo, bot de contrôle WhatsApp avec `.pair`, deux sessions secondaires isolées, automatisations et redémarrage contrôlé.

Chaque commande reconnue reçoit automatiquement `⏳` pendant son traitement, puis `✅` en cas de réussite ou `❌` en cas d’échec.

**Guides de déploiement** : [DEPLOIEMENT.md](DEPLOIEMENT.md) (comparatif et procédures), [KALI.md](KALI.md) (Kali/VPS + systemd), [NORTHFLANK.md](NORTHFLANK.md) (cloud gratuit toujours actif).

Les fonctions volontairement exclues sont documentées dans [SECURITY.md](SECURITY.md). Les règles d’utilisation responsable sont détaillées dans **[WHATSAPP_RULES.md](WHATSAPP_RULES.md)**.

## Déploiement : quelle plateforme choisir ?

Ce bot est un **processus permanent** (WebSocket WhatsApp + disque pour la session). Le tableau complet, les coûts 2026 et les pièges de chaque hébergeur sont détaillés dans **[DEPLOIEMENT.md](DEPLOIEMENT.md)**.

| Plateforme | Convient ? | Coût | Point clé |
|---|---|---|---|
| Kali Linux, VPS, PC maison | ✅ recommandé | 0 € | `npm run install:kali` + service systemd |
| Docker (local/VPS) | ✅ | 0 € | `docker compose up -d` |
| Northflank Sandbox | ✅ recommandé (cloud) | gratuit | Seul gratuit **toujours actif**, PostgreSQL intégré |
| Railway | ✅ | dès 5 $/mois | Volume obligatoire ou PostgreSQL |
| Fly.io | ✅ | ~2–4 $/mois | `fly.toml` fourni, `auto_stop_machines = false` |
| HidenCloud (panel) | ✅ | gratuit hebdo | Renouvellement manuel, vérifier Node ≥ 20 |
| Render | ⚠️ | 7 $/mois min | Pas de worker gratuit, le web gratuit s'endort → déconnexions |
| Vercel | ❌ | — | Fonctions 300 s : incompatible avec une session WhatsApp |

### Commandes de déploiement rapides

| Cible | Commande | Détail |
|---|---|---|
| Kali / Debian / Ubuntu | `npm run install:kali` | apt (ffmpeg), dépendances, `.env`, jeton, **service systemd** |
| VPS avec systemd | `npm run service` | crée/actualise uniquement le service `cursi-bot` |
| Docker | `docker compose up -d --build` | volumes `.auth`/`data`, healthcheck intégré |
| Northflank | voir [NORTHFLANK.md](NORTHFLANK.md) | PostgreSQL + liveness `/health` |
| Railway | `railway.json` fourni | volume `/app/persist` ou PostgreSQL |
| Fly.io | `fly launch --copy-config` | `fly.toml` fourni, volume `cursi_data` |
| Mise à jour | `git pull && npm install && npm run doctor` | puis redémarrer le service |

### Démarrage local en 4 commandes

```bash
npm install
cp .env.example .env      # renseigne OWNER_NUMBER (sans +)
npm run doctor            # Node, ffmpeg, yt-dlp, DNS/TCP/TLS WhatsApp, port
npm start                 # code de jumelage dans le terminal ET sur http://localhost:3000
```

Le numéro doit être au format international, **sans `+`, espace ni tiret**. Dans WhatsApp : **Appareils connectés → Connecter un appareil → Connecter avec un numéro de téléphone**, puis saisir le code. En local, la session reste dans `.auth/` (ignoré par Git). Avec `DATABASE_URL` et `STORAGE_DRIVER=postgres`, elle est stockée en base.

### Tableau de bord de supervision

Le démarrage ouvre un tableau de bord web local (port `3000`) qui explique en français ce qui se passe : état WhatsApp, code de jumelage en grand **et QR**, prochaine tentative de reconnexion, dernier incident, journal filtrable, indicateurs et diagnostic système. `DASHBOARD_TOKEN` protège l'accès à distance ; sans lui, seul `localhost` est autorisé. Les endpoints `/health`, `/ready` et `/api/state` restent disponibles pour les hébergeurs.

En cas de réseau instable, le bot ne boucle plus : les tentatives espacent de 3 s à 60 s puis **s'arrêtent après 6 échecs** avec une explication.

### Ce qui change selon l'hébergeur

| Réglage | Local / Kali / Docker | Cloud sans disque (Render gratuit, Railway Free) |
|---|---|---|
| `STORAGE_DRIVER` | `local` | `postgres` |
| `DATABASE_URL` | vide | URI fournie par l'hébergeur |
| `STORAGE_ENCRYPTION_KEY` | facultatif | **obligatoire** (`openssl rand -base64 32`) |
| `AUTH_DIR` / `DATA_DIR` | `.auth` / `data` | sur un volume, ex. `/data/auth` et `/data/data` |
| `PORT` | 3000 | injecté par l'hébergeur |
| Liveness | `/health` | `/health` (toujours 200, même pendant le jumelage) |

## Réglages

| Variable | Défaut | Rôle |
|---|---:|---|
| `BOT_NAME` | `ᴄᴜʀsɪㅤ愛` | Nom affiché |
| `OWNER_NUMBER` | vide | Numéro international du propriétaire |
| `PREFIX` | `.` | Préfixe des commandes |
| `MODE` | `private` | `private` ou `public` |
| `TZ` | `Africa/Brazzaville` | Fuseau horaire |
| `PAIRING_CODE` | `true` | Code numérique; sinon QR dans le terminal |
| `AUTO_READ` | `false` | Lecture automatique des messages |
| `AUTO_VIEW_STATUS` | `false` | Lecture automatique des statuts |
| `AUTO_LIKE_STATUS` | `false` | Réaction automatique aux statuts |
| `ANTICALL` | `false` | Rejet automatique des appels |
| `MAX_DOWNLOAD_MB` | `50` | Taille maximale d’un téléchargement |
| `LOCAL_DOWNLOADER_ENABLED` | `true` | Active yt-dlp local sans clé |
| `LOCAL_DOWNLOAD_TIMEOUT_SECONDS` | `180` | Délai maximal du moteur local |
| `MAX_LINKED_BOTS` | `2` | Nombre maximal de sessions WhatsApp secondaires (0–3) |
| `COBALT_API_URL` | vide | Repli Cobalt auto-hébergé/autorisé |
| `COBALT_API_KEY` | vide | Clé facultative de cette instance Cobalt |
| `COBALT_INSTANCES` | liste interne | Instances Cobalt publiques essayées en repli |
| `YOUTUBE_API_KEY` | vide | Recherche officielle YouTube par titre |
| `YOUTUBE_SEARCH_API_URL` | vide | Repli Invidious/Piped contrôlé par l’opérateur |
| `YOUTUBE_SEARCH_PROVIDER` | `invidious` | `invidious` ou `piped` |
| `INVIDIOUS_INSTANCES` | liste interne | Instances Invidious pour les replis YouTube |
| `IMAGE_PROVIDERS` | toutes | Sources de `.images` (openverse, commons, bing, pixabay, pexels, unsplash, loremflickr) |
| `PIXABAY_API_KEY` | vide | Clé facultative Pixabay pour `.images` |
| `PEXELS_API_KEY` | vide | Clé facultative Pexels pour `.images` |
| `ALLOW_RESTART` | `false` | Autorise la commande `restart` |
| `STORAGE_DRIVER` | `auto` | Stockage local ou PostgreSQL |
| `DATABASE_URL` | vide | URI PostgreSQL injectée par Northflank |
| `STORAGE_ENCRYPTION_KEY` | vide | Chiffrement des données PostgreSQL |
| `AUTO_SET_PROFILE_PICTURE` | `true` | Applique `assets/profile.jpg` lorsqu’il change |
| `FIRST_CONNECTION_WELCOME` | `true` | Envoie les félicitations et le menu une seule fois |
| `CLOSED_TEST_MODE` | `false` | Autorise les fonctions optionnelles dans un environnement fermé |
| `NSFW_ENABLED` | `false` | Active la commande adulte séparée `.nsfw` |
| `SAFETY_ENABLED` | `true` | Active les quotas et la file d’envoi |
| `ALLOW_PUBLIC_MODE` | `false` | Verrouille le mode public pendant la phase Baileys |
| `ALLOW_GROUP_AUTOMATION` | `false` | Autorise bienvenue/départ et modération de groupe facultative |
| `ALLOW_STATUS_AUTOMATION` | `false` | Bloque vue et réaction automatiques aux statuts |
| `LOG_FORMAT` | `text` | Journaux en une ligne lisible, ou `json` pour un collecteur |
| `LOG_BUFFER_ENTRIES` | `400` | Événements conservés pour le tableau de bord |
| `DASHBOARD_TOKEN` | vide | Jeton d’accès au tableau de bord à distance |
| `DASHBOARD_PUBLIC` | `false` | Tableau de bord ouvert sans jeton (réseau de confiance) |
| `DASHBOARD_READ_ONLY` | `false` | Désactive le bouton de relance |
| `FFMPEG_PATH` | vide | Binaire ffmpeg système (Kali : `/usr/bin/ffmpeg`) |
| `WA_CONNECT_TIMEOUT_MS` | `25000` | Délai de connexion à WhatsApp Web |
| `WA_KEEPALIVE_INTERVAL_MS` | `25000` | Fréquence du keep-alive WebSocket |
| `AUTH_DIR` | `.auth` | Dossier de session (volume en Docker/cloud) |
| `DATA_DIR` | `data` | Réglages, sessions liées, outils yt-dlp |
| `PORT` | `3000` | Port du tableau de bord et de `/health` (souvent injecté par l'hébergeur) |
| `LOG_LEVEL` | `info` | `trace`, `debug`, `info`, `warn`, `error` |
| `DASHBOARD_TUNNEL_HINT` | `false` | Rappelle au démarrage comment exposer le tableau de bord par tunnel |

Les changements sont enregistrés dans `data/settings.json` en local ou dans PostgreSQL sur Northflank.

### Variables par type d'hébergement

| Contexte | À définir | À laisser vide |
|---|---|---|
| Machine locale / Kali / Docker | `STORAGE_DRIVER=local` | `DATABASE_URL` |
| Northflank / Railway / Fly + Postgres | `STORAGE_DRIVER=postgres`, `DATABASE_URL`, `STORAGE_ENCRYPTION_KEY` (32 octets base64), `BOT_INSTANCE_ID` | `AUTH_DIR` (non utilisé en Postgres) |
| Conteneur avec volume | `AUTH_DIR=/data/auth`, `DATA_DIR=/data/data` | — |
| Accès distant au tableau de bord | `DASHBOARD_TOKEN` (≥ 12 caractères) | `DASHBOARD_PUBLIC` |

Génère la clé de chiffrement avec :

```bash
openssl rand -base64 32
```

**Sans `STORAGE_ENCRYPTION_KEY`, les données PostgreSQL sont stockées en clair** ; si la clé est perdue après avoir été utilisée, les sessions et réglages chiffrés deviennent illisibles.

## IA facultative

Ajoute une clé et les modèles de ton fournisseur compatible OpenAI :

```dotenv
AI_BASE_URL=https://api.openai.com/v1
AI_API_KEY=...
AI_MODEL=...
AI_VISION_MODEL=...
AI_IMAGE_MODEL=...
```

Sans clé, le bot fonctionne normalement; seules les trois commandes IA indiquent que le service n’est pas configuré.

## Téléchargements prêts sans clé API

Le moteur local est activé par défaut :

```dotenv
LOCAL_DOWNLOADER_ENABLED=true
LOCAL_DOWNLOAD_TIMEOUT_SECONDS=180
MAX_DOWNLOAD_MB=50
```

L’archive HidenCloud privée contient directement dans `bin/` la version nightly épinglée et vérifiée de **yt-dlp** (`2026.08.16.020253`), puis utilise FFmpeg déjà fourni par le projet. Si le binaire adapté à la plateforme n’est pas fourni, le bot l’installe automatiquement depuis le dépôt officiel dans `data/tools/` au premier usage. Un ancien binaire stable est automatiquement remplacé grâce au marqueur de version et au contrôle SHA-256. Aucune clé YouTube ni URL Cobalt n’est alors nécessaire pour :

```text
.play <titre ou URL YouTube>
.ytmp4 <titre ou URL YouTube>
.yts <recherche>
.videos <recherche>
.alldl <URL>
.tiktok <URL>
.instagram <URL>
.facebook <URL>
.twitter <URL>
```

Lance `.dlstatus` pour exécuter un diagnostic du moteur, afficher la version effectivement lancée, la plateforme, la limite, le délai et toute erreur d’exécution. La chaîne de repli est **yt-dlp → TikTok officiel → cinq instances Cobalt → Invidious (audio YouTube) → Open Graph (Instagram/Facebook/Pinterest)**. Un message yt-dlp « no video in this post » déclenche immédiatement le repli photo Open Graph; son échec laisse continuer la cascade.

TikTok reconnaît les liens complets, courts et `/photo/`, essaie jusqu’à trois URL CDN distinctes, décode les URL échappées et rejette les fichiers de 1 024 octets ou moins. Les albums photo TikTok et les pickers Cobalt envoient tous leurs médias sous forme de buffers, avec une position `n/total`. Par sécurité, un album est limité à 20 médias et son total en mémoire à `MAX_DOWNLOAD_MB`.

YouTube utilise d’abord les clients `ios,android,tv,web`, l’agent iOS et le référent YouTube demandés, puis change de clients en cas de blocage anti-bot. Les options yt-dlp `--geo-bypass` et `--no-check-certificates` sont activées : cette dernière désactive sa vérification TLS. Les API et les téléchargements HTTP du bot conservent leurs protections. Les contenus privés, protégés, payants, géobloqués ou nécessitant une connexion peuvent rester indisponibles.

`.videos <recherche>` envoie la meilleure vidéo trouvée et propose les autres résultats dans un menu numéroté, pas seulement une URL. `.images <recherche>` interroge plusieurs sources (Openverse, Wikimedia Commons, Bing Images, Pixabay et Pexels avec clé, plus des images thématiques en appoint), note la pertinence de chaque candidat (recouvrement des mots-clés, minimum 40 %), écarte les faux positifs et envoie 3 à 5 photos téléchargées avec leur créateur, leur licence et leur lien source. Aucune commande image n’envoie un lien à la place du média. Ces commandes ne demandent pas de clé API payante.

### Commande adulte séparée

La recherche SFW `.images` reste inchangée. L’opérateur peut activer une commande distincte :

```dotenv
NSFW_ENABLED=true
```

```text
.nsfw 18+ <recherche>
```

Lorsqu’elle est activée, la commande est accessible aux utilisateurs autorisés par le mode général du bot, y compris dans les groupes. Le marqueur `18+` est obligatoire à chaque demande pour éviter un déclenchement accidentel. Le bot envoie une photo JPEG avec sa source et sa licence. Les requêtes impliquant des mineurs, l’absence de consentement, la zoophilie ou d’autres contenus illégaux restent bloquées. L’activation peut exposer le compte à des signalements ou restrictions selon les règles de WhatsApp et celles du groupe.

### Repli Cobalt sans configuration

Même avec `COBALT_API_URL` vide, le bot essaie les cinq instances publiques suivantes, l’une après l’autre, jusqu’au premier téléchargement complet :

1. `https://api.cobalt.tools`
2. `https://co.wuk.sh`
3. `https://cobalt-api.kwiatekmiki.com`
4. `https://cobalt.dreamapi.cloud`
5. `https://api-cobalt.deno.dev`

Une panne HTTP, un picker incomplet, un CDN défaillant ou une réponse « no video » ne bloque pas les autres instances. Ces services communautaires peuvent changer, imposer une authentification ou être momentanément indisponibles; leur disponibilité n’est pas garantie. L’URL du contenu demandé leur est transmise lors des replis.

Tu peux ajouter en priorité une instance [Cobalt](https://github.com/imputnet/cobalt) que tu contrôles ou que son propriétaire t’autorise explicitement à utiliser :

```dotenv
COBALT_API_URL=https://ton-instance.example
COBALT_API_KEY=
```

`COBALT_INSTANCES` ajoute des instances prioritaires sans supprimer les cinq replis publics. `COBALT_API_KEY` est envoyée uniquement à l’origine de `COBALT_API_URL`, jamais aux autres instances.

`YOUTUBE_API_KEY` et `YOUTUBE_SEARCH_API_URL` sont facultatifs. Après l’échec ou une réponse vide des fournisseurs configurés et de la recherche locale, le bot utilise quatre instances Invidious publiques en cascade (`inv.nadeko.net`, `invidious.nerdvpn.de`, `yewtu.be`, `invidious.jing.rocks`). `INVIDIOUS_INSTANCES` permet d’ajouter des instances prioritaires.

Les 13 commandes `.wiki/.wp`, `.fact/.catfact`, `.dog/.chien`, `.quote/.citation`, `.crypto/.btc/.eth`, `.pokemon/.pkmn`, `.country/.pays`, `.xkcd`, `.trivia/.quiz`, `.number/.chiffre`, `.nameguess/.name`, `.picsum` et `.rickmorty/.ram` utilisent des services sans clé avec des replis. `.country` envoie le drapeau PNG comme média, `.btc` et `.eth` ciblent leur monnaie, `.translate` essaie MyMemory puis Google (LibreTranslate en secours), et `.lyrics` essaie lrclib avant lyrics.ovh. Toutes les images, y compris `.getpp` et le menu de secours, sont envoyées comme buffers.

Télécharge uniquement les contenus que tu as le droit de conserver et respecte les conditions des plateformes.

## Menus et sous-menus

La commande `.menu` affiche uniquement les catégories. Ouvre ensuite un sous-menu par nom ou par numéro :

```text
.menu general
.menu groupe
.menu whatsapp
.menu media
.menu stickers
.menu telechargement
.menu recherche
.menu ia
.menu anime
.menu outils
.menu finance
.menu fun
.menu proprietaire
```

Les formes `.menu 1`, `.menu 2`, etc. sont également acceptées. La photo, les informations et la liste sont réunies dans **un seul bloc WhatsApp**, comme une carte. Le bouton `Choisir un sous-menu` ouvre les catégories; chaque sous-menu possède ensuite un bouton de commandes et un bouton de retour. Les sous-menus n’affichent plus les descriptions. Si WhatsApp refuse temporairement les boutons natifs, le bot envoie automatiquement la même carte image + texte, toujours en un seul bloc.

## Mode public ou privé

Seul le propriétaire principal peut basculer le mode :

```text
.public CONFIRMER
.private
```

Les variantes `.mode public CONFIRMER` et `.mode private` sont équivalentes. Les quotas anti-rafale restent actifs en mode public.

### Autoriser un utilisateur sudo

```text
.sudo add <numéro|@mention>
.sudo del <numéro|@mention>
.sudo list
```

Lorsqu’une mention WhatsApp fournit un identifiant LID au lieu du téléphone, le bot cherche maintenant le PN correspondant dans les métadonnées du groupe puis dans la table de correspondance Baileys. Seul le véritable numéro international est enregistré. Une ancienne entrée LID correspondant à la mention est supprimée automatiquement. Les messages ultérieurs reconnaissent `participantAlt`; s’il est absent, la table LID → PN est interrogée avant le contrôle d’accès. L’accès sudo fonctionne ainsi dans les groupes utilisant le nouveau mode LID.

## Connexion depuis un numéro WhatsApp de contrôle

Un numéro WhatsApp dédié peut servir de panneau de connexion, comme le bot Telegram indiqué en référence. Ce numéro de contrôle doit être connecté **une seule fois** au serveur par QR ou depuis la console : un compte WhatsApp ne peut pas créer sa toute première session sans ce démarrage initial. Une fois sa session persistée, les autres connexions se font entièrement dans sa discussion WhatsApp, sans retourner au terminal.

Depuis le numéro propriétaire, ouvre le chat privé du bot de contrôle et envoie :

```text
.pair
```

Le bot génère le code numérique dans cette conversation. Sur le téléphone du compte propriétaire : **WhatsApp → Appareils connectés → Connecter un appareil → Connecter avec un numéro de téléphone**, puis saisis le code. Pour connecter un autre numéro autorisé :

```text
.pair 24206XXXXXXX
```

La commande reste réservée au propriétaire principal et refuse les groupes. Une session secondaire ne peut pas créer d’autres sessions. Le bot distingue maintenant le numéro de contrôle connecté de `OWNER_NUMBER`, ce qui permet au numéro propriétaire de devenir lui-même une session secondaire. L’ancien flux confirmé reste disponible :

```text
.pairbot 24206XXXXXXX CONFIRMER
.botsessions
.unpairbot <identifiant-ou-numéro> CONFIRMER
```

Chaque session possède son authentification et ses réglages sous `data/linked-bots/`, redémarre automatiquement après un redéploiement et ne partage jamais les identifiants du numéro de contrôle. Le numéro connecté devient propriétaire de sa session; le propriétaire principal reçoit aussi les droits sudo lorsque les deux numéros diffèrent. Chaque session consomme de la mémoire, donc `MAX_LINKED_BOTS=2` reste la limite livrée pour HidenCloud.

## Profil fermé et modération des groupes

Le profil personnel livré utilise `CLOSED_TEST_MODE=true` : le mode public et les automatisations facultatives peuvent être activés sans être bloqués par les anciens verrous persistants. Les limites ont été relevées pour les essais avec les deux numéros, tout en gardant un plafond fini contre une boucle accidentelle.

Les commandes de modération de groupe sont conservées :

```text
.automod status
.automod off
.automod on
.antilink off|warn|delete|kick
```

La modération reste désactivable groupe par groupe. Les commandes manuelles d’administration restent disponibles.

### Retrait collectif

`.kickall` prépare le retrait de tous les membres ordinaires et affiche d’abord le nombre de personnes concernées. L’action destructive ne démarre qu’avec :

```text
.kickall CONFIRMER
```

Tous les administrateurs, le propriétaire du groupe, le propriétaire principal et le bot sont conservés. Les retraits sont envoyés par petits lots avec une limite finie de 1 000 membres par exécution. Le bot doit être administrateur et seul un administrateur du groupe peut lancer cette commande. Contrairement à `.ban`, les personnes retirées par `.kickall` ne sont pas ajoutées à la liste de bannissement.

### Bannissement persistant

Lorsque le bot est administrateur et que les automatisations de groupe sont autorisées :

```text
.ban <@mention|numéro>
.unban <@mention|numéro>
.banlist
```

`.ban` retire immédiatement le membre s’il est présent, puis conserve son identité dans la liste persistante du groupe. S’il revient par un nouveau lien ou une nouvelle invitation, le bot le retire automatiquement. `.unban` autorise à nouveau son retour. La liste est limitée à 100 membres par groupe; seuls les administrateurs peuvent la gérer. Le propriétaire principal, le bot, l’administrateur qui lance la commande et le propriétaire du groupe sont protégés.

### Suppression automatique par mot entier

Dans un groupe où le bot est administrateur :

```text
.delword add mot
.delword remove mot
.delword list
.delword clear CONFIRMER
```

Seuls les administrateurs peuvent modifier la liste. Après `.delword add test`, tout **nouveau** message d’un membre contenant le mot entier `test` est supprimé; `testament` n’est pas concerné. La comparaison ignore les majuscules/minuscules et prend en charge les accents. Les propriétaires et administrateurs sont exemptés afin de pouvoir gérer la liste. Maximum : 50 mots persistants par groupe.

## Note vocale et stickers

- **`.tovn`** (alias `vn`, `vocal`, `ptt`) : réponds à une vidéo ou un audio, le bot envoie une **note vocale WhatsApp** (Opus, `ptt: true`).
- **`.sticker`** (alias `.s`) : réponds à une photo ou une vidéo → sticker WebP 512 × 512. Une vidéo de moins de 10 s produit un sticker animé.
- **`.stickers <recherche>`** : cherche une image SFW et la convertit en sticker.
- **`.toimg`** : sticker → PNG.

Formats et limites : 512 × 512, transparent, WebP animé ≤ 500 Ko, statique ≤ 100 Ko, animation ≤ 10 s. Les stickers sortants ne portent pas encore de métadonnées de pack (nom/auteur du bot) ; c'est prévu mais pas implémenté dans cette version.

## Commande `.save`

`.vv` a été supprimée. Réponds désormais à un texte ou média avec `.save` : le contenu est envoyé dans la conversation personnelle du numéro propriétaire, jamais republié dans le groupe courant. Dans l’environnement de test fermé et autorisé décrit par le propriétaire, la même commande sauvegarde aussi la photo ou vidéo en vue unique envoyée par le second numéro. N’utilise pas ce comportement sur les contenus de tiers sans leur accord.

## Protection d’utilisation responsable

La phase Baileys reste en mode privé et applique par défaut :

- quotas par utilisateur et par discussion;
- file d’envoi temporisée sans rafales;
- plafond de 300 messages sortants par jour;
- blocage du mode public;
- blocage des messages automatiques de groupes et de statuts;
- absence de broadcast et de notification de démarrage;
- une seule instance par session.

Utilise `.safety` pour consulter les compteurs. Le propriétaire principal peut réactiver une catégorie avec `.safety public|groups|statuses on CONFIRMER`, puis revenir au profil strict avec `.safety strict CONFIRMER`. Les quotas anti-rafale restent toujours actifs. Ces protections ne rendent pas le client non officiel conforme et ne garantissent pas l’absence de restriction. Consulte [WHATSAPP_RULES.md](WHATSAPP_RULES.md).

## Photo de profil

Place une image JPG, PNG ou WebP dans :

```text
assets/profile.jpg
```

Au prochain démarrage, le bot la recadre en 640 × 640, met à jour le profil puis mémorise son empreinte dans le stockage. Il ne répète l’opération que lorsque le fichier change. La commande `.menu` utilise cette même photo comme en-tête de sa carte interactive; le texte et les boutons restent attachés au même message.

## Première connexion

Après le premier jumelage réussi, le propriétaire reçoit automatiquement :

1. un message de félicitations confirmant la connexion et le stockage de la session;
2. le rendu complet de la commande `.menu`.

L’accueil est enregistré par compte et ne se répète pas à chaque reconnexion. Il peut être désactivé avec `FIRST_CONNECTION_WELCOME=false`.

## Vérifications

```bash
npm test          # 169 tests : dispatcher, sécurité, médias, tableau de bord
npm run check     # validation des modules, absence d'eval/exec/session intégrée
npm run doctor    # environnement : Node, ffmpeg, yt-dlp, DNS/TCP/TLS WhatsApp, .env, port
npm run smoke:live  # appels réseau réels (recherches, téléchargements, stickers)
```

`npm run doctor` vérifie l’environnement (Node, modules natifs, ffmpeg, yt-dlp, DNS/TCP/TLS WhatsApp, `.env`, permissions, port) ; il fonctionne sur la machine locale comme dans un conteneur. `npm test` simule notamment une conversation WhatsApp, les actions de groupe/propriétaire, les médias FFmpeg/Sharp et une API IA locale. `npm run check` valide les modules et cherche notamment une session intégrée, `eval`, `Function` dynamique ou une commande shell. `npm run smoke:live` vérifie en direct les recherches, tous les téléchargeurs, Anime et stickers, puis produit `reports/live-smoke.md`.

## Tableau de bord et API de supervision

- `GET /` : tableau de bord web de supervision (jeton requis hors localhost);
- `GET /health` : liveness HTTP 200 tant que le processus fonctionne, y compris pendant le jumelage;
- `GET /ready` : HTTP 200 quand WhatsApp est connecté, 503 sinon;
- `GET /api/state` : état complet en JSON (diagnostic, journal, métriques), protégé par `DASHBOARD_TOKEN`;
- `POST /api/action/reconnect` : relance la connexion WhatsApp (désactivé si `DASHBOARD_READ_ONLY=1`);
- `GET /api/logs.csv` : export des journaux récents.

Pour prévisualiser l’interface sans jumeler WhatsApp : `npm run preview:dashboard` (scénario de jumelage) ou `node scripts/dashboard-preview.js --storm` (réseau instable).

## Avertissement

Baileys utilise le protocole WhatsApp Web et n’est pas l’API officielle WhatsApp Business. Une automatisation abusive peut provoquer des limitations ou un bannissement. N’utilise pas ce projet pour le spam, le harcèlement, la collecte non consentie ou le contournement des règles de WhatsApp.

## Licence

MIT — voir [LICENSE](LICENSE).
