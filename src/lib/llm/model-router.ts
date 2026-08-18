import type { RetrievedChunk } from '../rag/types'

export type ModelRoute = {
  model: string
  kind: 'simple' | 'complex'
  reason: string
  enableThinking: boolean
  maxTokens: number
}

const CASUAL_PATTERNS = [/^你好[！!。\s]*$/, /^hello[!\s]*$/i, /^hi[!\s]*$/i, /你是谁/, /怎么使用这个问答系统/]

export function routeModel(question: string, chunks: RetrievedChunk[], options: { deepThinking?: boolean } = {}): ModelRoute {
  const simpleModel = process.env.ANTHROPIC_SIMPLE_MODEL || 'claude-haiku-4-5-20251001'
  const complexModel = process.env.ANTHROPIC_MODEL || 'claude-opus-4-7'

  if (options.deepThinking === true) {
    return {
      model: complexModel,
      kind: 'complex',
      reason: 'user_requested_deep_thinking',
      enableThinking: true,
      maxTokens: 4096,
    }
  }

  const casual = isCasualQuestion(question) && chunks.length === 0
  return {
    model: simpleModel,
    kind: 'simple',
    reason: casual
      ? 'casual_or_system_question'
      : chunks.length > 0
        ? 'focused_high_confidence_question'
        : 'simple_direct_question',
    enableThinking: false,
    maxTokens: casual ? 1024 : 2048,
  }
}

export function isCasualQuestion(question: string) {
  const normalized = question.trim()
  return CASUAL_PATTERNS.some((pattern) => pattern.test(normalized))
}
