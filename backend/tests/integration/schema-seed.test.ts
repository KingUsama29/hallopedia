import { Prisma, PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedCatalog } from '../../prisma/seed.js'

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://hallopedia:test@localhost:5433/hallopedia_test?schema=public'

if (!TEST_DB_URL.includes('_test')) {
  throw new Error('Safety guard: integration tests must target a *_test database only.')
}

describe('Stage 1 — 17-Table PostgreSQL Schema, Constraints & Official Seed', () => {
  const prisma = new PrismaClient({
    datasources: {
      db: { url: TEST_DB_URL },
    },
  })

  beforeAll(async () => {
    await prisma.$connect()
  })

  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('contains all 17 physical 3NF tables with zero unindexed foreign keys', async () => {
    const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename
      FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename <> '_prisma_migrations'
      ORDER BY tablename
    `

    const expectedTables = [
      'chatbot_faqs',
      'conversations',
      'media_accounts',
      'messages',
      'order_briefs',
      'order_item_accounts',
      'order_items',
      'order_materials',
      'order_status_logs',
      'orders',
      'package_accounts',
      'packages',
      'payments',
      'pre_transaction_inquiries',
      'profiles',
      'publication_schedules',
      'push_subscriptions',
    ]

    expect(tables.map((t) => t.tablename)).toEqual(expectedTables)

    const missingFkIndexes = await prisma.$queryRaw<
      Array<{ table_name: string; fk_column: string }>
    >`
      SELECT
        conrelid::regclass::text AS table_name,
        a.attname AS fk_column
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
      WHERE c.contype = 'f'
        AND NOT EXISTS (
          SELECT 1 FROM pg_index i
          WHERE i.indrelid = c.conrelid
            AND a.attnum = i.indkey[0]
        )
    `
    expect(missingFkIndexes).toEqual([])
  })

  it('seeds all 16 official media accounts, 6 packages, 9 FAQs idempotently and zero admin profiles', async () => {
    const firstRun = await seedCatalog(prisma)
    const secondRun = await seedCatalog(prisma)

    expect(firstRun).toEqual({
      mediaAccounts: 16,
      packages: 6,
      packageAccounts: 38,
      chatbotFaqs: 9,
    })
    expect(secondRun).toEqual(firstRun)

    const accounts = await prisma.mediaAccount.findMany({ orderBy: { sortOrder: 'asc' } })
    expect(accounts).toHaveLength(16)
    expect(accounts.filter((a) => a.isSellable)).toHaveLength(15)

    const hallosamarinda = accounts.find((a) => a.slug === 'hallosamarinda')
    expect(hallosamarinda?.feedReelsPriceIdr?.toFixed(2)).toBe('500000.00')
    expect(hallosamarinda?.instastoryPriceIdr?.toFixed(2)).toBe('250000.00')

    const hub = accounts.find((a) => a.slug === 'hallopedia')
    expect(hub?.handle).toBe('@hallopedia.id')
    expect(hub?.isSellable).toBe(false)
    expect(hub?.feedReelsPriceIdr).toBeNull()
    expect(hub?.instastoryPriceIdr).toBeNull()

    const packages = await prisma.package.findMany({
      include: { packageAccounts: true },
      orderBy: { sortOrder: 'asc' },
    })
    expect(packages).toHaveLength(6)
    expect(packages.map((p) => [p.sku, p.priceIdr.toFixed(2), p.packageAccounts.length])).toEqual([
      ['HLP-AIF-01', '1000000.00', 3],
      ['HLP-AIF-02', '1500000.00', 5],
      ['HLP-AIF-03', '2500000.00', 10],
      ['HLP-AIS-01', '700000.00', 5],
      ['HLP-AIS-02', '1000000.00', 10],
      ['HLP-VS-01', '2500000.00', 5],
    ])

    const adminCount = await prisma.profile.count({ where: { role: 'ADMIN' } })
    expect(adminCount).toBe(0)
  })

  it('enforces PostgreSQL CHECK constraints and ON DELETE RESTRICT financial protection', async () => {
    await expect(
      prisma.mediaAccount.create({
        data: {
          slug: 'bad-negative-price',
          handle: '@badnegativeprice',
          name: 'Bad Negative',
          profileUrl: 'https://www.instagram.com/badnegativeprice/',
          regionCode: 'SAMARINDA',
          regionLabel: 'Samarinda',
          monogram: 'BN',
          feedReelsPriceIdr: new Prisma.Decimal('-1000.00'),
        },
      }),
    ).rejects.toThrow()

    const customer = await prisma.profile.create({
      data: {
        email: `restrict-test-${Date.now()}@hallopedia.test`,
        passwordHash: '$2b$12$placeholderhashonlyfortest000000000000000000000000000',
        fullName: 'Tester Integritas',
        whatsappNumber: '081234567890',
        brandName: 'Brand Uji',
      },
    })

    await expect(
      prisma.order.create({
        data: {
          orderCode: `HLP-BAD-${Date.now()}`,
          customerId: customer.id,
          brandName: 'Brand Uji',
          contactWhatsapp: '081234567890',
          serviceType: 'DIRECT_POST',
          paymentScheme: 'FULL',
          totalAmount: new Prisma.Decimal('500000.00'),
          paidAmount: new Prisma.Decimal('600000.00'),
          remainingAmount: new Prisma.Decimal('0.00'),
        },
      }),
    ).rejects.toThrow()

    const validOrder = await prisma.order.create({
      data: {
        orderCode: `HLP-OK-${Date.now()}`,
        customerId: customer.id,
        brandName: 'Brand Uji',
        contactWhatsapp: '081234567890',
        serviceType: 'DIRECT_POST',
        paymentScheme: 'FULL',
        totalAmount: new Prisma.Decimal('500000.00'),
        paidAmount: new Prisma.Decimal('0.00'),
        remainingAmount: new Prisma.Decimal('500000.00'),
      },
    })

    await expect(
      prisma.profile.delete({ where: { id: customer.id } }),
    ).rejects.toThrow()

    // Clean up test fixtures explicitly (respecting Restrict order)
    await prisma.order.delete({ where: { id: validOrder.id } })
    await prisma.profile.delete({ where: { id: customer.id } })
  })
})

