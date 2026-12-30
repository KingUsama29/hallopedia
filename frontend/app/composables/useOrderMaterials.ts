import { ApiClientError, useApiClient } from '~/composables/useApiClient'
import { useOrderPortal } from '~/composables/useOrderPortal'
import type { OrderMaterialItem, OrderRecord } from '~/data/orders'

export type MaterialDispositionMode = 'inline' | 'attachment'

export interface MaterialAccessDescriptor {
  kind: 'GOOGLE_DRIVE' | 'UPLOADED_FILE'
  url: string
  filename: string
  mimeType: string | null
  disposition?: MaterialDispositionMode
  expiresInSeconds?: number | null
}

const PREVIEWABLE_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const IMAGE_EXTENSION_RE = /\.(jpe?g|png|webp)$/i

export function isPreviewableImageMaterial(
  material: Pick<OrderMaterialItem, 'mimeType' | 'urlOrFileName'>,
): boolean {
  if (material.mimeType) {
    return PREVIEWABLE_IMAGE_MIMES.has(material.mimeType.toLowerCase())
  }
  return IMAGE_EXTENSION_RE.test(material.urlOrFileName.trim())
}

export function formatMaterialFileSize(bytes?: number | null): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return null
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function getMaterialTypeBadge(
  material: Pick<OrderMaterialItem, 'mimeType' | 'urlOrFileName'>,
): string {
  const mime = material.mimeType?.toLowerCase()
  if (mime === 'image/png') return 'PNG'
  if (mime === 'image/jpeg') return 'JPG'
  if (mime === 'image/webp') return 'WEBP'
  if (mime === 'application/pdf') return 'PDF'
  const match = material.urlOrFileName.trim().match(/\.([a-z0-9]{2,5})$/i)
  return match?.[1] ? match[1].toUpperCase() : 'FILE'
}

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

  async function fetchMaterialAccessUrl(
    orderId: string,
    materialId: string,
    disposition: MaterialDispositionMode = 'inline',
  ) {
    try {
      const res = await apiFetch<MaterialAccessDescriptor>(
        `/orders/${encodeURIComponent(orderId)}/materials/${encodeURIComponent(materialId)}/url?disposition=${disposition}`,
      )
      return {
        ok: true as const,
        url: res.data.url,
        filename: res.data.filename,
        mimeType: res.data.mimeType,
        disposition: res.data.disposition ?? disposition,
      }
    } catch (error) {
      return {
        ok: false as const,
        error: toMaterialError(error, 'Gagal menyiapkan pratinjau berkas materi.'),
      }
    }
  }

  return {
    addDriveMaterial,
    uploadFileMaterials,
    deleteOrderMaterial,
    fetchMaterialAccessUrl,
  }
}
