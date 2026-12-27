export type FaqCategory = 'ALL' | 'PAYMENT' | 'MATERIAL' | 'SCHEDULE'

export interface TransactionFaqItem {
  id: string
  category: Exclude<FaqCategory, 'ALL'>
  categoryLabel: string
  question: string
  answer: string
}

export interface FooterNavItem {
  number: string
  label: string
  target: `#${string}`
}

export const FAQ_CATEGORY_TABS: readonly { value: FaqCategory; label: string }[] = [
  { value: 'ALL', label: 'Semua Topik' },
  { value: 'PAYMENT', label: 'Pembayaran & DP' },
  { value: 'MATERIAL', label: 'Materi & Revisi' },
  { value: 'SCHEDULE', label: 'Jadwal & Visit' },
]

export const TRANSACTION_FAQ_ITEMS: readonly TransactionFaqItem[] = [
  {
    id: 'faq-dp-invoice',
    category: 'PAYMENT',
    categoryLabel: 'PEMBAYARAN',
    question: 'Kapan bisa memakai pembayaran Penuh, DP 50%, dan Invoice?',
    answer: 'Pembayaran Penuh (100%), DP 50% melalui Midtrans, maupun pengajuan Invoice resmi atas nama instansi berlaku untuk seluruh paket — baik Tarif Satuan, Paket Hemat All In, maupun Paket Visit + Talent.',
  },
  {
    id: 'faq-price-safety',
    category: 'PAYMENT',
    categoryLabel: 'PEMBAYARAN',
    question: 'Bisakah saya gabungkan Feed/Reels dan Instastory dalam 1 kali checkout?',
    answer: 'Bisa. Anda cukup mengklik tombol Feed/Reels dan Instastory pada akun yang diinginkan (atau gabungkan dengan Paket All In / Visit). Seluruh baris layanan otomatis masuk ke 1 nota, 1 pembayaran, dan sistem memberi tahu otomatis jika Paket All In lebih hemat dibanding tarif satuan.',
  },
  {
    id: 'faq-material-format',
    category: 'MATERIAL',
    categoryLabel: 'MATERI',
    question: 'Format materi apa yang harus disiapkan untuk Publikasi Langsung?',
    answer: 'Siapkan file gambar/video resolusi bersih (rasio 9:16 untuk Reels/Instastory atau 4:5 untuk Feed), caption lengkap, akun yang ingin di-mention, lalu unggah langsung atau kirim tautan Google Drive di formulir brief pascatransaksi.',
  },
  {
    id: 'faq-revision-scope',
    category: 'MATERIAL',
    categoryLabel: 'REVISI',
    question: 'Bagaimana alur koordinasi jika ada perbaikan caption atau revisi edit Visit?',
    answer: 'Setelah pembayaran terkonfirmasi, komunikasi langsung ditangani Admin manusia melalui Live Chat web yang terikat pada pesanan Anda—bukan oleh chatbot—sehingga permintaan penyesuaian caption maupun pratinjau Google Drive hasil editing tercatat rapi.',
  },
  {
    id: 'faq-visit-included',
    category: 'SCHEDULE',
    categoryLabel: 'VISIT PRODUKSI',
    question: 'Apa saja yang termasuk dalam Paket Visit + Talent Rp 2.500.000?',
    answer: 'Tim produksi PT Hallopedia bersama Talent/Model datang ke lokasi untuk pengambilan video dan penyuntingan konten, kemudian ditayangkan Instagram Reels & Instastory di 5 akun utama (@hallosamarinda, @busamsamarinda, @samarindaterkini, @samarindaku, @kaltimku — total 1,3jt++ followers) plus bonus mirroring ke TikTok @hallopedia.id.',
  },
  {
    id: 'faq-schedule-tracking',
    category: 'SCHEDULE',
    categoryLabel: 'JADWAL',
    question: 'Bagaimana saya tahu kapan iklan tayang atau ada balasan dari Admin?',
    answer: 'Jadwal tayang per format (Feed/Reels, Instastory, atau Visit) dan status kunjungan ditampilkan per pesanan. Sistem juga mendukung notifikasi web (PWA Push Notification) serta penanda pesan belum dibaca saat Admin mengirim pembaruan.',
  },
  {
    id: 'faq-ai-vs-admin',
    category: 'MATERIAL',
    categoryLabel: 'LAYANAN CHAT',
    question: 'Apa bedanya AI Chatbot dan Live Chat Admin di Hallopedia?',
    answer: 'AI Chatbot membantu konsultasi pra-transaksi seputar tarif 15 akun, Paket All In, Visit, dan syarat bayar sebelum Anda memesan. Setelah transaksi berjalan, seluruh koordinasi brief, file Google Drive, dan jadwal ditangani langsung oleh Admin manusia.',
  },
]

export const FOOTER_NAVIGATION: readonly FooterNavItem[] = [
  { number: '01', label: 'Beranda', target: '#hero' },
  { number: '02', label: 'Katalog & Harga Iklan', target: '#katalog' },
  { number: '03', label: 'Jaringan Media Sosial', target: '#media-network' },
  { number: '04', label: 'FAQ Transaksi', target: '#faq' },
]

export const FOOTER_OPERATIONAL_INFO = {
  companyName: 'PT Hallopedia',
  tagline: 'Platform pemesanan layanan periklanan digital, publikasi media lokal, dan produksi konten Kalimantan.',
  coverage: 'Samarinda · Balikpapan · Kalimantan Timur · Kalimantan',
  operatingHours: 'Senin – Sabtu · 09.00 – 17.00 WITA',
  contactEmail: 'admin@hallopedia.id',
  paymentSupportLabel: 'Midtrans Snap (Penuh · DP 50%) & Invoice Resmi',
} as const
