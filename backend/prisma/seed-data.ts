import type {
  ContentFormat,
  MediaPlatform,
  PackagePricingStrategy,
  PaymentScheme,
  Prisma,
  ServiceType,
} from '@prisma/client'

export interface OfficialMediaAccountSeed {
  slug: string
  name: string
  handle: string
  platform: MediaPlatform
  profileUrl: string
  regionCode: string
  regionLabel: string
  monogram: string
  logoPath?: string
  isActive: boolean
  isSellable: boolean
  brandNote?: string
  feedReelsPriceIdr: string | null
  instastoryPriceIdr: string | null
  sortOrder: number
}

export interface OfficialPackageSeed {
  slug: string
  sku: string
  badgeLabel: string
  name: string
  tagline: string
  pricingStrategy: PackagePricingStrategy
  serviceType: ServiceType
  contentFormat: ContentFormat
  regionalScope: string
  regionalLabel: string
  includedAccountSlugs: readonly string[]
  requiredAccountCount: number
  allowCustomAccounts: boolean
  priceIdr: string
  priceNote: string
  reachHeadline?: string
  bonusMirroringNote?: string
  deliverables: readonly string[]
  spec: Prisma.InputJsonValue
  allowedPaymentSchemes: PaymentScheme[]
  featured: boolean
  sortOrder: number
}

export interface OfficialChatbotFaqSeed {
  slug: string
  category: string
  question: string
  answer: string
  isStarterPrompt: boolean
  starterLabel?: string
  sortOrder: number
}

