import { Agent } from '@earendil-works/pi-agent-core'
import {
  clampThinkingLevel,
  contentText,
  createModels,
  type Api,
  type AssistantMessage,
  type Model,
  type ModelThinkingLevel,
} from '@earendil-works/pi-ai'
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic'
import {
  failModelUsageTrace,
  finishModelUsageTrace,
  startModelUsageTrace,
  type ModelUsageTraceMetadata,
} from '../observability/langsmith'

const models = createModels()
models.setProvider(anthropicProvider())

type GenerateTextInput = {
  model: string
  maxTokens: number
  system: string
  user: string
  enableThinking?: boolean
  onTextDelta?: (delta: string) => void
  onThinkingStart?: () => void
  onThinkingDelta?: (delta: string) => void
  onThinkingEnd?: (thinking: string) => void
  signal?: AbortSignal
  traceMetadata?: ModelUsageTraceMetadata
}

const THINKING_LEVELS = new Set<ModelThinkingLevel>(['minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

export async function generateClaudeText({
  model,
  maxTokens,
  system,
  user,
  enableThinking,
  onTextDelta,
  onThinkingStart,
  onThinkingDelta,
  onThinkingEnd,
  signal,
  traceMetadata,
}: GenerateTextInput) {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY is not configured')
  }

  const resolvedModel = resolveAnthropicModel(model)
  const thinkingLevel = enableThinking ? clampThinkingLevel(resolvedModel, parseThinkingLevel()) : 'off'
  const cacheRetention = process.env.ANTHROPIC_PROMPT_CACHE === '0' ? 'none' : 'short'
  const agent = new Agent({
    initialState: {
      systemPrompt: system,
      model: resolvedModel,
      thinkingLevel,
      tools: [],
    },
    streamFn: (requestModel, context, options) =>
      models.streamSimple(requestModel, context, {
        ...options,
        apiKey,
        cacheRetention,
        maxTokens,
      }),
  })

  if (signal?.aborted) {
    throw new Error('Claude request aborted')
  }

  const trace = await startModelUsageTrace({
    model: resolvedModel.id,
    provider: resolvedModel.provider,
    maxTokens,
    thinkingLevel,
    cacheRetention,
    metadata: traceMetadata,
  })
  let thinkingText = ''
  const unsubscribe = agent.subscribe((event) => {
    if (event.type !== 'message_update') return

    switch (event.assistantMessageEvent.type) {
      case 'thinking_start':
        onThinkingStart?.()
        break
      case 'thinking_delta':
        thinkingText += event.assistantMessageEvent.delta
        onThinkingDelta?.(event.assistantMessageEvent.delta)
        break
      case 'thinking_end':
        thinkingText = event.assistantMessageEvent.content
        onThinkingEnd?.(thinkingText)
        break
      case 'text_delta':
        onTextDelta?.(event.assistantMessageEvent.delta)
        break
    }
  })
  const abortHandler = () => agent.abort()
  signal?.addEventListener('abort', abortHandler, { once: true })

  try {
    await agent.prompt(user)
  } catch (error) {
    const aborted = signal?.aborted === true || (error instanceof Error && error.message.toLowerCase().includes('abort'))
    await failModelUsageTrace(trace, error, aborted)
    throw error
  } finally {
    unsubscribe()
    signal?.removeEventListener('abort', abortHandler)
  }

  const response = [...agent.state.messages].reverse().find(isAssistantMessage)
  if (!response) {
    const error = new Error('Claude response did not include an assistant message')
    await failModelUsageTrace(trace, error)
    throw error
  }
  if (response.stopReason === 'error' || response.stopReason === 'aborted') {
    const error = new Error(response.errorMessage || `Claude request failed with stop reason: ${response.stopReason}`)
    await failModelUsageTrace(trace, error, response.stopReason === 'aborted')
    throw error
  }

  await finishModelUsageTrace(trace, response)
  const responseThinking = response.content
    .filter((block) => block.type === 'thinking')
    .map((block) => block.thinking)
    .join('')
    .trim()
  const thinking = (thinkingText || responseThinking).trim() || undefined

  return { text: contentText(response.content).trim(), thinking, response }
}

function resolveAnthropicModel(modelId: string): Model<Api> {
  const model = models.getModel('anthropic', modelId)
  if (!model) {
    throw new Error(`Anthropic model is not available in pi-ai: ${modelId}`)
  }

  const baseUrl = process.env.ANTHROPIC_BASE_URL?.trim()
  return baseUrl ? { ...model, baseUrl } : model
}

function parseThinkingLevel(): ModelThinkingLevel {
  const effort = process.env.ANTHROPIC_EFFORT?.trim() || 'high'
  return isThinkingLevel(effort) ? effort : 'high'
}

function isThinkingLevel(value: string): value is ModelThinkingLevel {
  return THINKING_LEVELS.has(value as ModelThinkingLevel)
}

function isAssistantMessage(message: unknown): message is AssistantMessage {
  return typeof message === 'object' && message !== null && (message as { role?: unknown }).role === 'assistant'
}
