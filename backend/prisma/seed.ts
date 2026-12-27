import 'dotenv/config'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Prisma, type PrismaClient } from '@prisma/client'
import { disconnectPrisma, getPrismaClient } from '../src/config/prisma.js'
import {
  OFFICIAL_CHATBOT_FAQS,
  OFFICIAL_MEDIA_ACCOUNTS,
  OFFICIAL_PACKAGES,
} from './seed-data.js'

export interface SeedSummary {
  mediaAccounts: number
  packages: number
  packageAccounts: number
  chatbotFaqs: number
}

export async function seedCatalog(prisma: PrismaClient): Promise<SeedSummary> {
  return prisma.$transaction(async (tx) => {
    const upsertedAccounts = await Promise.all(
      OFFICIAL_MEDIA_ACCOUNTS.map((account) =>
        tx.mediaAccount.upsert({
          where: { slug: account.slug },
          create: {
            slug: account.slug,
            name: account.name,
            handle: account.handle,
            platform: account.platform,
            profileUrl: account.profileUrl,
            regionCode: account.regionCode,
            regionLabel: account.regionLabel,
            monogram: account.monogram,
            logoPath: account.logoPath ?? null,
            isBuiltIn: true,
            isActive: account.isActive,
            isSellable: account.isSellable,
            brandNote: account.brandNote ?? null,
            feedReelsPriceIdr:
              account.feedReelsPriceIdr !== null
                ? new Prisma.Decimal(account.feedReelsPriceIdr)
                : null,
            instastoryPriceIdr:
              account.instastoryPriceIdr !== null
                ? new Prisma.Decimal(account.instastoryPriceIdr)
                : null,
            sortOrder: account.sortOrder,
          },
          update: {
            name: account.name,
            handle: account.handle,
            platform: account.platform,
            profileUrl: account.profileUrl,
            regionCode: account.regionCode,
            regionLabel: account.regionLabel,
            monogram: account.monogram,
            logoPath: account.logoPath ?? null,
            isBuiltIn: true,
            brandNote: account.brandNote ?? null,
            sortOrder: account.sortOrder,
          },
        }),
      ),
    )

    const accountIdBySlug = new Map<string, string>(
      upsertedAccounts.map((acc) => [acc.slug, acc.id]),
    )

    const upsertedPackages = await Promise.all(
      OFFICIAL_PACKAGES.map((pkg) =>
        tx.package.upsert({
          where: { slug: pkg.slug },
          create: {
            slug: pkg.slug,
            sku: pkg.sku,
            badgeLabel: pkg.badgeLabel,
            name: pkg.name,
            tagline: pkg.tagline,
            pricingStrategy: pkg.pricingStrategy,
            serviceType: pkg.serviceType,
            contentFormat: pkg.contentFormat,
            regionalScope: pkg.regionalScope,
            regionalLabel: pkg.regionalLabel,
            requiredAccountCount: pkg.requiredAccountCount,
            allowCustomAccounts: pkg.allowCustomAccounts,
            priceIdr: new Prisma.Decimal(pkg.priceIdr),
            priceNote: pkg.priceNote,
            reachHeadline: pkg.reachHeadline ?? null,
            bonusMirroringNote: pkg.bonusMirroringNote ?? null,
            deliverables: [...pkg.deliverables],
            spec: pkg.spec,
            allowedPaymentSchemes: pkg.allowedPaymentSchemes,
            featured: pkg.featured,
            isBuiltIn: true,
            isActive: true,
            sortOrder: pkg.sortOrder,
          },
          update: {
            sku: pkg.sku,
            badgeLabel: pkg.badgeLabel,
            name: pkg.name,
            tagline: pkg.tagline,
            pricingStrategy: pkg.pricingStrategy,
            serviceType: pkg.serviceType,
            contentFormat: pkg.contentFormat,
            regionalScope: pkg.regionalScope,
            regionalLabel: pkg.regionalLabel,
            requiredAccountCount: pkg.requiredAccountCount,
            allowCustomAccounts: pkg.allowCustomAccounts,
            priceNote: pkg.priceNote,
            reachHeadline: pkg.reachHeadline ?? null,
            bonusMirroringNote: pkg.bonusMirroringNote ?? null,
            deliverables: [...pkg.deliverables],
            spec: pkg.spec,
            allowedPaymentSchemes: pkg.allowedPaymentSchemes,
            featured: pkg.featured,
            isBuiltIn: true,
            sortOrder: pkg.sortOrder,
          },
        }),
      ),
    )

    const packageIdBySlug = new Map<string, string>(
      upsertedPackages.map((pkg) => [pkg.slug, pkg.id]),
    )

    const allPackageAccountLinks = OFFICIAL_PACKAGES.flatMap((pkg) => {
      const packageId = packageIdBySlug.get(pkg.slug)
      if (!packageId) {
        throw new Error(`Missing persisted package for slug "${pkg.slug}"`)
      }
      return pkg.includedAccountSlugs.map((accountSlug, idx) => {
        const mediaAccountId = accountIdBySlug.get(accountSlug)
        if (!mediaAccountId) {
          throw new Error(
            `Unknown media account slug "${accountSlug}" referenced by package "${pkg.sku}"`,
          )
        }
        return {
          packageId,
          mediaAccountId,
          sortOrder: idx + 1,
        }
      })
    })

    await tx.packageAccount.createMany({
      data: allPackageAccountLinks,
      skipDuplicates: true,
    })

    await Promise.all(
      OFFICIAL_CHATBOT_FAQS.map((faq) =>
        tx.chatbotFaq.upsert({
          where: { slug: faq.slug },
          create: {
            slug: faq.slug,
            category: faq.category,
            question: faq.question,
            answer: faq.answer,
            isStarterPrompt: faq.isStarterPrompt,
            starterLabel: faq.starterLabel ?? null,
            sortOrder: faq.sortOrder,
            isActive: true,
          },
          update: {
            category: faq.category,
            question: faq.question,
            answer: faq.answer,
            isStarterPrompt: faq.isStarterPrompt,
            starterLabel: faq.starterLabel ?? null,
            sortOrder: faq.sortOrder,
          },
        }),
      ),
    )

    return {
      mediaAccounts: OFFICIAL_MEDIA_ACCOUNTS.length,
      packages: OFFICIAL_PACKAGES.length,
      packageAccounts: allPackageAccountLinks.length,
      chatbotFaqs: OFFICIAL_CHATBOT_FAQS.length,
    }
  })
}

async function runCli(): Promise<void> {
  const prisma = getPrismaClient()
  try {
    const summary = await seedCatalog(prisma)
    console.log(
      `Seed katalog Hallopedia selesai: ${summary.mediaAccounts} akun media, ${summary.packages} paket, ${summary.packageAccounts} relasi paket-akun, ${summary.chatbotFaqs} FAQ/starter prompt.`,
    )
    console.log(
      'Catatan keamanan: Seed tidak membuat akun ADMIN. Gunakan `npm --workspace backend run admin:create`.',
    )
  } finally {
    await disconnectPrisma()
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url

if (isDirectExecution) {
  runCli().catch((error: unknown) => {
    console.error('Seed katalog Hallopedia gagal:', error)
    process.exit(1)
  })
}
