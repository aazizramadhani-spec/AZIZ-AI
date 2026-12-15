# AZIZ AI — Backend Lokal di OrbStack

## Arsitektur lokal

- **Frontend:** Next.js di Vercel, dengan `NEXT_PUBLIC_API_URL` menunjuk ke tunnel backend.
- **Backend:** FastAPI di MacBook pada port `8000`, diekspos lewat Cloudflare Tunnel.
- **Database:** PostgreSQL 17 di OrbStack, container `aziz_ai_postgres`, database `aziz_ai`.
- **LLM:** Ollama lokal di `http://localhost:11434`; tunnel hanya membuka port FastAPI.

Backend memakai SQLAlchemy Psycopg 3 dengan URL lokal `postgresql+psycopg://...@localhost:5432/aziz_ai`. URL localhost tidak memakai parameter SSL.

## Siapkan PostgreSQL OrbStack

Pastikan OrbStack menjadi Docker context aktif dan container sehat:

```bash
docker context use orbstack
docker ps -a --filter name=aziz_ai_postgres
```

Untuk menyalakan service yang sudah dikonfigurasi, dari folder `backend/`:

```bash
docker compose up -d postgres
docker ps --filter name=aziz_ai_postgres
```

`backend/compose.yaml` menggunakan user dan database `aziz_ai`, memetakan PostgreSQL ke `localhost:5432`, dan memakai volume persisten `aziz_ai_pgdata`.

## Backend environment

Salin `backend/.env.example` ke `backend/.env` bila belum ada. Atur `POSTGRES_PASSWORD` sesuai container lalu samakan password dalam `DATABASE_URL`:

```env
DATABASE_URL=postgresql+psycopg://aziz_ai:<password>@localhost:5432/aziz_ai
POSTGRES_PASSWORD=<password>
OLLAMA_BASE_URL=http://localhost:11434
```

Jangan commit `backend/.env`; file itu sudah diabaikan Git. Atur juga `BOOTSTRAP_OWNER_EMAIL` dan `BOOTSTRAP_OWNER_PASSWORD` jika membuat Owner baru. Bootstrap tidak mengubah akun yang sudah ada.

Siapkan dependency/migrasi satu kali:

```bash
cd backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/alembic upgrade head
.venv/bin/python -m app.bootstrap_owner
cd ..
```

## Jalankan FastAPI dan Cloudflare Tunnel

Pasang `cloudflared` bila belum ada:

```bash
brew install cloudflared
```

Jalankan dari root repositori:

```bash
./run_local_tunnel.sh
```

Script menyalakan FastAPI di `0.0.0.0:8000` dan Cloudflare Quick Tunnel ke `http://localhost:8000`. Gunakan hostname `https://...trycloudflare.com` yang ditampilkan untuk `NEXT_PUBLIC_API_URL` di Vercel dan `GOOGLE_REDIRECT_URI` (`https://...trycloudflare.com/api/auth/google/callback`) di backend serta Google Cloud Console. Quick Tunnel dapat memberi hostname baru setelah dijalankan ulang.

## Environment Vercel

Isi `NEXT_PUBLIC_API_URL=https://<hostname>.trycloudflare.com`, kemudian redeploy frontend saat nilainya berubah. Backend CORS mengizinkan `FRONTEND_URL`, `ALLOWED_ORIGINS`, localhost port `3000`/`5173`, dan domain `*.vercel.app`. Cookie menggunakan `SameSite=None; Secure` saat HTTPS/production.

Untuk development frontend lokal:

```bash
npm install
npm run dev
```
