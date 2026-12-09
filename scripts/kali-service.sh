#!/usr/bin/env bash
# Raccourci : crée le service systemd cursi-bot pour ce dossier.
exec bash "$(dirname "${BASH_SOURCE[0]}")/install-kali.sh" --service-only "$@"
