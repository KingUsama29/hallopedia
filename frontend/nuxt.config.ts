// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: ['@nuxtjs/tailwindcss'],
  runtimeConfig: {
    public: {
      apiBase: process.env.NUXT_PUBLIC_API_BASE || '/api',
    },
  },
  nitro: {
    routeRules: {
      '/**': {
        headers: {
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'SAMEORIGIN',
          'Referrer-Policy': 'strict-origin-when-cross-origin',
          'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
          'Content-Security-Policy': [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline' https://app.sandbox.midtrans.com https://app.midtrans.com https://snap-assets.al-pc-id-b.cdn.gtflabs.io",
            "style-src 'self' 'unsafe-inline'",
            "font-src 'self' data:",
            "img-src 'self' data: blob: https://*.cdninstagram.com https://*.fbcdn.net https://*.backblazeb2.com",
            "media-src 'self' blob:",
            "connect-src 'self' ws: wss: https://*.midtrans.com https://snap-assets.al-pc-id-b.cdn.gtflabs.io https://*.backblazeb2.com",
            "frame-src 'self' https://app.sandbox.midtrans.com https://app.midtrans.com https://drive.google.com https://docs.google.com",
            "frame-ancestors 'self'",
            "worker-src 'self'",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
          ].join('; '),
        },
      },
    },
    devProxy: {
      '/api': {
        target: process.env.NUXT_API_PROXY_TARGET || 'http://localhost:4000/api',
        changeOrigin: true,
        cookieDomainRewrite: '',
      },
    },
  },
  css: ['~/assets/css/main.css', '~/assets/css/admin-theme.css'],
  tailwindcss: {
    config: {
      content: ['./app/**/*.{vue,js,ts}'],
    },
  },
  vite: {
    optimizeDeps: {
      include: ['@lucide/vue'],
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'id' },
      title: 'Hallopedia — Katalog & Pemesanan Layanan Periklanan Digital',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#0b0b0b' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-title', content: 'Hallopedia' },
        {
          name: 'description',
          content:
            'Katalog harga transparan dan konfigurator pemesanan iklan digital jaringan media Hallopedia di Samarinda, Balikpapan, Kaltim, dan Kalimantan.',
        },
      ],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'apple-touch-icon', href: '/icons/icon-192.png' },
      ],
    },
  },
  postcss: {
    plugins: {
      'tailwindcss/nesting': false,
    },
  },
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
})
