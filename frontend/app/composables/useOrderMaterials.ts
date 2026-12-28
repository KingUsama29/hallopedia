import { ApiClientError, useApiClient } from '~/composables/useApiClient'
import { useOrderPortal } from '~/composables/useOrderPortal'
import type { OrderMaterialItem, OrderRecord } from '~/data/orders'

function toMaterialError(error: unknown, fallback: string): string {
  return error instanceof ApiClientError ? error.message : fallback
}

export function useOrderMaterials() {
  const { apiFetch } = useApiClient()
  const { upsertOrderDetail } = useOrderPortal()

  async function addDriveMaterial(orderId: string, label: string, url: string) {
    try {
      const res = await apiFetch<{ materials: OrderMaterialItem[]; order: OrderRecord }>(
        `/orders/${encodeURIComponent(orderId)}/materials`,
        { method: 'POST', body: { kind: 'GOOGLE_DRIVE', label: label.trim(), url: url.trim() } },
      )
      upsertOrderDetail(res.data.order)
      return { ok: true as const, order: res.data.order, materials: res.data.materials }
    } catch (error) {
      return { ok: false as const, error: toMaterialError(error, 'Gagal menambahkan tautan Google Drive.') }
    }
  }

  async function uploadFileMaterials(orderId: string, files: readonly File[]) {
    const formData = new FormData()
    for (const file of files) formData.append('files', file)
    try {
      const res = await apiFetch<{ materials: OrderMaterialItem[]; order: OrderRecord }>(
        `/orders/${encodeURIComponent(orderId)}/materials`,
        { method: 'POST', body: formData },
      )
      upsertOrderDetail(res.data.order)
      return { ok: true as const, order: res.data.order, materials: res.data.materials }
    } catch (error) {
      return { ok: false as const, error: toMaterialError(error, 'Gagal mengunggah berkas materi.') }
    }
  }

  async function deleteOrderMaterial(orderId: string, materialId: string) {
    try {
      const res = await apiFetch<OrderRecord>(
        `/orders/${encodeURIComponent(orderId)}/materials/${encodeURIComponent(materialId)}`,
        { method: 'DELETE' },
      )
      upsertOrderDetail(res.data)
      return { ok: true as const, order: res.data }
    } catch (error) {
      return { ok: false as const, error: toMaterialError(error, 'Gagal menghapus lampiran materi.') }
    }
  }

  async function fetchMaterialDownloadUrl(orderId: string, materialId: string) {
    try {
      const res = await apiFetch<{ url: string }>(
        `/orders/${encodeURIComponent(orderId)}/materials/${encodeURIComponent(materialId)}/url`,
      )
      return { ok: true as const, url: res.data.url }
    } catch (error) {
      return { ok: false as const, error: toMaterialError(error, 'Gagal menyiapkan tautan unduhan materi.') }
    }
  }

  return {
    addDriveMaterial,
    uploadFileMaterials,
    deleteOrderMaterial,
    fetchMaterialDownloadUrl,
  }
}
