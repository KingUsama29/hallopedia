import type { PrismaClient } from '@prisma/client'
import type { Logger } from 'pino'
import type { ChatbotProviderAdapter } from '../adapters/chatbot.adapter.js'
import {
  buildHallopediaSystemInstruction,
  resolveDeterministicCatalogFallback,
  validateChatbotOutput,
  type ChatbotCatalogSnapshot,
} from '../domain/chatbot-guard.js'
import type { AskChatbotInput } from '../validators/communication.validator.js'

export interface ChatbotReplyDto {
  reply: string
  source: 'GEMINI' | 'FAQ_FALLBACK'
  suggestAdminHandoff: boolean
  model: string | null
  generatedAt: string
}

const SNAPSHOT_TTL_MS = 60_000

export class ChatbotService {
  private snapshotCache: ChatbotCatalogSnapshot | null = null

  constructor(
    private readonly prisma: PrismaClient,
    private readonly adapter: ChatbotProviderAdapter,
    private readonly logger?: Logger,
  ) {}

  invalidateSnapshotCache(): void {
    this.snapshotCache = null
  }

  async askAssistant(input: AskChatbotInput): Promise<ChatbotReplyDto> {
    const snapshot = await this.getCatalogSnapshot()
    const generatedAt = new Date().toISOString()

    if (this.adapter.enabled) {
      const systemInstruction = buildHallopediaSystemInstruction(snapshot)
      const result = await this.adapter.generateReply({
        systemInstruction,
        history: input.history ?? [],
        userMessage: input.message,
      })

      if (result.ok) {
        const guarded = validateChatbotOutput(result.text, snapshot)
        if (guarded.safe) {
          return {
            reply: guarded.text,
            source: 'GEMINI',
            suggestAdminHandoff: guarded.suggestAdminHandoff,
            model: result.model,
            generatedAt,
          }
        }
        this.logger?.warn(
          {
            provider: this.adapter.providerName,
            guardReason: guarded.reason,
            offenderCount: guarded.offenders?.length ?? 0,
          },
          'Chatbot output blocked by Hallopedia guardrail; falling back to deterministic catalog responder',
        )
      } else {
        this.logger?.warn(
          {
            provider: this.adapter.providerName,
            reason: result.reason,
            status: result.status,
          },
          'Chatbot provider unavailable; falling back to deterministic catalog responder',
        )
      }
    }

    const fallback = resolveDeterministicCatalogFallback(input.message, snapshot)
    return {
      reply: fallback.reply,
      source: 'FAQ_FALLBACK',
      suggestAdminHandoff: fallback.suggestAdminHandoff,
      model: null,
      generatedAt,
    }
  }

  private async getCatalogSnapshot(): Promise<ChatbotCatalogSnapshot> {
    const nowMs = Date.now()
    if (this.snapshotCache && nowMs - this.snapshotCache.fetchedAtMs < SNAPSHOT_TTL_MS) {
      return this.snapshotCache
    }

    const [accounts, packages, faqs] = await Promise.all([
      this.prisma.mediaAccount.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: {
          handle: true,
          name: true,
          profileUrl: true,
          regionCode: true,
          regionLabel: true,
          isSellable: true,
          feedReelsPriceIdr: true,
          instastoryPriceIdr: true,
          brandNote: true,
        },
      }),
      this.prisma.package.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: {
          sku: true,
          name: true,
          serviceType: true,
          contentFormat: true,
          pricingStrategy: true,
          requiredAccountCount: true,
          priceIdr: true,
          reachHeadline: true,
          bonusMirroringNote: true,
          deliverables: true,
          allowedPaymentSchemes: true,
          packageAccounts: {
            orderBy: { sortOrder: 'asc' },
            select: {
              mediaAccount: {
                select: { handle: true, isActive: true },
              },
            },
          },
        },
      }),
      this.prisma.chatbotFaq.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: {
          slug: true,
          category: true,
          question: true,
          answer: true,
        },
      }),
    ])

    const snapshot: ChatbotCatalogSnapshot = {
      accounts: accounts.map((a) => ({
        handle: a.handle,
        name: a.name,
        profileUrl: a.profileUrl,
        regionCode: a.regionCode,
        regionLabel: a.regionLabel,
        isSellable: a.isSellable,
        feedReelsPriceIdr: a.feedReelsPriceIdr !== null ? Math.round(a.feedReelsPriceIdr.toNumber()) : null,
        instastoryPriceIdr: a.instastoryPriceIdr !== null ? Math.round(a.instastoryPriceIdr.toNumber()) : null,
        brandNote: a.brandNote,
      })),
      packages: packages.map((p) => ({
        sku: p.sku,
        name: p.name,
        serviceType: p.serviceType,
        contentFormat: p.contentFormat,
        pricingStrategy: p.pricingStrategy,
        requiredAccountCount: p.requiredAccountCount,
        priceIdr: Math.round(p.priceIdr.toNumber()),
        reachHeadline: p.reachHeadline,
        bonusMirroringNote: p.bonusMirroringNote,
        deliverables: Array.isArray(p.deliverables)
          ? p.deliverables.filter((item): item is string => typeof item === 'string')
          : [],
        paymentSchemes: p.allowedPaymentSchemes,
        includedHandles: p.packageAccounts
          .filter((pa) => pa.mediaAccount.isActive)
          .map((pa) => pa.mediaAccount.handle),
      })),
      faqs,
      fetchedAtMs: nowMs,
    }

    this.snapshotCache = snapshot
    return snapshot
  }
}

