# Hallopedia — Platform Pemesanan Layanan Periklanan Digital

Repositori **monorepo full-stack** platform **Hallopedia** (PT Hallopedia) untuk pemesanan layanan periklanan digital pada jaringan media sosial regional Kalimantan (Samarinda, Balikpapan, Kalimantan Timur, dan Kalimantan).

Berbeda dari *company profile* statis, Hallopedia dirancang sebagai **platform transaksional editorial** dengan **Zero-Trust Server Pricing**, transparansi katalog harga resmi (15 akun media + `@hallopedia.id` siap aktif + 5 Paket Hemat All In + 1 Paket Visit + Talent), **Nota Multi-Item 1-Checkout** dengan *Smart Savings Advisor* dua arah, pembayaran **Midtrans Snap (`Penuh · DP 50%`) & Invoice Resmi B2B**, serta *workspace* pascatransaksi (brief, unggah materi & Google Drive, penjadwalan WITA anti-bentrok, *Live Chat* Admin real-time SSE, hingga notifikasi PWA Web Push).

---

## Daftar Isi

1. [Status Pengembangan (Faktual)](#1-status-pengembangan-faktual)
2. [Alur Sistem End-to-End](#2-alur-sistem-end-to-end)
3. [Fitur Utama & Keamanan](#3-fitur-utama--keamanan)
4. [Jaringan Media & Katalog Harga Resmi](#4-jaringan-media--katalog-harga-resmi)
5. [Tech Stack & Arsitektur Monorepo](#5-tech-stack--arsitektur-monorepo)
6. [Struktur Direktori Repositori](#6-struktur-direktori-repositori)
7. [Peta Rute Aplikasi & API Utama](#7-peta-rute-aplikasi--api-utama)
8. [Instalasi, Menjalankan Lokal & Pengujian](#8-instalasi-menjalankan-lokal--pengujian)

---

## 1. Status Pengembangan (Faktual)

| Tahap | Cakupan | Status |
| :--- | :--- | :--- |
| **Frontend Customer (`01`–`02C.8`)** | Homepage transaksional, Katalog 3-Tab & Nota Multi-Item, Smart Savings 2-arah, Checkout, Portal Pelanggan, Brief/Drive, Live Chat, PWA + Spotlight Onboarding | **Selesai & Terintegrasi API** |
| **Frontend Admin (`02D`–`02D.2`)** | Portal Admin terpisah (`/admin/*`), Bento Analytics & Spline Chart, Kanban & List Pesanan, Verifikasi Invoice, Inbox Dual-Saluran, Kalender WITA + Deteksi Bentrok, CRUD Katalog 2-Arah | **Selesai & Terintegrasi API** |
| **Backend Tahap 0–1** | Monorepo split (`frontend/` + `backend/`), Express + Helmet/CORS/CSRF/RateLimit, Docker PostgreSQL 17 (`dev` & `test`), **17 tabel Prisma 3NF** + 9 SQL `CHECK` constraints + Seed Katalog Resmi + CLI `admin:create` | **Selesai & Merged** |
| **Backend Tahap 2–3** | Auth JWT Cookie `HttpOnly` (`hp_at`/`hp_rt`), isolasi login Customer vs Admin, RBAC, lockout 5× atomik (`423`), token revocation (`token_version`), Katalog Publik & CRUD Katalog Admin | **Selesai & Merged** |
| **Backend Tahap 4–5** | Zero-Trust `OrderPricingService` (`Decimal(12,2)`), State Machine 10 `OrderStatus`, Midtrans Snap v1 + Webhook `SHA-512` + `timingSafeEqual` + rekonsiliasi Status API, Invoice B2B, Expiry Sweeper 12 jam | **Selesai & Merged** |
| **Backend Tahap 6–7A** | Brief `discriminatedUnion`, Upload *magic bytes* + `StorageAdapter` (Backblaze B2 S3 Private Bucket 5m Presigned URL & fallback lokal), Jadwal WITA anti-bentrok (`409`), Analitik SQL, Live Chat + **SSE `/api/events`** terisolasi, *Tanya Admin* (rate limit + honeypot), **VAPID Web Push** non-PII (`410 Gone` cleanup), & FAQ Starter Prompts DB | **Selesai & Merged** |
| **Backend Tahap 8A** | Hardening CSP API & Nuxt, penutupan daftar risiko tertunda, verifikasi build produksi lokal (`NODE_ENV=production`), audit AppSec & sinkronisasi dokumen Capstone Bab V | **Selesai (`chore/backend-hardening`)** |
| **Tahap 7B *(Ditunda)*** | Integrasi OpenAI API untuk AI Chatbot pra-transaksi (`POST /api/chatbot/messages`) — saat ini memakai FAQ & Starter Prompts dari tabel PostgreSQL `chatbot_faqs` | **Ditunda (Menunggu API Key)** |
| **Tahap 8B *(Opsional)*** | Migrasi `DATABASE_URL` ke Supabase PostgreSQL & deployment cloud publik | **Opsional (Nanti)** |

---

## 2. Alur Sistem End-to-End

```mermaid
flowchart LR
    A["Storefront (/) & Katalog 3-Tab"] --> B["Auth JWT HttpOnly (/login · /register)"]
    B --> C["Checkout Zero-Trust (/checkout): Full · DP 50% · Invoice"]
    C --> D["Midtrans Snap / Invoice B2B + Sweeper 12 Jam"]
    D --> E["Portal Pelanggan (/dashboard/orders/[id])"]
    E --> F["Brief & Upload Materi (Magic Bytes -> B2/Lokal) + Drive"]
    E --> G["Live Chat Real-Time SSE & Web Push VAPID"]
    G <--> H["Portal Admin (/admin/*): Invoice · Jadwal WITA · Publikasi IG · Analitik SQL"]
```

---

## 3. Fitur Utama & Keamanan

### A. Storefront & Pemesanan Zero-Trust
- **Katalog 3-Tab & Nota Multi-Item**: Paket Hemat All In (Feed/Reels & Instastory, `COLLAB` atau `SEPARATE`), Tarif Satuan 15 akun, dan Paket Visit + Talent (`Rp 2.500.000` + *Mirroring TikTok `@hallopedia.id`*), dilengkapi *Smart Savings Advisor* dua arah.
- **Zero-Trust Pricing**: Frontend tidak pernah menentukan harga; `POST /api/orders/quotes` dan `POST /api/orders` menghitung ulang seluruh nominal di server memakai `Prisma.Decimal(12,2)` dari katalog PostgreSQL aktif dan membekukan snapshot harga ke `order_items` & `order_item_accounts`.
- **Pembayaran Midtrans & Invoice B2B**: Mendukung **Penuh 100%**, **DP 50%** (pelunasan sisa tanpa memundurkan status operasional), dan **Invoice Resmi** (kebal batas 12 jam, *approval* jatuh tempo oleh Admin). Webhook diverifikasi `SHA-512` + `timingSafeEqual`, cek silang Midtrans Status API, idempoten, dan terlindungi *Guardrail #5* (rekonsiliasi pembayaran terlambat pada order `EXPIRED`/`CANCELLED`).

### B. Pascatransaksi, Real-Time SSE, PWA & Portal Admin
- **Brief & Upload Materi Aman**: Skema `discriminatedUnion('serviceType')` (`DIRECT_POST` vs `VISIT_PRODUCTION`), allowlist Google Drive, serta unggahan gambar/PDF (maks 5 file × 10 MB) yang diverifikasi *magic bytes* biner (`415` untuk file spoof `.exe`/`.svg`) dan disimpan dengan kunci UUID melalui `B2S3StorageAdapter` (Backblaze B2 Private Bucket + Presigned URL 5 menit) atau `LocalDiskStorageAdapter` fallback.
- **Live Chat Real-Time & Tanya Admin**: Streaming **SSE (`GET /api/events`)** dengan isolasi channel ketat per `userId`/peran, *heartbeat* 25 detik, *silent refresh + backoff* di frontend, kunci atomik `409 CHAT_LOCKED` untuk order tertutup, anti-XSS auto-linkify Google Drive + modal pratinjau video tanpa `v-html`, serta form *Tanya Admin* publik dengan rate limit `5/jam/IP` & *honeypot*.
- **PWA & Web Push VAPID**: Manifest, ikon PNG, Service Worker (`public/sw.js`), App Badging API, allowlist host push anti-SSRF, payload push minimal tanpa isi pesan/PII, batas maks 10 perangkat/user, dan auto-hapus `410 Gone`.
- **Dashboard Admin Operasional (`/admin/*`)**: Akses terisolasi tanpa tautan publik, Bento Command Center + Analitik SQL (`GET /api/admin/analytics`), Orders List & Kanban, ACC/Settle/Tolak Invoice, Konfirmasi Jadwal WITA dengan deteksi bentrok server (`409` + override beralasan), Publikasi IG, Inbox Dual-Saluran, dan CRUD Katalog 2-arah (termasuk aktivasi 1-klik `@hallopedia.id`).

---

## 4. Jaringan Media & Katalog Harga Resmi

- **15 Akun Siap Jual + 1 Akun Induk (`backend/prisma/seed-data.ts`)**:
  - **Samarinda (8)**: `@hallosamarinda`, `@busamsamarinda`, `@samarindaterkini`, `@samarindamedsos`, `@samarindaku`, `@busamsamarindaku`, `@soalsamarinda`, `@samarindapedia`.
  - **Balikpapan (4)**: `@balikpapanmedsos`, `@infobalikpapanku`, `@soalbalikpapan`, `@hallobalikpapanku`.
  - **Kaltim & Kalimantan (3 + 1 Hub)**: `@kaltimku`, `@hallokaltim`, `@hallokalimantan`, plus `@hallopedia.id` (`isSellable: false` — akun induk & *mirroring* TikTok Paket Visit, dapat diaktifkan dari `/admin/catalog`).
- **6 Paket Resmi**: `HLP-AIF-01` (3 akun Feed/Reels · Rp 1.000.000), `HLP-AIF-02` (5 akun · Rp 1.500.000), `HLP-AIF-03` (10 akun · Rp 2.500.000), `HLP-AIS-01` (5 akun Instastory · Rp 700.000), `HLP-AIS-02` (10 akun · Rp 1.000.000), dan `HLP-VS-01` (Visit + Talent 5 akun + TikTok `@hallopedia.id` · Rp 2.500.000).

---

## 5. Tech Stack & Arsitektur Monorepo

| Workspace | Teknologi & Standar |
| :--- | :--- |
| **`frontend/`** | Nuxt `^4.7.1`, Vue 3, TypeScript Strict (`vue-tsc`), Tailwind CSS, `@lucide/vue`, GSAP, Lenis, PWA (`manifest.webmanifest`, `sw.js`), seluruh `109` file `app/` `<= 400` baris, CSP & Security Headers |
| **`backend/`** | Node.js ESM, Express `^4.21.2`, TypeScript Strict, Prisma ORM `6.12.0`, PostgreSQL 17 (**17 tabel 3NF**), Zod `^4.6.7`, `bcryptjs`, `jsonwebtoken`, `helmet` (CSP `default-src 'none'`), `cors`, `express-rate-limit`, `multer`, `@aws-sdk/client-s3` (Backblaze B2), `web-push`, `pino`, Vitest + Supertest |
| **Database Lokal** | Docker Compose (`hallopedia-postgres-dev:5432` & `hallopedia-postgres-test:5433`, `postgres:17-alpine`, zona waktu `Asia/Makassar`) |

---

## 6. Struktur Direktori Repositori

```text
hallopedia/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma              # 17 tabel PostgreSQL 3NF + relasi & indeks FK
│   │   ├── migrations/                # Migrasi DDL + 9 PostgreSQL CHECK constraints
│   │   ├── seed.ts & seed-data.ts     # Seed idempoten 15+1 akun, 6 paket, 9 FAQ
│   │   └── create-admin.ts            # CLI interaktif pembuatan Admin (password masked >=12 char)
│   ├── src/
│   │   ├── adapters/                  # MidtransAdapter, StorageAdapter (B2/Local/Memory), WebPushAdapter
│   │   ├── config/                    # env.ts (Zod fail-fast), logger.ts (Pino redact), prisma.ts
│   │   ├── controllers/               # Controller tipis (auth, catalog, order, payment, post-tx, comm, health)
│   │   ├── domain/                    # errors.ts, order-state-machine.ts, file-magic.ts
│   │   ├── jobs/                      # expiry-sweeper.ts (pg_try_advisory_xact_lock 5m)
│   │   ├── middlewares/               # auth, csrfOrigin, errorHandler, rateLimit, requestId, upload, validate
│   │   ├── routes/                    # Pemetaan RESTful resource-noun + RBAC router-level
│   │   ├── services/                  # Auth, Catalog, OrderPricing, Order, Payment, PostTx, Schedule, Analytics, Comm, EventHub
│   │   └── validators/                # Skema Zod v4 .strict() & discriminatedUnion
│   └── tests/                         # Unit parity, security negative tests, & PostgreSQL integration tests
├── frontend/
│   ├── app/                           # Nuxt 4 pages (13 rute), components, composables, data, layouts, middleware
│   ├── public/                        # manifest.webmanifest, sw.js, icons/, images/
│   └── scripts/                       # 4 suite verifikasi kontrak & arsitektur (catalog, portal, admin, admin2)
├── docker-compose.yml                 # PostgreSQL 17 dev (5432) & test (5433)
└── package.json                       # npm workspaces root scripts
```

---

## 7. Peta Rute Aplikasi & API Utama

- **Rute Frontend (`13` halaman):** `/` · `/login` · `/register` · `/checkout` · `/dashboard/orders` · `/dashboard/orders/[id]` · `/admin/login` *(privat)* · `/admin` · `/admin/orders` · `/admin/orders/[id]` · `/admin/conversations` · `/admin/schedules` · `/admin/catalog`.
- **Grup API Backend (`/api/*`):**
  - **Health & Publik:** `GET /api/health` · `GET /api/catalog` · `POST /api/orders/quotes` · `POST /api/inquiries` · `GET /api/chatbot/starter-prompts`
  - **Auth & Sesi:** `POST /api/auth/{register,login,refresh,logout}` · `GET/PATCH /api/auth/me` · `POST /api/admin/auth/login` · `GET /api/admin/session`
  - **Pesanan, Pembayaran & Pascatransaksi Pelanggan:** `GET/POST /api/orders` · `GET /api/orders/:id` · `POST /api/orders/:id/{cancellation,recreations,payments}` · `POST /api/orders/:id/payments/:paymentId/reconciliation` · `PUT /api/orders/:id/brief` · `POST/DELETE /api/orders/:id/materials` · `GET /api/orders/:id/materials/:materialId/url` · `GET /api/orders/:id/conversation` · `POST /api/orders/:id/messages` · `PATCH /api/orders/:id/messages/read`
  - **Webhook Midtrans:** `POST /api/payments/midtrans/notifications` *(signed SHA-512, idempoten)*
  - **Real-Time & Web Push:** `GET /api/events` *(SSE)* · `GET /api/push/public-key` · `POST/DELETE /api/push/subscriptions`
  - **Operasional Admin (`/api/admin/*`, RBAC `ADMIN`):** CRUD `media-accounts` & `packages` · `GET /orders[/:id]` · `PATCH /orders/:id/{invoice,schedules,publication}` · `POST /orders/:id/cancellation` · `GET /schedules` · `GET /analytics` · `GET /conversations` · `POST /conversations/:id/messages` · `PATCH /conversations/:id/read` · `GET/PATCH /inquiries[/:id]`

---

## 8. Instalasi, Menjalankan Lokal & Pengujian

### Prasyarat
- **Node.js `>= 20`** & **npm**
- **Docker Desktop** (*Engine running*) untuk PostgreSQL 17 lokal

### Setup Awal & Menjalankan Lokal (Windows PowerShell)

```powershell
# 1. Instalasi dependensi seluruh workspace (frontend + backend)
npm install

# 2. Salin template environment backend lalu isi secret lokal (Midtrans Sandbox, JWT >= 32 char, dll.)
Copy-Item backend/.env.example backend/.env

# 3. Nyalakan PostgreSQL 17 lokal (dev :5432 & test :5433)
docker compose up -d postgres-dev postgres-test

# 4. Jalankan migrasi Prisma & seed katalog resmi (15+1 akun, 6 paket, 9 FAQ)
npm --workspace backend run prisma:migrate:deploy
npm --workspace backend run prisma:seed

# 5. Buat akun Admin Operasional (password >= 12 karakter, input tersembunyi)
npm --workspace backend run admin:create

# 6. Jalankan Backend (:4000) & Frontend (:3000) di 2 terminal terpisah
npm --workspace backend run dev
npm --workspace frontend run dev
```

*(Opsional)* Untuk mengaktifkan notifikasi Web Push latar belakang secara lokal, buat pasangan kunci VAPID dengan `npx --workspace backend web-push generate-vapid-keys` lalu isi `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, dan `VAPID_SUBJECT` di `backend/.env`. Untuk penyimpanan cloud Backblaze B2 Private Bucket, ubah `STORAGE_DRIVER=b2` dan isi 5 variabel `B2_*` pada `backend/.env`.

### Pengujian & Verifikasi CI Lokal (The 6 Gates)

```powershell
# Backend: Typecheck, Lint, Build, Prisma Validate & Migrate Status
npm --workspace backend run typecheck
npm --workspace backend run lint
npm --workspace backend run build
npm --workspace backend run prisma:validate
npm --workspace backend run prisma:migrate:status

# Backend: Siapkan DB uji (:5433) & jalankan seluruh suite Vitest + Supertest + PostgreSQL
npm --workspace backend run test:db:prepare
npm --workspace backend run test

# Keamanan & Audit Dependensi Produksi
node .agents/skills/backend-lead-review/scripts/security-scan.mjs backend
npm audit --workspace backend --omit=dev --audit-level=high

# Frontend: 4 Suite Regresi, Typecheck & Build Produksi
npm --workspace frontend run test:all
npm --workspace frontend run typecheck
npm --workspace frontend run build
```
