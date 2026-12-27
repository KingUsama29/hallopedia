<script setup lang="ts">
import { computed, onMounted } from 'vue'
import PwaInstallGuideModal from '~/components/portal/PwaInstallGuideModal.vue'
import EditorialScrollRail from '~/components/ui/EditorialScrollRail.vue'
import FloatingAssistantWidget from '~/components/ui/FloatingAssistantWidget.vue'
import { useCatalogData } from '~/composables/useCatalogData'

const route = useRoute()
const { hydrateCatalogOverrides } = useCatalogData()
const isAdminRoute = computed(() => route.path.startsWith('/admin'))
const showFloatingAssistant = computed(
  () =>
    !isAdminRoute.value &&
    !route.path.startsWith('/dashboard') &&
    route.path !== '/login' &&
    route.path !== '/register' &&
    route.path !== '/checkout',
)

onMounted(() => {
  hydrateCatalogOverrides()
})
</script>

<template>
  <div>
    <main id="main-content">
      <slot />
    </main>
    <EditorialScrollRail v-if="!isAdminRoute" />
    <FloatingAssistantWidget v-if="showFloatingAssistant" />
    <PwaInstallGuideModal v-if="!isAdminRoute" />
  </div>
</template>
