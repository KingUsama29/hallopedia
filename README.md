# Hallopedia — Platform Pemesanan Layanan Periklanan Digital

Repositori aplikasi web **Hallopedia** (PT Hallopedia) untuk pemesanan layanan periklanan digital pada jaringan media sosial regional Kalimantan (Samarinda, Balikpapan, Kalimantan Timur, dan Kalimantan).

Berbeda dari *company profile* statis, Hallopedia dirancang sebagai **platform transaksional editorial** yang berfokus pada transparansi katalog harga resmi (15 akun media + 5 Paket Hemat All In + Paket Visit + Talent), **Nota Multi-Item 1-Checkout** dengan *Smart Savings Advisor* dua arah, alur *checkout* & pembayaran (`Penuh · DP 50% · Invoice`), serta *workspace* pascatransaksi (pengiriman brief, materi Google Drive, penjadwalan WITA, *Live Chat* Admin, hingga notifikasi PWA).

---

## Daftar Isi

1. [Status Pengembangan (Faktual)](#1-status-pengembangan-faktual)
2. [Alur Sistem End-to-End](#2-alur-sistem-end-to-end)
3. [Fitur yang Sudah Diimplementasikan](#3-fitur-yang-sudah-diimplementasikan)
4. [Jaringan Media & Katalog Harga Resmi](#4-jaringan-media--katalog-harga-resmi)
5. [Tech Stack & Standar Arsitektur](#5-tech-stack--standar-arsitektur)
6. [Struktur Direktori Repositori](#6-struktur-direktori-repositori)
7. [Peta Rute Aplikasi](#7-peta-rute-aplikasi)
8. [Instalasi, Menjalankan Lokal & Pengujian](#8-instalasi-menjalankan-lokal--pengujian)

---

## 1. Status Pengembangan (Faktual)

Dokumentasi ini memisahkan secara jujur bagian yang **sudah berjalan di repositori ini** dan bagian yang masih berada pada **roadmap tahap berikutnya**:

| Tahap | Cakupan | Status Saat Ini |
| :--- | :--- | :--- |
| **Tahap 1 (`01A`–`01L`)** | Homepage Transaksional, Katalog Dinamis, Jaringan Media Sosial, FAQ, Footer, & Floating AI/Admin Widget | **Selesai & Teruji** |
| **Tahap 2A (`02A`)** | Autentikasi Pelanggan (`/login`, `/register`, middleware `auth`), Halaman `/checkout` (`FULL · DP 50% · INVOICE`), Penjadwalan WITA & Lokasi Visit, serta Modal Pratinjau Pembayaran | **Selesai & Teruji** |
| **Tahap 2B (`02B`–`02B.2`)** | Workspace Pascatransaksi (`/dashboard/orders/[id]`): Form Brief `DIRECT_POST` & `VISIT_PRODUCTION`, Materi Google Drive/Berkas, Timeline Jadwal Per Slot Tayang, Live Chat Admin (`readByAdmin` & `unread`), serta Ikon Lonceng `NotificationBell` | **Selesai & Teruji** |
| **Tahap 2C (`02C`–`02C.6`)** | Dashboard Riwayat Pesanan Multi-Filter, Pelunasan Sisa DP 50%, Siklus Invoice B2B, Batal Aman 2 Langkah, Cetak Bukti (`@media print`), PWA Manifest + Push-Ready Service Worker + App Badging API, *Interactive Spotlight Coachmark* 1-Kali, serta Link Google Drive Hasil Produksi di Live Chat | **Selesai & Teruji** |
| **Tahap 2C.7–2C.8 (`02C.7`–`02C.8`)** | Katalog Resmi PT Hallopedia (**15 akun jual** dalam 3 wilayah + `@hallopedia.id` siap aktif dinamis, **5 Paket Hemat All In**, **1 Paket Visit + Talent Rp 2,5 jt**), **Nota Multi-Item 1-Checkout**, ***Smart Savings Advisor* Dua Arah**, serta **Batas Bayar 12 Jam (`EXPIRED` + `BUAT ULANG NOTA` *Zero-Trust Re-Pricing*)** | **Selesai & Teruji** |
| **Tahap 2D–6 (Roadmap)** | Dashboard Admin Operasional (`/admin/*`), Backend monorepo `backend/` (Express.js + TypeScript + Zod + Prisma ORM + Supabase PostgreSQL), Midtrans Snap & Webhook *idempotent*, OpenAI API untuk AI Chatbot, & VAPID Web Push dari server | **Direncanakan (Blueprint Tersedia)** |

> **Catatan Persistensi Saat Ini**: Sebelum integrasi backend pada Tahap 3, autentikasi pelanggan, daftar pesanan, pesan Live Chat, dan status onboarding PWA disimpan di sisi browser (`localStorage` / `sessionStorage`) serta dilengkapi panel lipat **Pratinjau Tanggapan Admin / Verifikasi Invoice** untuk menguji seluruh siklus pesanan secara lokal.

---

## 2. Alur Sistem End-to-End

```mermaid
flowchart LR
    A["Halaman Utama (/)"] --> B["Katalog Resmi 3-Tab & Nota Multi-Item (15 Akun + All In + Visit)"]
    B --> C["Autentikasi (/login · /register)"]
    C --> D["Checkout (/checkout): Penuh · DP 50% · Invoice + Jadwal WITA"]
    D --> E["Dashboard Pesanan (/dashboard/orders)"]
    E --> F["Workspace Pesanan (/dashboard/orders/[id])"]
    F --> G["Brief & Materi Google Drive"]
    F --> H["Pelunasan Sisa DP / Invoice & Cetak Bukti"]
    F --> I["Live Chat Admin + Tinjau Link Drive Hasil Produksi (ACC / Revisi)"]
    F --> J["Jadwal Tayang WITA & Bukti Instagram"]
```

---

## 3. Fitur yang Sudah Diimplementasikan

### A. Halaman Utama Transaksional (`/`)
- **Hero Section (`HeroSection.vue`, `HeroNavbar.vue`, `HeroGallery.vue`)**: Desain editorial kontras tinggi dengan CTA langsung menuju `#katalog`, drawer navigasi `MENU ☰`, dan ikon lonceng `NotificationBell` bagi pelanggan yang sudah masuk.
- **Katalog Harga Resmi 3-Tab, Picker All In & Nota Multi-Item (`CatalogSection.vue`, `CatalogAlaCarteList.vue`, `AllInPickerDrawer.vue`, `OrderNotaDrawer.vue`)**:
  - 3 tab editorial: **Paket Hemat All In** (`3` Feed/Reels + `2` Instastory, bebas pilih akun, gaya `Collab` atau `Post Sendiri` dengan pembagian klaster maks. 5 akun/post IG pada All In 10 akun), **Tarif Satuan (15 Akun)** dengan tombol berdampingan `+ Feed/Reels` & `+ Instastory`, serta **Paket Visit + Talent** (`Rp 2.500.000` + *Mirroring TikTok `@hallopedia.id`*).
  - **Nota Multi-Item 1-Checkout (`useNotaComposer.ts`, `catalog-pricing.ts`)**: Menggabungkan Feed/Reels, Instastory, All In, maupun Visit ke dalam 1 nota & 1 kali checkout dengan validasi anti-tamper, anti-duplikat slot All In, serta persistensi otomatis ke `sessionStorage`.
  - ***Smart Savings Advisor* Dua Arah (`catalog-savings.ts`)**: Menyarankan beralih ke Paket All In (termasuk *split* optimal 11–15 akun) bila eceran lebih mahal, dan sebaliknya menyarankan pindah ke tarif satuan tanpa *double-charge* bila akun pilihan di All In lebih murah dibeli satuan.
- **Jaringan Media Sosial (`MediaNetworkSection.vue`, `MediaAccountSpotlight.vue`)**: Direktori **15 akun iklan resmi + 1 akun induk `@hallopedia.id`** dalam 3 wilayah (Samarinda, Balikpapan, Kaltim & Kalimantan) dengan tarif satuan transparan, pratinjau *spotlight* desktop & inline mobile, sanitasi URL `https://`, serta allowlist CDN thumbnail siap sinkronisasi API.
- **FAQ Transaksi & Footer (`FaqSection.vue`, `AppFooter.vue`)**: Filter kategori FAQ, akordeon aksesibel, dan informasi operasional PT Hallopedia.
- **Widget Mengambang Pra-Transaksi (`FloatingAssistantWidget.vue`)**:
  - **Tab AI Chatbot**: Menjawab pertanyaan katalog & FAQ berbasis data aktif dengan *starter prompts* klik-ke-input serta pintasan alih ke Admin.
  - **Tab Chat Admin**: Membawa konteks draf pesanan aktif untuk pertanyaan pra-transaksi.

### B. Autentikasi & Checkout (`/login`, `/register`, `/checkout`)
- **Proteksi Rute (`app/middleware/auth.ts`)**: Mengarahkan pengunjung yang belum masuk ke `/login?redirect=...` dan mengembalikannya ke tujuan setelah login.
- **Checkout Multi-Skema (`app/pages/checkout.vue`)**:
  - Pilihan skema pembayaran **`FULL`** (bayar 100%), **`DP`** (DP 50% sekarang + sisa 50% dilunasi di portal), dan **`INVOICE`** (pengajuan Invoice resmi B2B dengan validasi wajib Nama Perusahaan/Instansi & opsional Nomor PO).
  - Pemilihan tanggal & jam **WITA** (`WitaDateTimePicker.vue`) serta alamat lokasi + tautan Google Maps untuk layanan `VISIT_PRODUCTION`.
  - **Modal Pembayaran (`CheckoutPaymentModal.vue`)**: Pratinjau kanal `QRIS`, `VA BCA`, `VA BRI`, `VA Mandiri`, dan `GoPay / ShopeePay` dengan simulasi hasil berhasil atau *pending*.

### C. Dashboard & Workspace Pascatransaksi (`/dashboard/orders`, `/dashboard/orders/[id]`)
- **Dashboard Multi-Filter (`dashboard/orders/index.vue`, `OrderDashboardSummaryStrip.vue`)**:
  - 4 kartu ringkasan KPI (`Total Pesanan`, `Sisa Tagihan & DP`, `Brief & Terjadwal`, `Pesan Admin Baru`) dengan indikator titik aktif tunggal (`6px`).
  - Filter tab status (`SEMUA`, `PERLU BAYAR / DP`, `BRIEF & TERJADWAL`, `SELESAI TAYANG`, `DIBATALKAN`), pencarian kode/paket/brand, filter skema bayar, pengurutan, dan tombol bayar cepat (*quick-pay*).
- **Tagihan, Pelunasan DP, Invoice & Cetak Bukti (`OrderPaymentBillingCard.vue`)**:
  - Pelunasan sisa tagihan **DP 50%** tanpa memundurkan status pengerjaan (`SCHEDULED` / `PUBLISHED`) yang sudah berjalan.
  - Pratinjau siklus **Invoice B2B** (`APPROVE` → `SETTLE`), pembatalan aman 2 langkah untuk pesanan belum dibayar (`PENDING_PAYMENT` / `WAITING_INVOICE_APPROVAL`), dan tombol **`CETAK BUKTI PESANAN`** (`@media print` di `app/assets/css/main.css`).
- **Brief, Materi & Jadwal (`OrderScheduleBriefCard.vue`, `OrderMaterialsEditor.vue`, `OrderScheduleTimelineCard.vue`)**:
  - Form brief adaptif (`DIRECT_POST` vs `VISIT_PRODUCTION`) dengan *pre-fill* otomatis dari checkout, validasi tautan Google Drive `https://`, metadata berkas lokal, serta rincian jadwal WITA per akun dan tautan bukti tayang Instagram.
- **Live Chat Admin & Review Hasil Produksi Google Drive (`OrderAdminChatCard.vue`, `OrderChatDrivePreviewModal.vue`)**:
  - Riwayat pesan terikat pesanan, status *unread* & centang dua dibaca Admin (`readByAdmin`), serta panel tertutup *default* untuk fokus visual.
  - **Tautan Klik Aman (Anti-XSS, Tanpa `v-html`)**: URL `https://` dalam chat otomatis dapat diklik (`rel="noopener noreferrer"`), sementara skema tidak aman (`javascript:`, `http:`) tetap dirender sebagai teks polos.
  - **Kartu Google Drive & Modal Pratinjau Video**: Tautan `drive.google.com` dari Admin memunculkan kartu **`HASIL PRODUKSI · GOOGLE DRIVE`** dengan tombol **`TINJAU DI GOOGLE DRIVE ↗`** dan **`PUTAR PRATINJAU`** (`/file/d/<ID>/preview`), dilengkapi *quick-reply* klien untuk **ACC siap tayang** maupun **permintaan revisi**.

### D. Fondasi PWA, Notifikasi & Onboarding
- **Web App Manifest & Service Worker**: [public/manifest.webmanifest](public/manifest.webmanifest), ikon PNG (`192x192`, `512x512`, `maskable 512x512`), dan [public/sw.js](public/sw.js) (siap menerima `push` & `notificationclick` ke `/dashboard/orders*` tanpa *stale caching* bundel `/_nuxt/*`).
- **App Badging & Popover Lonceng**: Sinkronisasi otomatis angka pesan belum dibaca ke `navigator.setAppBadge` (`app/plugins/pwa.client.ts`), popover notifikasi `NotificationBell.vue`, serta `PwaPortalBanner.vue` dengan tombol **`PASANG APLIKASI →`** yang selalu tampil saat belum terpasang.
- **Onboarding 1-Kali (*Interactive Spotlight Coachmark*)**: `PwaInstallGuideModal.vue` muncul 1 kali pada kunjungan pertama (`localStorage` `'hallopedia:pwa:onboarding-seen:v1'`) dengan *frosted backdrop blur*, sorotan *spotlight* + panah SVG ke elemen target, 2 langkah ringkas (`Pasang Aplikasi` → `Notifikasi Admin`), panduan 3 platform (`iPhone/iOS`, `Android`, `Laptop`), serta slot gambar pratinjau `PWA_INSTALL_PREVIEW_IMAGE_URL` di `app/composables/usePwaStatus.ts`.

---

## 4. Jaringan Media & Katalog Harga Resmi

### 15 Akun Iklan Resmi + 1 Akun Induk (`app/data/catalog-fixtures.ts`)
- **Samarinda (8 akun)**: `@hallosamarinda` (500K/250K), `@busamsamarinda` (500K/250K), `@samarindaterkini` (500K/250K), `@samarindamedsos` (400K/200K), `@samarindaku` (400K/200K), `@busamsamarindaku` (400K/150K), `@soalsamarinda` (250K/100K), `@samarindapedia` (250K/100K)
- **Balikpapan (4 akun)**: `@balikpapanmedsos` (250K/250K), `@infobalikpapanku` (350K/350K), `@soalbalikpapan` (100K/100K), `@hallobalikpapanku` (100K/100K)
- **Kaltim & Kalimantan (3 akun jual + 1 akun induk)**: `@kaltimku` (500K/200K), `@hallokaltim` (250K/100K), `@hallokalimantan` (350K/150K), serta `@hallopedia.id` (`isSellable: false` — akun induk & bonus *mirroring* TikTok Paket Visit, siap aktif otomatis saat diberi harga resmi)

### 6 Paket Resmi (`app/data/catalog-fixtures.ts` — Mendukung Penuh · DP 50% · Invoice)

| SKU | Nama Paket | Format / Layanan | Strategi Harga | Harga Resmi |
| :--- | :--- | :--- | :--- | ---: |
| `HLP-AIF-01` | Paket Hemat All In 1 — Feed / Reels (3 Akun) | `FEED_REELS` (`DIRECT_POST`) | `PICK_N_BUNDLE` (Bebas Pilih) | Rp 1.000.000 |
| `HLP-AIF-02` | Paket Hemat All In 2 — Feed / Reels (5 Akun) | `FEED_REELS` (`DIRECT_POST`) | `PICK_N_BUNDLE` (Bebas Pilih) | Rp 1.500.000 |
| `HLP-AIF-03` | Paket Hemat All In 3 — Feed / Reels (10 Akun) | `FEED_REELS` (`DIRECT_POST`) | `PICK_N_BUNDLE` (Bebas Pilih) | Rp 2.500.000 |
| `HLP-AIS-01` | Paket Hemat All In 1 — Instastory (5 Akun) | `INSTASTORY` (`DIRECT_POST`) | `PICK_N_BUNDLE` (Bebas Pilih) | Rp 700.000 |
| `HLP-AIS-02` | Paket Hemat All In 2 — Instastory (10 Akun) | `INSTASTORY` (`DIRECT_POST`) | `PICK_N_BUNDLE` (Bebas Pilih) | Rp 1.000.000 |
| `HLP-VS-01` | Paket Visit + Pembuatan Konten Video with Talent / Model (5 Akun + Mirroring TikTok `@hallopedia.id`) | `VISIT_BUNDLE` (`VISIT_PRODUCTION`) | `FIXED_PACKAGE` | Rp 2.500.000 |

---

## 5. Tech Stack & Standar Arsitektur

| Lapisan | Teknologi / Standar (Sesuai `package.json` & `nuxt.config.ts`) |
| :--- | :--- |
| **Framework & Runtime** | Nuxt `^4.6.3` (`compatibilityDate: '2025-07-15'`), Vue `^3.5.44`, Vue Router `^5.4.0` |
| **Styling & Design System** | Tailwind CSS (`@nuxtjs/tailwindcss ^6.14.0`), Palet Editorial Ketat (`#0b0b0b`, `#141414`, `#ffffff`, `#f6f5f2`, `#ed3541`) |
| **Animasi & Smooth Scroll** | GSAP `^3.15.0` (`ScrollTrigger` + `prefers-reduced-motion` guard) & Lenis `^1.3.27` |
| **Type Safety** | TypeScript `^6.0.3` & `vue-tsc ^3.3.14` (Discriminated Unions untuk state & spesifikasi layanan/pembayaran) |
| **Modularitas Kode** | Seluruh **68 file di `app/`** dijaga `<= 400` baris (diuji otomatis pada `npm run test:catalog`) |
| **Keamanan & Aksesibilitas** | Zero `v-html` pada input/chat, sanitasi URL `https://` & allowlist CDN Instagram/Supabase, `useModalAccessibility` (Lenis lock, focus trap `Tab`, `Escape`, focus restore), target sentuh mobile `>= 44px` |

---

## 6. Struktur Direktori Repositori

```text
hallopedia/
├── app/
│   ├── app.vue                        # Root aplikasi Nuxt
│   ├── assets/css/main.css            # Token utilitas editorial, scrollbar, & aturan @media print
│   ├── layouts/default.vue            # Layout utama (<main>, ScrollRail, FloatingWidget, PwaInstallGuideModal)
│   ├── middleware/auth.ts             # Proteksi rute portal & checkout
│   ├── plugins/
│   │   ├── lenis.client.ts            # Inisialisasi smooth scroll Lenis
│   │   └── pwa.client.ts              # Hidrasi auth/order, registrasi SW, App Badge, & trigger onboarding 1-kali
│   ├── pages/
│   │   ├── index.vue                  # Homepage transaksional (Hero, Katalog, Media Network, FAQ, Footer)
│   │   ├── login.vue                  # Masuk akun pelanggan + pintasan akun demo
│   │   ├── register.vue               # Pendaftaran akun pelanggan
│   │   ├── checkout.vue               # Ringkasan paket, jadwal WITA, skema Full/DP/Invoice, & bayar
│   │   └── dashboard/orders/
│   │       ├── index.vue              # Dashboard riwayat pesanan multi-filter & quick-pay
│   │       └── [id].vue               # Workspace detail pesanan (Tagihan, Brief, Jadwal, Live Chat Admin)
│   ├── components/
│   │   ├── hero/                      # HeroSection, HeroNavbar, HeroHeadline, HeroGallery
│   │   ├── sections/                  # CatalogSection, MediaNetworkSection, FaqSection, AppFooter (+ submodul)
│   │   ├── checkout/                  # CheckoutOrderSummary, CheckoutScheduleSection, CheckoutPaymentModal, dll.
│   │   ├── portal/                    # DashboardStrip, BillingCard, Brief/Materials, Timeline, LiveChat, DriveModal, PWA
│   │   ├── ui/                        # FloatingAssistantWidget, AssistantAdminTab, EditorialScrollRail
│   │   └── archived/                  # Komponen lama yang diarsipkan (AboutHallopediaSection, MediaShowcaseSection)
│   ├── composables/                   # useCatalogData, useNotaComposer, useOrderDraft, useCustomerAuth,
│   │                                  # useOrderPortal, usePwaStatus, useModalAccessibility, useAssistantWidget, dll.
│   └── data/                          # Kontrak tipe, kalkulasi nota/savings, parser chat/Drive, & fixtures resmi
│       ├── catalog.ts, catalog-fixtures.ts, catalog-pricing.ts & catalog-savings.ts
│       ├── order-types.ts, order-expiry.ts & orders.ts
│       ├── order-workspace.ts & order-dashboard.ts
│       ├── order-chat-preview.ts
│       └── assistant-widget.ts & homepage-faq.ts
├── public/
│   ├── manifest.webmanifest           # Web App Manifest PWA (display: standalone, theme_color: #0b0b0b)
│   ├── sw.js                          # Push-ready Service Worker shell
│   ├── icons/                         # icon-192.png, icon-512.png, icon-maskable-512.png
│   └── images/                        # Aset visual Hero & logo kanal media Hallopedia
├── scripts/
│   ├── verify-catalog-pricing.mjs     # Uji kalkulasi harga, template drift, sanitasi URL, anti-jargon, & batas <=400 baris
│   └── verify-user-portal.mjs         # Uji alur 2A, 2B, 2B.1, 2C, 2C.3 & 2C.5 (checkout, DP, invoice, chat, Drive, PWA)
├── nuxt.config.ts
└── package.json
```

---

## 7. Peta Rute Aplikasi

| Rute | Proteksi | Fungsi Utama |
| :--- | :---: | :--- |
| `/` | Publik | Halaman utama transaksional: Hero, Katalog Resmi 3-Tab & Nota Multi-Item (15 Akun), Direktori Media, FAQ, & Widget AI/Admin |
| `/login` | Publik | Masuk akun pelanggan (mendukung `?redirect=...` dan tombol masuk cepat akun demo) |
| `/register` | Publik | Pendaftaran akun pelanggan baru (Nama, Email, WhatsApp Indonesia, Nama Brand) |
| `/checkout` | `auth` | Konfirmasi komposisi akun, jadwal WITA / lokasi Visit, pilihan skema `FULL · DP · INVOICE`, & pratinjau pembayaran |
| `/dashboard/orders` | `auth` | Dashboard ringkasan KPI, filter multi-tab/skema/pencarian, *quick-pay* sisa DP, & banner PWA |
| `/dashboard/orders/[id]` | `auth` | Detail pesanan: Tagihan/DP/Invoice/Cetak Bukti, Form Brief & Google Drive, Timeline Jadwal, & Live Chat Admin |

---

## 8. Instalasi, Menjalankan Lokal & Pengujian

### Prasyarat
- **Node.js** versi LTS terbaru (disarankan Node.js `>= 20`) dan **npm**.

### Menjalankan Secara Lokal

```bash
# 1. Instalasi dependensi
npm install

# 2. Jalankan server pengembangan (http://localhost:3000)
npm run dev

# 3. Bangun bundle produksi (Nitro node-server)
npm run build

# 4. Pratinjau hasil build produksi secara lokal
npm run preview
```

### Pengujian Otomatis & Validasi TypeScript

```bash
# Uji integritas katalog, kalkulasi harga, sanitasi URL, & batas <= 400 baris seluruh file app/
npm run test:catalog

# Uji alur portal pelanggan (Checkout, DP 50%, Invoice, Brief, Live Chat, Link Drive, & PWA)
npm run test:portal

# Jalankan seluruh rangkaian pengujian sekaligus
npm run test:all

# Pemeriksaan tipe TypeScript / Vue SFC (vue-tsc)
npm run typecheck
```

### Panduan Singkat Mencoba Fitur Utama
1. **Alur Pemesanan**: Pilih Paket All In, Tarif Satuan (Feed/Reels & Instastory), atau Visit di `/#katalog` → tinjau Nota Multi-Item (dan rekomendasi *Smart Savings* bila muncul) → lanjut ke `/checkout` (gunakan tombol akun uji di `/login` jika belum punya akun) → pilih skema **Penuh**, **DP 50%**, atau **Invoice**.
2. **Alur Pascatransaksi & Review Hasil Video**: Buka salah satu pesanan di `/dashboard/orders/[id]` → isi Brief & tautan Google Drive → buka **Live Chat Admin** → buka panel lipat **`PRATINJAU TANGGAPAN ADMIN (UJI ALUR)`** → klik **`KIRIM CONTOH LINK DRIVE HASIL`** untuk melihat kartu tautan Google Drive, modal **`PUTAR PRATINJAU`**, dan *quick-reply* **ACC / Revisi**.
3. **Pengujian PWA & Notifikasi**:
   - **Laptop (Chrome / Edge)**: Langsung dapat diuji di `http://localhost:3000/dashboard/orders` (klik **`PASANG APLIKASI →`** dan **`AKTIFKAN NOTIFIKASI BROWSER`** → **`KIRIM PRATINJAU NOTIFIKASI`**).
   - **iPhone / iPad (iOS 16.4+)**: Memerlukan URL **HTTPS** (mis. via Cloudflare Tunnel atau preview deploy HTTPS), buka di **Safari** → ketuk **Share** → **Tambah ke Layar Utama (Add to Home Screen)**, lalu buka dari ikon Layar Utama untuk mengaktifkan notifikasi iOS.
