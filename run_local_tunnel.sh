#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
UVICORN="$BACKEND_DIR/.venv/bin/uvicorn"

if [[ ! -x "$UVICORN" ]]; then
  echo "Virtual environment backend belum siap. Buat backend/.venv dan instal backend/requirements.txt terlebih dahulu." >&2
  exit 1
fi

if ! command -v cloudflared >/dev/null 2>&1; then
  echo "cloudflared belum terpasang. Instal dengan: brew install cloudflared" >&2
  exit 1
fi

cd "$BACKEND_DIR"
"$UVICORN" app.main:app --host 0.0.0.0 --port 8000 &
API_PID=$!
cloudflared tunnel --url http://localhost:8000 &
TUNNEL_PID=$!

cleanup() {
  kill "$TUNNEL_PID" "$API_PID" 2>/dev/null || true
  wait "$TUNNEL_PID" "$API_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

while kill -0 "$API_PID" 2>/dev/null && kill -0 "$TUNNEL_PID" 2>/dev/null; do
  sleep 1
done

if ! kill -0 "$API_PID" 2>/dev/null; then
  wait "$API_PID" || true
  echo "FastAPI berhenti; tunnel akan ditutup." >&2
else
  wait "$TUNNEL_PID" || true
  echo "Cloudflare Tunnel berhenti; FastAPI akan ditutup." >&2
fi
