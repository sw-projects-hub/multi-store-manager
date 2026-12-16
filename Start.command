#!/bin/bash
# Стартира Multi-Store Manager и отваря браузъра. Двоен клик върху файла.
cd "$(dirname "$0")" || exit 1
export PORT=3917
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js не е намерен. Инсталирай го от https://nodejs.org"
  read -r -p "Натисни Enter за изход…"
  exit 1
fi

# ако вече работи — само отваря браузъра
if curl -s -o /dev/null "http://127.0.0.1:$PORT/"; then
  open "http://127.0.0.1:$PORT/"
  exit 0
fi

echo "Стартиране на Multi-Store Manager на http://127.0.0.1:$PORT"
echo "(Затвори този прозорец или натисни Ctrl+C, за да спреш приложението.)"
( for _ in $(seq 1 40); do
    curl -s -o /dev/null "http://127.0.0.1:$PORT/" && { open "http://127.0.0.1:$PORT/"; break; }
    sleep 0.5
  done ) &
exec node server.js
