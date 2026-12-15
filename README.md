---
title: AZIZ AI API
sdk: docker
app_port: 7860
---

# AZIZ AI — Hybrid Deployment

## Deployment layout

- Deploy this repository to Hugging Face Spaces with the Docker SDK. The root `Dockerfile` starts FastAPI on port `7860` after applying Alembic migrations. A backend-local Dockerfile is also provided for builds whose context is `backend/`.
- Deploy the Next.js frontend to Vercel and set `NEXT_PUBLIC_API_URL` to the public FastAPI URL.
- Set backend secrets in Hugging Face Space variables: `DATABASE_URL`, `FRONTEND_URL`, `ALLOWED_ORIGINS`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and `OLLAMA_BASE_URL`.
- Configure Google OAuth's authorized redirect URI to exactly match `GOOGLE_REDIRECT_URI`, for example `https://<username>-<space>.hf.space/api/auth/google/callback`.
- `OLLAMA_BASE_URL` must be reachable by the Hugging Face backend over HTTPS. For local development, the defaults continue to target localhost.

Use a cloud PostgreSQL URL in `DATABASE_URL`, preferably `postgresql+psycopg://...`. The backend also normalizes common `postgres://...` and `postgresql://...` URLs to the Psycopg 3 SQLAlchemy dialect.

Keep credentials in the deployment provider's secret settings or an ignored local `.env`; never commit secrets.

## Local development

AZIZ AI menggunakan Next.js untuk workspace, FastAPI untuk autentikasi dan orkestrasi chat, PostgreSQL untuk akun serta percakapan, dan Ollama untuk model lokal.

## Struktur

```text
app/                     Next.js UI prototype
backend/app/             FastAPI, SQLAlchemy models, API, bootstrap
backend/migrations/       Alembic PostgreSQL migration
```

## Menjalankan backend

Gunakan Python 3.12+ dan OrbStack. UI dapat dilihat tanpa menyalakan backend atau database. Untuk menjalankan PostgreSQL, dari folder `backend`:

```bash
cp .env.example .env
```

Isi `POSTGRES_PASSWORD`, samakan password tersebut dengan `DATABASE_URL`, lalu atur `BOOTSTRAP_OWNER_EMAIL` dan `BOOTSTRAP_OWNER_PASSWORD` (minimal 12 karakter). `.env` tidak disimpan di Git. Pastikan context `orbstack` aktif melalui `docker context ls`, lalu jalankan:

```bash
docker compose config --quiet
docker compose up -d postgres
docker ps --filter name=aziz_ai_postgres
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/alembic upgrade head
.venv/bin/python -m app.bootstrap_owner
.venv/bin/uvicorn app.main:app --reload
```

API tersedia di `http://localhost:8000`; `/health` memeriksa proses API. Bootstrap dapat dijalankan ulang: akun yang sudah ada tidak diubah atau dipromosikan. Jika konfigurasi email/password tidak disediakan, perintah bootstrap berhenti tanpa membuat Owner.

## API inti

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/users/me`, `GET /api/users/me/quota`
- `GET /api/owner/overview`, `GET /api/owner/users`, `GET /api/owner/users/{id}`
- `PATCH /api/owner/users/{id}/status`, `PATCH /api/owner/users/{id}/quota`

Session berupa token acak yang disimpan sebagai hash di PostgreSQL dan dikirim lewat cookie HttpOnly. CORS menerima `FRONTEND_URL`, `FRONTEND_ORIGINS`, dan `ALLOWED_ORIGINS`; cookie menjadi `SameSite=None; Secure` bila URL HTTPS terdeteksi, dan tetap `Lax` untuk localhost HTTP. Rate limit auth masih in-process dan harus diganti/ditambah limiter bersama sebelum deployment multi-worker.

## Frontend

Frontend membutuhkan Node.js dan npm:

```bash
node -v
npm -v
npm install
npm run dev
```

Jika terminal menampilkan `command not found: npm`, pasang Node.js LTS lalu tutup dan buka kembali terminal VS Code. Jika Node sudah terpasang, cek `node -v` dan `npm -v` untuk memastikan keduanya ada di `PATH`.

Dashboard Owner tersedia di `/owner`; halaman itu memerlukan backend aktif dan login dengan akun Owner. API frontend menggunakan `http://localhost:8000` secara default, atau dapat dioverride melalui `NEXT_PUBLIC_API_URL` (alias lama `NEXT_PUBLIC_API_BASE_URL` juga didukung). Untuk produksi, set `NEXT_PUBLIC_API_URL` ke URL HTTPS Hugging Face Space.
