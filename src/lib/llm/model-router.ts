import type { RetrievedChunk } from '../rag/types'

export type ModelRoute = {
  model: string
  kind: 'simple' | 'complex'
  reason: string
  enableThinking: boolean
  maxTokens: number
}

const CASUAL_PATTERNS = [/^你好[！!。\s]*$/, /^hello[!\s]*$/i, /^hi[!\s]*$/i, /你是谁/, /怎么使用这个问答系统/]
const COMPLEX_PATTERNS = [
  /比较|区别|差异|对比/,
  /总结|汇总|归纳|梳理/,
  /完整流程|整体流程|端到端/,
  /为什么|原因|排查|异常|失败怎么办/,
  /分别|所有|全部|多个|跨/,
  /生成.*报告.*回退|解读.*报告.*验证/,
]

export function routeModel(question: string, chunks: RetrievedChunk[]): ModelRoute {
  const simpleModel = process.env.ANTHROPIC_SIMPLE_MODEL || 'claude-haiku-4-5-20251001'
  const complexModel = process.env.ANTHROPIC_MODEL || 'claude-opus-4-7'

  if (isCasualQuestion(question) && chunks.length === 0) {
    return {
      model: simpleModel,
      kind: 'simple',
      reason: 'casual_or_system_question',
      enableThinking: false,
      maxTokens: 1024,
    }
  }

  const topScore = chunks[0]?.score ?? 0
  const uniqueSections = new Set(chunks.map((chunk) => chunk.sectionPath)).size
  const isLong = question.length > 120
  const hasComplexIntent = COMPLEX_PATTERNS.some((pattern) => pattern.test(question))
  const lowEvidence = chunks.length > 0 && topScore < 0.18
  const broadEvidence = uniqueSections >= 3

  if (isLong || hasComplexIntent || lowEvidence || broadEvidence) {
    return {
      model: complexModel,
      kind: 'complex',
      reason: [
        isLong ? 'long_question' : null,
        hasComplexIntent ? 'complex_intent' : null,
        lowEvidence ? 'low_retrieval_confidence' : null,
        broadEvidence ? 'multi_section_evidence' : null,
      ]
        .filter(Boolean)
        .join(','),
      enableThinking: process.env.ANTHROPIC_ENABLE_THINKING !== '0',
      maxTokens: 4096,
    }
  }

  return {
    model: simpleModel,
    kind: 'simple',
    reason: chunks.length > 0 ? 'focused_high_confidence_question' : 'simple_direct_question',
    enableThinking: false,
    maxTokens: 2048,
  }
}

export function isCasualQuestion(question: string) {
  const normalized = question.trim()
  return CASUAL_PATTERNS.some((pattern) => pattern.test(normalized))
}