export const OFFICIAL_MEDIA_ACCOUNTS: readonly OfficialMediaAccountSeed[] = [
  // Regional Samarinda (8 Akun)
  {
    slug: 'hallosamarinda',
    name: 'Hallosamarinda',
    handle: '@hallosamarinda',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/hallosamarinda/',
    regionCode: 'SAMARINDA',
    regionLabel: 'Samarinda',
    monogram: 'HS',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '500000.00',
    instastoryPriceIdr: '250000.00',
    sortOrder: 1,
  },
  {
    slug: 'busamsamarinda',
    name: 'Busamsamarinda',
    handle: '@busamsamarinda',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/busamsamarinda/',
    regionCode: 'SAMARINDA',
    regionLabel: 'Samarinda',
    monogram: 'BS',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '500000.00',
    instastoryPriceIdr: '250000.00',
    sortOrder: 2,
  },
  {
    slug: 'samarindaterkini',
    name: 'Samarindaterkini',
    handle: '@samarindaterkini',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/samarindaterkini/',
    regionCode: 'SAMARINDA',
    regionLabel: 'Samarinda',
    monogram: 'ST',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '500000.00',
    instastoryPriceIdr: '250000.00',
    sortOrder: 3,
  },
  {
    slug: 'samarindamedsos',
    name: 'Samarindamedsos',
    handle: '@samarindamedsos',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/samarindamedsos/',
    regionCode: 'SAMARINDA',
    regionLabel: 'Samarinda',
    monogram: 'SM',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '400000.00',
    instastoryPriceIdr: '200000.00',
    sortOrder: 4,
  },
  {
    slug: 'samarindaku',
    name: 'Samarindaku',
    handle: '@samarindaku',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/samarindaku/',
    regionCode: 'SAMARINDA',
    regionLabel: 'Samarinda',
    monogram: 'SK',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '400000.00',
    instastoryPriceIdr: '200000.00',
    sortOrder: 5,
  },
  {
    slug: 'busamsamarindaku',
    name: 'BusamSamarindaku',
    handle: '@busamsamarindaku',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/busamsamarindaku/',
    regionCode: 'SAMARINDA',
    regionLabel: 'Samarinda',
    monogram: 'BK',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '400000.00',
    instastoryPriceIdr: '150000.00',
    sortOrder: 6,
  },
  {
    slug: 'soalsamarinda',
    name: 'SoalSamarinda',
    handle: '@soalsamarinda',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/soalsamarinda/',
    regionCode: 'SAMARINDA',
    regionLabel: 'Samarinda',
    monogram: 'SS',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '250000.00',
    instastoryPriceIdr: '100000.00',
    sortOrder: 7,
  },
  {
    slug: 'samarindapedia',
    name: 'SamarindaPedia',
    handle: '@samarindapedia',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/samarindapedia/',
    regionCode: 'SAMARINDA',
    regionLabel: 'Samarinda',
    monogram: 'SP',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '250000.00',
    instastoryPriceIdr: '100000.00',
    sortOrder: 8,
  },

  // Regional Balikpapan (4 Akun)
  {
    slug: 'balikpapanmedsos',
    name: 'BalikpapanMedsos',
    handle: '@balikpapanmedsos',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/balikpapanmedsos/',
    regionCode: 'BALIKPAPAN',
    regionLabel: 'Balikpapan',
    monogram: 'BM',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '250000.00',
    instastoryPriceIdr: '250000.00',
    sortOrder: 9,
  },
  {
    slug: 'infobalikpapanku',
    name: 'InfoBalikpapanKu',
    handle: '@infobalikpapanku',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/infobalikpapanku/',
    regionCode: 'BALIKPAPAN',
    regionLabel: 'Balikpapan',
    monogram: 'IB',
    logoPath: '/images/infobalikpapanku.jpeg',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '350000.00',
    instastoryPriceIdr: '350000.00',
    sortOrder: 10,
  },
  {
    slug: 'soalbalikpapan',
    name: 'SoalBalikpapan',
    handle: '@soalbalikpapan',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/soalbalikpapan/',
    regionCode: 'BALIKPAPAN',
    regionLabel: 'Balikpapan',
    monogram: 'SB',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '100000.00',
    instastoryPriceIdr: '100000.00',
    sortOrder: 11,
  },
  {
    slug: 'hallobalikpapan',
    name: 'HalloBalikpapanKu',
    handle: '@hallobalikpapanku',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/hallobalikpapanku/',
    regionCode: 'BALIKPAPAN',
    regionLabel: 'Balikpapan',
    monogram: 'HB',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '100000.00',
    instastoryPriceIdr: '100000.00',
    sortOrder: 12,
  },

  // Regional Kaltim & Kalimantan (3 Akun Sellable + 1 Brand Hub Siap Aktif)
  {
    slug: 'kaltimku',
    name: 'Kaltimku',
    handle: '@kaltimku',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/kaltimku/',
    regionCode: 'KALTIM_KALIMANTAN',
    regionLabel: 'Kaltim & Kalimantan',
    monogram: 'KT',
    logoPath: '/images/kaltimku.jpg',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '500000.00',
    instastoryPriceIdr: '200000.00',
    sortOrder: 13,
  },
  {
    slug: 'hallokaltim',
    name: 'HalloKaltim',
    handle: '@hallokaltim',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/hallokaltim/',
    regionCode: 'KALTIM_KALIMANTAN',
    regionLabel: 'Kaltim & Kalimantan',
    monogram: 'HT',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '250000.00',
    instastoryPriceIdr: '100000.00',
    sortOrder: 14,
  },
  {
    slug: 'hallokalimantan',
    name: 'HalloKalimantan',
    handle: '@hallokalimantan',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/hallokalimantan/',
    regionCode: 'KALTIM_KALIMANTAN',
    regionLabel: 'Kaltim & Kalimantan',
    monogram: 'HK',
    logoPath: '/images/hallokalimantan.jpg',
    isActive: true,
    isSellable: true,
    feedReelsPriceIdr: '350000.00',
    instastoryPriceIdr: '150000.00',
    sortOrder: 15,
  },
  {
    slug: 'hallopedia',
    name: 'Hallopedia',
    handle: '@hallopedia.id',
    platform: 'INSTAGRAM',
    profileUrl: 'https://www.instagram.com/hallopedia.id/',
    regionCode: 'KALTIM_KALIMANTAN',
    regionLabel: 'Kaltim & Kalimantan',
    monogram: 'HP',
    logoPath: '/images/hallopedia.jpeg',
    isActive: true,
    isSellable: false,
    brandNote:
      'Akun induk jaringan & kanal mirroring TikTok Paket Visit (siap masuk daftar jual saat tarif resmi ditetapkan).',
    feedReelsPriceIdr: null,
    instastoryPriceIdr: null,
    sortOrder: 16,
  },
] as const

