#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export BIBLE_DATA_DIR="${BIBLE_DATA_DIR:-$ROOT_DIR/data}"
export BIBLE_DIST_DIR="${BIBLE_DIST_DIR:-$ROOT_DIR/dist}"
export BIBLE_PORT="${BIBLE_PORT:-3421}"

if [[ ! -f "$BIBLE_DATA_DIR/bible.sqlite" ]]; then
  echo "==> Base SQLite introuvable, lancement de bible-seed..."
  (cd "$ROOT_DIR/bible-core" && cargo run --release --bin bible-seed)
fi

if [[ ! -f "$BIBLE_DIST_DIR/index.html" ]]; then
  echo "==> Build du frontend (dist/)..."
  (cd "$ROOT_DIR" && npm run build)
fi

BIN="$ROOT_DIR/bible-core/target/release/bible-server"
if [[ ! -x "$BIN" ]]; then
  echo "==> Compilation de bible-server..."
  (cd "$ROOT_DIR/bible-core" && cargo build --release --bin bible-server)
fi

echo "==> Lancement de Bible Locale sur http://127.0.0.1:$BIBLE_PORT"
exec "$BIN"
