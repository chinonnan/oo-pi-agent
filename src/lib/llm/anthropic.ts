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

const models = createModels()
models.setProvider(anthropicProvider())

type GenerateTextInput = {
  model: string
  maxTokens: number
  system: string
  user: string
  enableThinking?: boolean
}

const THINKING_LEVELS = new Set<ModelThinkingLevel>(['minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

export async function generateClaudeText({ model, maxTokens, system, user, enableThinking }: GenerateTextInput) {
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

  await agent.prompt(user)

  const response = [...agent.state.messages].reverse().find(isAssistantMessage)
  if (!response) {
    throw new Error('Claude response did not include an assistant message')
  }
  if (response.stopReason === 'error' || response.stopReason === 'aborted') {
    throw new Error(response.errorMessage || `Claude request failed with stop reason: ${response.stopReason}`)
  }

  return { text: contentText(response.content).trim(), response }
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