export const OFFICIAL_PACKAGES: readonly OfficialPackageSeed[] = [
  {
    slug: 'pkg-allin-feed-3',
    sku: 'HLP-AIF-01',
    badgeLabel: 'ALL IN 01 · FEED / REELS',
    name: 'Paket Hemat All In 1 — Feed / Reels (3 Akun)',
    tagline:
      '1x publikasi Feed atau Reels pada 3 akun bebas pilih dari jaringan Samarinda, Balikpapan, maupun Kaltim & Kalimantan.',
    pricingStrategy: 'PICK_N_BUNDLE',
    serviceType: 'DIRECT_POST',
    contentFormat: 'FEED_REELS',
    regionalScope: 'ALL_REGIONS',
    regionalLabel: 'Bebas Pilih 3 Akun',
    includedAccountSlugs: ['hallosamarinda', 'busamsamarinda', 'samarindaterkini'],
    requiredAccountCount: 3,
    allowCustomAccounts: true,
    priceIdr: '1000000.00',
    priceNote: 'Harga bundel tetap untuk 3 akun pilihan (Collab atau Post Sendiri)',
    deliverables: [
      '1x Posting Feed atau Reels di 3 akun bebas pilih',
      'Bebas pilih gaya tayang: Collab atau Post Sendiri',
      'Penjadwalan jam tayang prime-time WITA bersama Admin',
    ],
    spec: { serviceType: 'DIRECT_POST', postFormats: ['FEED', 'REELS'], includesRevision: true },
    allowedPaymentSchemes: ['FULL', 'DP', 'INVOICE'],
    featured: false,
    sortOrder: 1,
  },
  {
    slug: 'pkg-allin-feed-5',
    sku: 'HLP-AIF-02',
    badgeLabel: 'ALL IN 02 · FEED / REELS',
    name: 'Paket Hemat All In 2 — Feed / Reels (5 Akun)',
    tagline:
      'Pilihan terpopuler: 1x publikasi Feed atau Reels di 5 akun bebas pilih dengan penghematan hingga Rp 1.000.000 dibanding tarif satuan.',
    pricingStrategy: 'PICK_N_BUNDLE',
    serviceType: 'DIRECT_POST',
    contentFormat: 'FEED_REELS',
    regionalScope: 'ALL_REGIONS',
    regionalLabel: 'Bebas Pilih 5 Akun',
    includedAccountSlugs: [
      'hallosamarinda',
      'busamsamarinda',
      'samarindaterkini',
      'samarindamedsos',
      'kaltimku',
    ],
    requiredAccountCount: 5,
    allowCustomAccounts: true,
    priceIdr: '1500000.00',
    priceNote: 'Harga bundel tetap untuk 5 akun pilihan (Collab atau Post Sendiri)',
    deliverables: [
      '1x Posting Feed atau Reels di 5 akun bebas pilih',
      'Bebas pilih gaya tayang: Collab (maks. 5 akun) atau Post Sendiri',
      'Konsultasi caption, tagar daerah & laporan tautan tayang',
    ],
    spec: { serviceType: 'DIRECT_POST', postFormats: ['FEED', 'REELS'], includesRevision: true },
    allowedPaymentSchemes: ['FULL', 'DP', 'INVOICE'],
    featured: true,
    sortOrder: 2,
  },
  {
    slug: 'pkg-allin-feed-10',
    sku: 'HLP-AIF-03',
    badgeLabel: 'ALL IN 03 · FEED / REELS',
    name: 'Paket Hemat All In 3 — Feed / Reels (10 Akun)',
    tagline:
      'Eksposur masif 1x publikasi Feed atau Reels di 10 akun bebas pilih lintas kota Samarinda, Balikpapan, dan Kalimantan.',
    pricingStrategy: 'PICK_N_BUNDLE',
    serviceType: 'DIRECT_POST',
    contentFormat: 'FEED_REELS',
    regionalScope: 'ALL_REGIONS',
    regionalLabel: 'Bebas Pilih 10 Akun',
    includedAccountSlugs: [
      'hallosamarinda',
      'busamsamarinda',
      'samarindaterkini',
      'samarindamedsos',
      'samarindaku',
      'busamsamarindaku',
      'balikpapanmedsos',
      'infobalikpapanku',
      'kaltimku',
      'hallokalimantan',
    ],
    requiredAccountCount: 10,
    allowCustomAccounts: true,
    priceIdr: '2500000.00',
    priceNote: 'Harga bundel tetap untuk 10 akun pilihan (Post Sendiri atau 2 klaster Collab)',
    deliverables: [
      '1x Posting Feed atau Reels di 10 akun bebas pilih',
      'Fleksibel Post Sendiri atau dibagi 2 klaster Collab (5 akun/post IG)',
      'Rekap laporan tautan tayang seluruh 10 akun dari Admin',
    ],
    spec: { serviceType: 'DIRECT_POST', postFormats: ['FEED', 'REELS'], includesRevision: true },
    allowedPaymentSchemes: ['FULL', 'DP', 'INVOICE'],
    featured: false,
    sortOrder: 3,
  },
  {
    slug: 'pkg-allin-story-5',
    sku: 'HLP-AIS-01',
    badgeLabel: 'ALL IN 01 · INSTASTORY',
    name: 'Paket Hemat All In 1 — Instastory (5 Akun)',
    tagline:
      '1x penayangan Instastory 24 jam di 5 akun bebas pilih untuk dorongan trafik tautan, promo kilat, maupun pengumuman acara.',
    pricingStrategy: 'PICK_N_BUNDLE',
    serviceType: 'DIRECT_POST',
    contentFormat: 'INSTASTORY',
    regionalScope: 'ALL_REGIONS',
    regionalLabel: 'Bebas Pilih 5 Akun',
    includedAccountSlugs: [
      'hallosamarinda',
      'busamsamarinda',
      'samarindaterkini',
      'infobalikpapanku',
      'kaltimku',
    ],
    requiredAccountCount: 5,
    allowCustomAccounts: true,
    priceIdr: '700000.00',
    priceNote: 'Harga bundel tetap Instastory untuk 5 akun pilihan',
    deliverables: [
      '1x Posting Instastory 24 jam di 5 akun bebas pilih',
      'Mendukung stiker tautan CTA / WhatsApp / halaman promo',
      'Penjadwalan jam tayang terkoordinasi bersama Admin',
    ],
    spec: { serviceType: 'DIRECT_POST', postFormats: ['STORY'], includesRevision: true },
    allowedPaymentSchemes: ['FULL', 'DP', 'INVOICE'],
    featured: false,
    sortOrder: 4,
  },
  {
    slug: 'pkg-allin-story-10',
    sku: 'HLP-AIS-02',
    badgeLabel: 'ALL IN 02 · INSTASTORY',
    name: 'Paket Hemat All In 2 — Instastory (10 Akun)',
    tagline:
      '1x penayangan Instastory serentak di 10 akun bebas pilih se-Kaltim & Kalimantan dengan tarif bundel jauh lebih efisien.',
    pricingStrategy: 'PICK_N_BUNDLE',
    serviceType: 'DIRECT_POST',
    contentFormat: 'INSTASTORY',
    regionalScope: 'ALL_REGIONS',
    regionalLabel: 'Bebas Pilih 10 Akun',
    includedAccountSlugs: [
      'hallosamarinda',
      'busamsamarinda',
      'samarindaterkini',
      'samarindamedsos',
      'samarindaku',
      'busamsamarindaku',
      'balikpapanmedsos',
      'infobalikpapanku',
      'kaltimku',
      'hallokalimantan',
    ],
    requiredAccountCount: 10,
    allowCustomAccounts: true,
    priceIdr: '1000000.00',
    priceNote: 'Harga bundel tetap Instastory untuk 10 akun pilihan',
    deliverables: [
      '1x Posting Instastory 24 jam di 10 akun bebas pilih',
      'Mendukung stiker tautan aktif & mention akun brand',
      'Rekap bukti penayangan lengkap dari Admin',
    ],
    spec: { serviceType: 'DIRECT_POST', postFormats: ['STORY'], includesRevision: true },
    allowedPaymentSchemes: ['FULL', 'DP', 'INVOICE'],
    featured: false,
    sortOrder: 5,
  },
  {
    slug: 'pkg-visit-talent-5',
    sku: 'HLP-VS-01',
    badgeLabel: 'VISIT + TALENT / MODEL',
    name: 'Paket Visit + Pembuatan Konten Video with Talent / Model',
    tagline:
      'Produksi video lapangan bersama tim kreatif & Talent/Model Hallopedia, tayang Instagram Reels & Instastory di 5 akun utama.',
    pricingStrategy: 'FIXED_PACKAGE',
    serviceType: 'VISIT_PRODUCTION',
    contentFormat: 'VISIT_BUNDLE',
    regionalScope: 'SAMARINDA',
    regionalLabel: '5 Akun Utama · 1,3jt++ Followers',
    includedAccountSlugs: [
      'hallosamarinda',
      'busamsamarinda',
      'samarindaterkini',
      'samarindaku',
      'kaltimku',
    ],
    requiredAccountCount: 5,
    allowCustomAccounts: false,
    priceIdr: '2500000.00',
    priceNote: 'Sudah termasuk kunjungan produksi, Talent/Model, editing & distribusi 5 akun',
    reachHeadline: 'Total 1,3jt++ Followers (5 Akun Utama)',
    bonusMirroringNote: 'Mirroring ke TikTok @hallopedia.id',
    deliverables: [
      'Kunjungan tim produksi + Talent / Model ke lokasi usaha',
      'Pengambilan video, arahan skrip & penyuntingan Reels profesional',
      'Tayang Instagram Reels & Instastory di 5 akun utama (1,3jt++ Followers)',
      'Bonus Mirroring video ke TikTok @hallopedia.id',
    ],
    spec: {
      serviceType: 'VISIT_PRODUCTION',
      postFormats: ['REELS', 'STORY'],
      visitDurationHours: 3,
      includesScriptAndEditing: true,
    },
    allowedPaymentSchemes: ['FULL', 'DP', 'INVOICE'],
    featured: true,
    sortOrder: 6,
  },
] as const

