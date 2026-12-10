# Héberger le bot sur Kali Linux

Guide complet pour faire tourner ᴄᴜʀsɪㅤ愛 sur une machine Kali Linux (ou Debian/Ubuntu) et suivre son état depuis un tableau de bord web local.

> Tu hésites entre plusieurs hébergeurs ? Voir le comparatif **[DEPLOIEMENT.md](DEPLOIEMENT.md)** (Kali, Docker, Northflank, Railway, Fly.io, HidenCloud, Render, Vercel).

## 1. Installation express

```bash
git clone <URL-DE-TON-DEPOT> bot_cursi
cd bot_cursi

# 1) paquets système, dépendances Node, .env, jeton et service systemd
npm run install:kali

# 2) renseigne ton numéro (format international, sans +)
nano .env        # OWNER_NUMBER=24206XXXXXXX

# 3) diagnostic : Node, sharp, ffmpeg, yt-dlp, DNS/TCP/TLS WhatsApp, .env, permissions, port
npm run doctor

# 4) démarrage manuel pour tester…
npm start
# … ou en service permanent :
sudo systemctl enable --now cursi-bot
```

Puis ouvre **http://localhost:3000** sur la machine Kali : le tableau de bord affiche l’état de la connexion, le code de jumelage et le QR.

## 2. Ce qui a changé pour Kali (version 0.25.0)

| Problème observé | Correction |
|---|---|
| Terminal saturé de `WebSocket Error (Connection Closed)` en boucle | Délai exponentiel 3 s → 60 s, 6 tentatives maximum puis **pause automatique** ; plus de répétition infinie ; bouton « Relancer la connexion » dans le tableau de bord |
| Piles d’appels `at TLSSocket...` répétées à l’infini | Les erreurs internes de Baileys sont reléguées en `debug` ; une seule ligne résumée par incident |
| Impossible de voir le code de jumelage dans une longue console | Code en grand **et QR** sur le tableau de bord ; le terminal garde une ligne unique |
| Difficile de comprendre « ce qu’il se passe » | Tableau de bord en français : état expliqué, dernière erreur, prochaine tentative, KPI, journal filtrable, diagnostic système |
| `ffmpeg-static` pouvait manquer | `FFMPEG_PATH=/usr/bin/ffmpeg` (paquet système) prioritaire, binaire embarqué en repli |
| Redémarrage manuel fragile | Service `systemd` avec `Restart=on-failure`, `TimeoutStopSec=25`, arrêt propre de la session WhatsApp |

## 3. Le tableau de bord

- **État WhatsApp** : *Connecté*, *En attente de jumelage*, *Connexion en cours*, *Déconnecté*, *Reconnexions suspendues*, *Session déconnectée*, avec une phrase d’explication pour chaque état.
- **Panneau de jumelage** : code en gros caractères (lisible à distance), QR redessiné dans le navigateur, étapes numérotées.
- **Indicateurs** : messages reçus, commandes, erreurs, mémoire, uptime, mode et préfixe.
- **Journal en direct** : horodaté, coloré (info / avertissement / erreur), filtrable, export CSV, mode pause.
- **Diagnostic** : OS, PID, CPU, mémoire, charge, stockage, quotas de sécurité, prochaines tentatives.
- **Action** : « Relancer la connexion » ferme proprement l’ancienne session avant d’en ouvrir une nouvelle.

### Accès et sécurité

| Variable | Défaut | Effet |
|---|---|---|
| `DASHBOARD_TOKEN` | vide | Jeton obligatoire pour un accès à distance (`http://host:3000/?token=…` ou en-tête `X-Admin-Token`). Générer : `openssl rand -hex 16` |
| `DASHBOARD_PUBLIC` | `false` | `1` = accès libre sans jeton (réseau de confiance uniquement) |
| `DASHBOARD_READ_ONLY` | `false` | `1` = désactive le bouton « Relancer la connexion » |
| `PORT` | `3000` | Port du tableau de bord et de `/health` |

Sans jeton, le tableau de bord n’est accessible que depuis **localhost**. Pour consulter le bot depuis ton téléphone sur le même réseau :

