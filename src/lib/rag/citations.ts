import type { CitationSource, RetrievedChunk } from './types'

export function createCitationSources(chunks: RetrievedChunk[]): CitationSource[] {
  return chunks.map((chunk, index) => ({
    marker: `S${index + 1}`,
    chunkId: chunk.id,
    documentName: chunk.documentName,
    sectionPath: chunk.sectionPath,
    heading: chunk.heading,
    excerpt: createExcerpt(chunk.content),
    content: chunk.content,
    score: Number(chunk.score.toFixed(4)),
  }))
}

export function buildSourceContext(sources: CitationSource[]) {
  return sources
    .map(
      (source) => `<${source.marker} chunkId="${source.chunkId}" section="${source.sectionPath}">
${source.content}
</${source.marker}>`,
    )
    .join('\n\n')
}

export function validateCitations(answer: string, sources: CitationSource[], requireCitation: boolean) {
  const knownMarkers = new Set(sources.map((source) => source.marker))
  let warning: string | undefined
  let sanitized = answer.replace(/\[(S\d+)\]/g, (match, marker: string) => {
    if (knownMarkers.has(marker)) return match
    warning = `答案包含未知引用 ${marker}，已移除。`
    return ''
  })

  const hasKnownCitation = [...knownMarkers].some((marker) => sanitized.includes(`[${marker}]`))
  if (requireCitation && sources.length > 0 && !hasKnownCitation) {
    sanitized = `${sanitized.trim()} [${sources[0].marker}]`
    warning = warning ?? '模型未返回引用标注，已追加最相关来源。'
  }

  return { answer: sanitized.trim(), warning }
}

export function hasCitationMarker(value: string) {
  return /\[S\d+\]/.test(value)
}

function createExcerpt(content: string) {
  const compact = content.replace(/\s+/g, ' ').trim()
  if (compact.length <= 220) return compact
  return `${compact.slice(0, 220)}...`
}
