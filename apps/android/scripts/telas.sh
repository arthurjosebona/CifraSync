#!/usr/bin/env bash
# Empacota as telas de apps/web/dist para o app baixar: telas.sh <arquivo.zip>
set -euo pipefail
cd "$(dirname "$0")/../../web/dist"
zip -qr "$1" . -x '*.map'
