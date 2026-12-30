import type { AppEnv } from '../config/env.js'

export interface ChatbotConversationTurn {
  role: 'user' | 'model'
  text: string
}

export interface ChatbotGenerateInput {
  systemInstruction: string
  history: readonly ChatbotConversationTurn[]
  userMessage: string
}

export type ChatbotGenerateResult =
  | { ok: true; text: string; model: string }
  | {
      ok: false
      reason: 'DISABLED' | 'RATE_LIMITED' | 'TIMEOUT' | 'UPSTREAM_ERROR'
      status?: number
    }

export interface ChatbotProviderAdapter {
  readonly enabled: boolean
  readonly providerName: string
  generateReply(input: ChatbotGenerateInput): Promise<ChatbotGenerateResult>
}

interface GeminiResponsePart {
  text?: unknown
  thought?: unknown
}

interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiResponsePart[]
    }
  }>
}

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models'
const GEMINI_TIMEOUT_MS = 12_000
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'
const FALLBACK_GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest'] as const

export class DisabledChatbotAdapter implements ChatbotProviderAdapter {
  public readonly enabled = false
  public readonly providerName = 'disabled'

  async generateReply(): Promise<ChatbotGenerateResult> {
    return { ok: false, reason: 'DISABLED' }
  }
}

export class GeminiChatbotAdapter implements ChatbotProviderAdapter {
  public readonly enabled: boolean
  public readonly providerName = 'google-gemini'
  private readonly apiKey: string
  private readonly model: string

  constructor(config: { apiKey: string; model: string }) {
    this.apiKey = config.apiKey.trim()
    this.model = config.model.trim() || DEFAULT_GEMINI_MODEL
    this.enabled = this.apiKey.length > 0
  }

  async generateReply(input: ChatbotGenerateInput): Promise<ChatbotGenerateResult> {
    if (!this.enabled) {
      return { ok: false, reason: 'DISABLED' }
    }

    const candidateModels = Array.from(new Set([this.model, ...FALLBACK_GEMINI_MODELS]))

    for (let idx = 0; idx < candidateModels.length; idx += 1) {
      const targetModel = candidateModels[idx]!
      const attempt = await this.invokeModel(targetModel, input)
      if (attempt.ok) return attempt
      // Only try next fallback model when Google returns 404 (deprecated/unavailable model alias)
      if (attempt.status === 404 && idx < candidateModels.length - 1) {
        continue
      }
      return attempt
    }

    return { ok: false, reason: 'UPSTREAM_ERROR' }
  }

  private async invokeModel(
    targetModel: string,
    input: ChatbotGenerateInput,
  ): Promise<ChatbotGenerateResult> {
    const endpoint = `${GEMINI_BASE_URL}/${encodeURIComponent(targetModel)}:generateContent`
    const generationConfig: Record<string, unknown> = {
      temperature: 0.2,
      topP: 0.85,
      maxOutputTokens: 550,
    }
    if (targetModel.startsWith('gemini-2.5-flash')) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 }
    }

    const body = {
      system_instruction: {
        parts: [{ text: input.systemInstruction }],
      },
      contents: [
        ...input.history.map((turn) => ({
          role: turn.role,
          parts: [{ text: turn.text }],
        })),
        {
          role: 'user',
          parts: [{ text: input.userMessage }],
        },
      ],
      generationConfig,
    }

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // Pass API key in header rather than URL query string so it never leaks to access/error logs
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      })

      if (response.status === 429) {
        return { ok: false, reason: 'RATE_LIMITED', status: 429 }
      }

      if (!response.ok) {
        return { ok: false, reason: 'UPSTREAM_ERROR', status: response.status }
      }

      const payload = (await response.json()) as GeminiGenerateResponse
      const parts = payload.candidates?.[0]?.content?.parts ?? []
      const text = parts
        .filter((part) => typeof part.text === 'string' && part.thought !== true)
        .map((part) => (part.text as string).trim())
        .filter(Boolean)
        .join('\n')
        .trim()

      if (!text) {
        return { ok: false, reason: 'UPSTREAM_ERROR', status: response.status }
      }

      return { ok: true, text, model: targetModel }
    } catch (error) {
      const err = error as { name?: string }
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        return { ok: false, reason: 'TIMEOUT' }
      }
      return { ok: false, reason: 'UPSTREAM_ERROR' }
    }
  }
}

export function createChatbotAdapter(
  env: Pick<AppEnv, 'GEMINI_API_KEY' | 'GEMINI_MODEL'>,
): ChatbotProviderAdapter {
  if (!env.GEMINI_API_KEY) {
    return new DisabledChatbotAdapter()
  }
  return new GeminiChatbotAdapter({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
  })
}

