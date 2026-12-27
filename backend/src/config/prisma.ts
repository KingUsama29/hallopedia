import { PrismaClient } from '@prisma/client'

let prismaSingleton: PrismaClient | null = null

export interface PrismaClientOptions {
  isDevelopment?: boolean
}

export function getPrismaClient(options?: PrismaClientOptions): PrismaClient {
  if (!prismaSingleton) {
    const isDev = options?.isDevelopment ?? false
    prismaSingleton = new PrismaClient({
      log: isDev ? ['warn', 'error'] : ['error'],
    })
  }
  return prismaSingleton
}

export async function disconnectPrisma(): Promise<void> {
  if (prismaSingleton) {
    await prismaSingleton.$disconnect()
    prismaSingleton = null
  }
}
