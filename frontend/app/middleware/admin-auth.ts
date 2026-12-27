import { useAdminAuth } from '~/composables/useAdminAuth'

export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return
  if (useNuxtApp().isHydrating) return

  const { isAuthenticatedAdmin, hydrateAdminAuth } = useAdminAuth()
  await hydrateAdminAuth()

  if (!isAuthenticatedAdmin.value) {
    return navigateTo({
      path: '/admin/login',
      query: { redirect: to.fullPath },
    })
  }
})