```bash
# dans .env
DASHBOARD_TOKEN=$(openssl rand -hex 16)
# puis ouvrir : http://IP-DE-TA-KALI:3000/?token=LE_JETON
```

Depuis Internet, expose-le derrière un tunnel plutôt que d’ouvrir un port sur ta box :

```bash
ssh -R 80:localhost:3000 nokey@localhost.run
# ou : cloudflared tunnel --url http://localhost:3000
# puis ajoute ?token=LE_JETON à l’URL affichée
```

Les endpoints techniques existants sont conservés : `/health` (liveness, toujours 200), `/ready` (503 tant que WhatsApp n’est pas connecté) et `/api/state` (JSON complet, protégé par jeton).

## 4. Comprendre la tempête de reconnexions

Les logs affichés dans ton terminal venaient de Baileys : quand le réseau, le DNS ou le proxy empêche la poignée de main TLS avec `web.whatsapp.com`, chaque tentative échoue puis est relancée immédiatement, en imprimant une pile d’appels complète. Le nouveau superviseur :

1. étouffe les erreurs internes (`debug`) ;
2. n’affiche qu’une ligne par tentative réelle (`Nouvelle tentative de connexion WhatsApp (2/6)`) ;
3. attend de plus en plus longtemps (3 s, 6 s, 12 s, 24 s, 48 s) ;
4. **s’arrête après la 6e tentative** avec un message qui explique quoi vérifier ;

> ⛔ Connexion WhatsApp : trop d’échecs consécutifs, les tentatives automatiques sont suspendues…
> Vérifie le réseau et le DNS (Kali : `ping -c 3 web.whatsapp.com`), puis clique sur « Relancer la connexion ».

### Commandes de diagnostic réseau utiles sous Kali

```bash
ping -c 3 web.whatsapp.com                 # DNS + routage
getent hosts web.whatsapp.com              # résolution DNS
curl -v https://web.whatsapp.com           # TLS (couche applicative)
ip route                                   # passerelle par défaut
nmcli connection show --active             # interface réseau active
sudo systemctl restart NetworkManager      # redémarrer le réseau
```

Causes fréquentes : VPN/proxy qui filtre WhatsApp, DNS cassé (`/etc/resolv.conf`), horloge système décalée (le TLS échoue), interface Wi‑Fi instable, ou pare-feu sortant.

## 5. Codes de fermeture fréquents

| Code | Sens | Que faire |
|---|---|---|
| `408` | Délai dépassé / connexion perdue | Le bot réessaie automatiquement ; vérifie le réseau |
| `428` | Connexion fermée | Idem ; souvent un incident réseau passager |
| `515` | Redémarrage requis après jumelage | Reconnexion immédiate automatique |
| `401` | Session déconnectée par le téléphone | `npm run session:reset` (ou supprimer `.auth/`), puis re-jumeler |
| `403` / `405` | Version WhatsApp Web refusée | Mettre à jour les dépendances (`npm update`) |

## 6. Service systemd

```bash
sudo systemctl enable --now cursi-bot     # activer + démarrer
sudo systemctl status cursi-bot           # état
journalctl -u cursi-bot -f                # journaux en direct
sudo systemctl restart cursi-bot          # redémarrage après modification de .env
sudo systemctl disable --now cursi-bot    # arrêter
```

Le service tourne avec ton utilisateur, dans le dossier du projet, et limite les privilèges (`NoNewPrivileges`, `ProtectSystem`, `PrivateTmp`). Il lit `.env` et redémarre automatiquement en cas d’erreur, avec arrêt propre de la session WhatsApp.

## 7. Mise à jour

```bash
cd bot_cursi
git pull
npm install
npm run doctor
sudo systemctl restart cursi-bot
```

La session `.auth/` et les réglages `data/` ne sont pas modifiés par une mise à jour.

## 8. Sauvegarde

Sauvegarde uniquement ce qui est nécessaire pour ne pas re-scanner le QR :

```bash
tar czf cursi-session-$(date +%F).tar.gz .auth data/settings.json .env
```

`data/tools/` (yt-dlp) est re-téléchargé automatiquement : inutile de le sauvegarder.
