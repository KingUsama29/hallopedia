import { Router } from 'express'
import type { createCatalogController } from '../controllers/catalog.controller.js'

export interface CatalogRouterDeps {
  controller: ReturnType<typeof createCatalogController>
}

export function createCatalogRouter({ controller }: CatalogRouterDeps): Router {
  const router = Router()

  router.get('/', controller.getPublicCatalog)

  return router
}
