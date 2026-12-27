import { nextTick, watch } from 'vue'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { useOrderPortal } from '~/composables/useOrderPortal'
import { syncAppBadgeCount, usePwaStatus } from '~/composables/usePwaStatus'

export default defineNuxtPlugin((nuxtApp) => {
  let isBadgeWatcherBound = false
  let onboardingTimer: number | null = null

  nuxtApp.hooks.hookOnce('page:finish', () => {
    void nextTick(() => {
      if (import.meta.client && window.location.pathname.startsWith('/admin')) {
        return
      }

      const { currentCustomer, hydrateAuth } = useCustomerAuth()
      const { hydrateOrders, totalUnreadMessages } = useOrderPortal()
      const { initPwaClient, maybeShowFirstVisitOnboarding } = usePwaStatus()

      void hydrateAuth().then(() => {
        if (currentCustomer.value) {
          void hydrateOrders()
        }
      })
      initPwaClient()

      if (!isBadgeWatcherBound) {
        isBadgeWatcherBound = true
        watch(
          totalUnreadMessages,
          (count) => {
            syncAppBadgeCount(count)
          },
          { immediate: true },
        )
      }

      if (import.meta.client && onboardingTimer === null) {
        onboardingTimer = window.setTimeout(() => {
          maybeShowFirstVisitOnboarding()
        }, 850)
      }
    })
  })
})
