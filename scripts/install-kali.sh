#!/usr/bin/env bash
# Installation du bot sur Kali Linux / Debian / Ubuntu.
# Usage :
#   bash scripts/install-kali.sh              installation complète (paquets, .env, jeton, service)
#   bash scripts/install-kali.sh --service-only   crée/actualise seulement le service systemd
#   bash scripts/install-kali.sh --no-service     paquets + .env uniquement
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVICE_NAME="cursi-bot"
RUN_USER="${SUDO_USER:-$(id -un)}"
MODE="full"

for arg in "$@"; do
  case "$arg" in
    --service-only) MODE="service" ;;
    --no-service) MODE="noservice" ;;
    *) echo "Option inconnue : $arg"; exit 1 ;;
  esac
done

info() { printf '\033[36m▶ %s\033[0m\n' "$*"; }
ok() { printf '\033[32m✓ %s\033[0m\n' "$*"; }
warn() { printf '\033[33m! %s\033[0m\n' "$*"; }
fail() { printf '\033[31m✗ %s\033[0m\n' "$*"; exit 1; }

as_root() {
  if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo "$@"; fi
}

write_service() {
  command -v systemctl >/dev/null 2>&1 || { warn "systemd absent : lance simplement « npm start » (essaie aussi « npm run service » après installation de systemd)."; return; }
  local unit="/etc/systemd/system/${SERVICE_NAME}.service"
  info "Création du service systemd ${SERVICE_NAME} (utilisateur ${RUN_USER})"
  as_root tee "$unit" >/dev/null <<EOF
[Unit]
Description=Bot WhatsApp ᴄᴜʀsɪㅤ愛 (Nova-MD)
Documentation=file://${ROOT}/README.md
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${RUN_USER}
WorkingDirectory=${ROOT}
EnvironmentFile=-${ROOT}/.env
Environment=NODE_ENV=production
ExecStart=$(command -v node) index.js
Restart=on-failure
RestartSec=10
# Protection : seul le dossier du projet est inscriptible.
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=${ROOT}
# Arrêt propre : le bot ferme la session WhatsApp avant d'être tué.
KillSignal=SIGTERM
TimeoutStopSec=25

[Install]
WantedBy=multi-user.target
EOF
  as_root systemctl daemon-reload
  ok "Service créé : ${unit}"
  echo "   Démarrage : sudo systemctl enable --now ${SERVICE_NAME}"
  echo "   Journaux  : journalctl -u ${SERVICE_NAME} -f"
}

if [ "$MODE" = "service" ]; then
  write_service
  exit 0
fi

info "Vérification de Node.js (20 ou plus récent)"
if ! command -v node >/dev/null 2>&1; then
  warn "Node.js introuvable"
  echo "   Installe Node.js 20+ : sudo apt install -y nodejs npm (Kali 2024+) ou via nvm : https://github.com/nvm-sh/nvm"
  echo "   Puis relance : bash scripts/install-kali.sh"
  exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "${NODE_MAJOR}" -lt 20 ]; then
  fail "Node.js $(node -v) est trop ancien; installe Node.js 20 ou plus récent."
fi
ok "Node.js $(node -v)"

if [ "$MODE" = "full" ]; then
  if command -v apt-get >/dev/null 2>&1; then
    info "Installation des paquets média (ffmpeg, ca-certificates, yt-dlp si disponible)"
    as_root apt-get update -qq || warn "apt-get update a échoué; vérifie ta connexion"
    as_root apt-get install -y ffmpeg ca-certificates || warn "ffmpeg n'a pas pu être installé; les conversions média seront limitées"
    as_root apt-get install -y yt-dlp >/dev/null 2>&1 && ok "yt-dlp système installé" || warn "yt-dlp système absent : le bot le téléchargera au premier usage"
  else
    warn "apt-get absent : installe ffmpeg manuellement si tu veux les conversions média."
  fi
fi

info "Installation des dépendances npm"
cd "$ROOT"
npm install --no-audit --no-fund

if [ ! -f "$ROOT/.env" ]; then
  info "Création du fichier .env depuis .env.example"
  cp "$ROOT/.env.example" "$ROOT/.env"
  chmod 600 "$ROOT/.env"
  TOKEN="$(node -e "console.log(require('crypto').randomBytes(16).toString('hex'))")"
  if grep -q '^DASHBOARD_TOKEN=$' "$ROOT/.env"; then
    sed -i "s/^DASHBOARD_TOKEN=$/DASHBOARD_TOKEN=${TOKEN}/" "$ROOT/.env"
    ok "Jeton du tableau de bord généré dans .env (DASHBOARD_TOKEN)"
  fi
  warn "Édite .env et renseigne OWNER_NUMBER (format international sans +), puis relance « npm start »."
else
  ok ".env déjà présent (non modifié)"
fi

mkdir -p "$ROOT/.auth" "$ROOT/data"
chmod 700 "$ROOT/.auth"
info "Diagnostic d'installation"
node scripts/doctor.js || warn "Le diagnostic a signalé des points à corriger (voir ci-dessus)."

if [ "$MODE" = "full" ]; then
  write_service
fi

echo
ok "Installation terminée."
echo "   1. Renseigne OWNER_NUMBER dans .env"
echo "   2. Démarre : sudo systemctl enable --now ${SERVICE_NAME}  (ou npm start)"
echo "   3. Ouvre le tableau de bord : http://localhost:3000"
echo "   Le code de jumelage (ou le QR) s'affiche dans le terminal ET sur le tableau de bord."
