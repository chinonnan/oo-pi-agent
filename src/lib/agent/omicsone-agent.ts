import { randomUUID } from 'node:crypto'
import { query } from '../db/pool'
import { generateClaudeText } from '../llm/anthropic'
import { isCasualQuestion, routeModel } from '../llm/model-router'
import { buildSourceContext, createCitationSources, validateCitations } from '../rag/citations'
import { retrieveRelevantChunks } from '../rag/retriever'
import type { CitationSource } from '../rag/types'
import type { ChatHistoryItem, ChatResponse } from '../shared/chat'

type AnswerQuestionInput = {
  message: string
  history?: ChatHistoryItem[]
}

const KNOWLEDGE_SYSTEM_PROMPT = `你是 OmicsOne 系统知识库问答助手。

规则：
1. 只能基于用户问题中提供的 <S1>、<S2> 等来源片段回答。
2. 使用中文回答，除非用户明确要求其他语言。
3. 每个关键事实、操作步骤、限制条件后都要标注来源，例如 [S1]。
4. 如果来源片段不足以回答，直接说明“知识库未找到明确说明”，不要编造。
5. 引用标记必须来自已提供的来源，不要创建 [S9] 这类不存在的来源。
6. 操作类问题优先用步骤列表；概念类问题优先简洁解释。`

const DIRECT_SYSTEM_PROMPT = `你是 OmicsOne 知识库问答系统的助手。用中文简洁回答。不要编造 OmicsOne 手册内容；如果用户问具体手册知识，应提示需要先完成知识库检索。`

export async function answerQuestion({ message }: AnswerQuestionInput): Promise<ChatResponse> {
  const trimmed = message.trim()
  const casual = isCasualQuestion(trimmed)
  const chunks = casual ? [] : await retrieveRelevantChunks(trimmed)

  if (!casual && chunks.length === 0) {
    const answer = '知识库未找到明确说明。请确认文档已完成入库，或换一种更具体的问法。'
    const traceId = await saveTrace({
      question: trimmed,
      rewrittenQuery: trimmed,
      selectedModel: 'none',
      routeReason: 'no_retrieval_results',
      retrievedChunkIds: [],
      answer,
      warning: 'no_retrieval_results',
      sources: [],
    })
    return { answer, sources: [], traceId, selectedModel: 'none', modelRouteReason: 'no_retrieval_results' }
  }

  const route = routeModel(trimmed, chunks)
  const sources = createCitationSources(chunks)
  const requiresCitation = sources.length > 0
  const { system, user } = buildPrompt(trimmed, sources)
  const { text } = await generateClaudeText({
    model: route.model,
    maxTokens: route.maxTokens,
    system,
    user,
    enableThinking: route.enableThinking,
  })
  const validated = validateCitations(text, sources, requiresCitation)
  const traceId = await saveTrace({
    question: trimmed,
    rewrittenQuery: trimmed,
    selectedModel: route.model,
    routeReason: route.reason,
    retrievedChunkIds: chunks.map((chunk) => chunk.id),
    answer: validated.answer,
    warning: validated.warning,
    sources,
  })

  return {
    answer: validated.answer,
    sources,
    traceId,
    selectedModel: route.model,
    modelRouteReason: route.reason,
    warning: validated.warning,
  }
}

function buildPrompt(question: string, sources: CitationSource[]) {
  if (sources.length === 0) {
    return { system: DIRECT_SYSTEM_PROMPT, user: question }
  }

  return {
    system: KNOWLEDGE_SYSTEM_PROMPT,
    user: `用户问题：${question}

可用来源：
${buildSourceContext(sources)}

请基于以上来源回答，并使用 [S1] 这样的引用标注。`,
  }
}

async function saveTrace(input: {
  question: string
  rewrittenQuery: string
  selectedModel: string
  routeReason: string
  retrievedChunkIds: string[]
  answer: string
  warning?: string
  sources: CitationSource[]
}) {
  const traceId = randomUUID()
  await query(
    `INSERT INTO qa_traces (
      id,
      question,
      rewritten_query,
      selected_model,
      model_route_reason,
      retrieved_chunk_ids,
      answer,
      warning
    ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
    [
      traceId,
      input.question,
      input.rewrittenQuery,
      input.selectedModel,
      input.routeReason,
      JSON.stringify(input.retrievedChunkIds),
      input.answer,
      input.warning ?? null,
    ],
  )

  for (const source of input.sources) {
    await query(
      `INSERT INTO qa_citations (id, trace_id, marker, chunk_id, verified)
       VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), traceId, source.marker, source.chunkId, true],
    )
  }

  return traceId
}
