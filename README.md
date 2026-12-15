# AZIZ AI — Hybrid Local Backend

## Arsitektur

- **Frontend:** Next.js di Vercel. Atur `NEXT_PUBLIC_API_URL` ke URL publik tunnel backend.
- **Backend:** FastAPI berjalan di MacBook pada port `8000`, lalu diekspos lewat Cloudflare Tunnel.
- **Model:** Ollama tetap berjalan lokal di `http://localhost:11434`; tunnel hanya mengekspos FastAPI.
- **Database:** PostgreSQL Neon melalui `DATABASE_URL` dengan SSL.

## Environment variables

### Vercel

Atur `NEXT_PUBLIC_API_URL=https://<hostname>.trycloudflare.com`, lalu redeploy frontend setelah nilainya berubah.

### Backend di MacBook

Salin `backend/.env.example` ke `backend/.env`, lalu isi:

- `DATABASE_URL`: Neon connection string. Gunakan `sslmode=require`; backend akan menambahkannya otomatis untuk host `*.neon.tech` bila belum ada.
- `FRONTEND_URL`: domain deployment frontend, misalnya `https://aziz-ai.vercel.app`.
- `ALLOWED_ORIGINS`: origin tambahan dipisahkan koma. Contoh: `http://localhost:3000,http://localhost:5173,https://aziz-ai.vercel.app`.
- `GOOGLE_REDIRECT_URI`: URL callback OAuth, misalnya `https://<hostname>.trycloudflare.com/api/auth/google/callback`.
- `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET`: kredensial OAuth rahasia.
- `OLLAMA_BASE_URL=http://localhost:11434` dan `OLLAMA_MODEL=aziz-qwen3`.

`FRONTEND_ORIGINS` juga diterima untuk kompatibilitas. CORS mengizinkan localhost port 3000/5173 secara default, domain `*.vercel.app`, dan origin yang dinyatakan melalui konfigurasi. Cookie memakai `SameSite=None; Secure` pada HTTPS/production dan `Lax` pada localhost HTTP.

Gunakan `.env` lokal yang diabaikan Git untuk rahasia. Jangan masukkan nilai rahasia ke `.env.example`, Vercel, atau Git commit.

## Menjalankan backend dan tunnel

Pasang Ollama dan `cloudflared` terlebih dahulu. Di macOS, Cloudflare Tunnel dapat dipasang dengan Homebrew:

```bash
brew install cloudflared
```

Siapkan backend satu kali:

```bash
cd backend
cp .env.example .env
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
python -m app.bootstrap_owner
cd ..
```

Pastikan `.env` berisi Neon URL dan kredensial OAuth yang sesuai, lalu jalankan dari root repositori:

```bash
./run_local_tunnel.sh
```

Script menjalankan Uvicorn di `0.0.0.0:8000` dan `cloudflared tunnel --url http://localhost:8000`. Salin hostname `https://...trycloudflare.com` dari output ke `NEXT_PUBLIC_API_URL` di Vercel dan sesuaikan `GOOGLE_REDIRECT_URI` di `backend/.env` serta Google Cloud Console.

Quick Tunnel menghasilkan hostname sementara yang dapat berubah setelah tunnel dimulai ulang. Setelah mengubah `backend/.env`, mulai ulang script. URL publik diperlukan agar Vercel dapat menghubungi backend; model Ollama sendiri tetap hanya di localhost MacBook.

## Development lokal

Frontend default mengarah ke `http://localhost:8000`. Jalankan Next.js dengan:

```bash
npm install
npm run dev
```

Variabel API frontend adalah `NEXT_PUBLIC_API_URL`; alias lama `NEXT_PUBLIC_API_BASE_URL` juga tetap didukung.
