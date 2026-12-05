#!/usr/bin/env bash
# IFC karşılaştırma deneme uygulaması (macOS / Linux): ilk çalıştırmada sanal ortam kurar, sonra sunucuyu açar.
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d .venv ]; then
  python3 -m venv .venv
  .venv/bin/python -m pip install --upgrade pip
  .venv/bin/python -m pip install -r requirements.txt
fi
exec .venv/bin/python server.py "$@"
