import { query } from '../db/pool'
import { embedText, vectorToSql } from './embeddings'
import type { RetrievedChunk } from './types'

const DOMAIN_TERMS = [
  'OmicsOne',
  'NIFTY',
  'CNV-seq',
  'XOME',
  '携带者筛查',
  '新生儿筛查',
  '单分子地贫',
  '无创单病',
  '首页',
  '样本中心',
  '实验中心',
  '分析中心',
  '解读中心',
  '报告中心',
  '验证中心',
  '本地库',
  '统计中心',
  '数据管理',
  '配置中心',
  '系统管理',
  '个人设置',
  '导入',
  '导出',
  '删除',
  '编辑',
  '批量编辑',
  '报告生成',
  '重解析',
  '重分析',
  '专家服务',
  '任务转发',
  '医生意见',
  '质控',
  '验证',
  '样本',
  '任务',
  '报告',
]

type DbChunkRow = {
  id: string
  document_id: string
  document_name: string
  section_path: string
  heading: string | null
  content: string
  content_with_context: string
  vector_score?: number
}

type RetrieveOptions = {
  limit?: number
  vectorCandidates?: number
  keywordCandidates?: number
}

export async function retrieveRelevantChunks(question: string, options: RetrieveOptions = {}) {
  const limit = options.limit ?? 8
  const vectorCandidates = options.vectorCandidates ?? 18
  const keywordCandidates = options.keywordCandidates ?? 18
  const [vectorRows, keywordRows] = await Promise.all([
    retrieveByVector(question, vectorCandidates),
    retrieveByKeyword(question, keywordCandidates),
  ])

  const merged = new Map<string, RetrievedChunk>()

  vectorRows.forEach((row, index) => {
    const existing = merged.get(row.id)
    const vectorScore = Number(row.vector_score ?? 0)
    const rrf = 1 / (60 + index + 1)
    merged.set(row.id, {
      id: row.id,
      documentId: row.document_id,
      documentName: row.document_name,
      sectionPath: row.section_path,
      heading: row.heading ?? '',
      content: row.content,
      contentWithContext: row.content_with_context,
      score: (existing?.score ?? 0) + rrf + Math.max(vectorScore, 0) * 0.2,
      vectorScore: Math.max(existing?.vectorScore ?? 0, vectorScore),
      keywordScore: existing?.keywordScore ?? 0,
    })
  })

  const terms = extractSearchTerms(question)
  keywordRows.forEach((row, index) => {
    const existing = merged.get(row.id)
    const keywordScore = scoreKeywordMatch(row, terms)
    const rrf = 1 / (60 + index + 1)
    merged.set(row.id, {
      id: row.id,
      documentId: row.document_id,
      documentName: row.document_name,
      sectionPath: row.section_path,
      heading: row.heading ?? '',
      content: row.content,
      contentWithContext: row.content_with_context,
      score: (existing?.score ?? 0) + rrf + keywordScore * 0.15,
      vectorScore: existing?.vectorScore ?? 0,
      keywordScore: Math.max(existing?.keywordScore ?? 0, keywordScore),
    })
  })

  return diversify([...merged.values()].sort((left, right) => right.score - left.score), limit)
}

async function retrieveByVector(question: string, limit: number) {
  const embedding = await embedText(question)
  const result = await query<DbChunkRow & { vector_score: number }>(
    `SELECT
       c.id,
       c.document_id,
       d.filename AS document_name,
       c.section_path,
       c.heading,
       c.content,
       c.content_with_context,
       1 - (ce.embedding <=> $1::vector) AS vector_score
     FROM chunk_embeddings ce
     JOIN chunks c ON c.id = ce.chunk_id
     JOIN documents d ON d.id = c.document_id
     ORDER BY ce.embedding <=> $1::vector
     LIMIT $2`,
    [vectorToSql(embedding), limit],
  )

  return result.rows
}

async function retrieveByKeyword(question: string, limit: number) {
  const terms = extractSearchTerms(question)
  if (terms.length === 0) return []

  const patterns = terms.map((term) => `%${escapeLike(term)}%`)
  const result = await query<DbChunkRow>(
    `SELECT
       c.id,
       c.document_id,
       d.filename AS document_name,
       c.section_path,
       c.heading,
       c.content,
       c.content_with_context
     FROM chunks c
     JOIN documents d ON d.id = c.document_id
     WHERE c.section_path ILIKE ANY($1::text[])
        OR COALESCE(c.heading, '') ILIKE ANY($1::text[])
        OR c.content ILIKE ANY($1::text[])
     ORDER BY c.chunk_index ASC
     LIMIT $2`,
    [patterns, limit],
  )

  return result.rows
}

export function extractSearchTerms(question: string) {
  const terms = new Set<string>()

  for (const term of DOMAIN_TERMS) {
    if (question.includes(term)) terms.add(term)
  }

  for (const match of question.matchAll(/[A-Za-z0-9][A-Za-z0-9_+./-]{1,}/g)) {
    terms.add(match[0])
  }

  for (const match of question.matchAll(/[一-鿿]{2,6}/g)) {
    const value = match[0]
    if (value.length <= 6) terms.add(value)
  }

  return [...terms].slice(0, 16)
}

function scoreKeywordMatch(row: DbChunkRow, terms: string[]) {
  const haystack = `${row.section_path}\n${row.heading ?? ''}\n${row.content}`.toLowerCase()
  let score = 0

  for (const term of terms) {
    const lowerTerm = term.toLowerCase()
    if (haystack.includes(lowerTerm)) score += DOMAIN_TERMS.includes(term) ? 2 : 1
  }

  return score
}

function diversify(chunks: RetrievedChunk[], limit: number) {
  const selected: RetrievedChunk[] = []
  const sectionCounts = new Map<string, number>()

  for (const chunk of chunks) {
    const count = sectionCounts.get(chunk.sectionPath) ?? 0
    if (count >= 2 && selected.length < Math.ceil(limit * 0.75)) continue

    selected.push(chunk)
    sectionCounts.set(chunk.sectionPath, count + 1)
    if (selected.length >= limit) return selected
  }

  for (const chunk of chunks) {
    if (selected.some((item) => item.id === chunk.id)) continue
    selected.push(chunk)
    if (selected.length >= limit) break
  }

  return selected
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`)
}