export const OFFICIAL_CHATBOT_FAQS: readonly OfficialChatbotFaqSeed[] = [
  {
    slug: 'chip-allin',
    category: 'CATALOG',
    starterLabel: 'Paket All In & Satuan',
    question: 'Berapa harga Paket Hemat All In Feed/Reels, Instastory, dan tarif satuan 15 akun?',
    answer:
      'Tarif satuan 15 akun mulai Rp100.000 hingga Rp500.000 per akun. Paket Hemat All In Feed/Reels tersedia untuk 3 akun (Rp1.000.000), 5 akun (Rp1.500.000), dan 10 akun (Rp2.500.000). Paket Hemat All In Instastory tersedia untuk 5 akun (Rp700.000) dan 10 akun (Rp1.000.000).',
    isStarterPrompt: true,
    sortOrder: 1,
  },
  {
    slug: 'faq-visit-included',
    category: 'SCHEDULE',
    starterLabel: 'Paket Visit + Talent',
    question: 'Apa saja yang termasuk dalam Paket Visit + Talent Rp 2.500.000?',
    answer:
      'Tim produksi PT Hallopedia bersama Talent/Model datang ke lokasi untuk pengambilan video dan penyuntingan konten, kemudian ditayangkan Instagram Reels & Instastory di 5 akun utama (@hallosamarinda, @busamsamarinda, @samarindaterkini, @samarindaku, @kaltimku — total 1,3jt++ followers) plus bonus mirroring ke TikTok @hallopedia.id.',
    isStarterPrompt: true,
    sortOrder: 2,
  },
  {
    slug: 'faq-dp-invoice',
    category: 'PAYMENT',
    starterLabel: 'Syarat DP & Invoice',
    question: 'Kapan bisa memakai pembayaran Penuh, DP 50%, dan Invoice?',
    answer:
      'Pembayaran Penuh (100%), DP 50% melalui Midtrans, maupun pengajuan Invoice resmi atas nama instansi berlaku untuk seluruh paket — baik Tarif Satuan, Paket Hemat All In, maupun Paket Visit + Talent.',
    isStarterPrompt: true,
    sortOrder: 3,
  },
  {
    slug: 'chip-region',
    category: 'CATALOG',
    starterLabel: 'Daftar 15 Akun Daerah',
    question: 'Akun media apa saja yang tersedia di Samarinda, Balikpapan, dan Kaltim?',
    answer:
      'Tersedia 15 akun siap dipesan: 8 akun Samarinda (@hallosamarinda, @busamsamarinda, @samarindaterkini, @samarindamedsos, @samarindaku, @busamsamarindaku, @soalsamarinda, @samarindapedia), 4 akun Balikpapan (@balikpapanmedsos, @infobalikpapanku, @soalbalikpapan, @hallobalikpapanku), dan 3 akun Kaltim & Kalimantan (@kaltimku, @hallokaltim, @hallokalimantan), plus akun induk @hallopedia.id untuk mirroring TikTok Paket Visit.',
    isStarterPrompt: true,
    sortOrder: 4,
  },
  {
    slug: 'faq-price-safety',
    category: 'PAYMENT',
    question: 'Bisakah saya gabungkan Feed/Reels dan Instastory dalam 1 kali checkout?',
    answer:
      'Bisa. Anda cukup mengklik tombol Feed/Reels dan Instastory pada akun yang diinginkan (atau gabungkan dengan Paket All In / Visit). Seluruh baris layanan otomatis masuk ke 1 nota, 1 pembayaran, dan sistem memberi tahu otomatis jika Paket All In lebih hemat dibanding tarif satuan.',
    isStarterPrompt: false,
    sortOrder: 5,
  },
  {
    slug: 'faq-material-format',
    category: 'MATERIAL',
    question: 'Format materi apa yang harus disiapkan untuk Publikasi Langsung?',
    answer:
      'Siapkan file gambar/video resolusi bersih (rasio 9:16 untuk Reels/Instastory atau 4:5 untuk Feed), caption lengkap, akun yang ingin di-mention, lalu unggah langsung atau kirim tautan Google Drive di formulir brief pascatransaksi.',
    isStarterPrompt: false,
    sortOrder: 6,
  },
  {
    slug: 'faq-revision-scope',
    category: 'MATERIAL',
    question: 'Bagaimana alur koordinasi jika ada perbaikan caption atau revisi edit Visit?',
    answer:
      'Setelah pembayaran terkonfirmasi, komunikasi langsung ditangani Admin manusia melalui Live Chat web yang terikat pada pesanan Anda—bukan oleh chatbot—sehingga permintaan penyesuaian caption maupun pratinjau Google Drive hasil editing tercatat rapi.',
    isStarterPrompt: false,
    sortOrder: 7,
  },
  {
    slug: 'faq-schedule-tracking',
    category: 'SCHEDULE',
    question: 'Bagaimana saya tahu kapan iklan tayang atau ada balasan dari Admin?',
    answer:
      'Jadwal tayang per format (Feed/Reels, Instastory, atau Visit) dan status kunjungan ditampilkan per pesanan. Sistem juga mendukung notifikasi web (PWA Push Notification) serta penanda pesan belum dibaca saat Admin mengirim pembaruan.',
    isStarterPrompt: false,
    sortOrder: 8,
  },
  {
    slug: 'faq-ai-vs-admin',
    category: 'MATERIAL',
    question: 'Apa bedanya AI Chatbot dan Live Chat Admin di Hallopedia?',
    answer:
      'AI Chatbot membantu konsultasi pra-transaksi seputar tarif 15 akun, Paket All In, Visit, dan syarat bayar sebelum Anda memesan. Setelah transaksi berjalan, seluruh koordinasi brief, file Google Drive, dan jadwal ditangani langsung oleh Admin manusia.',
    isStarterPrompt: false,
    sortOrder: 9,
  },
] as const

