import type { ChunkRecord, ParsedBlock } from './types'

type ChunkDocumentInput = {
  documentId: string
  sectionIdByKey: Map<string, string>
  blocks: ParsedBlock[]
  targetChars?: number
  overlapChars?: number
}

export function chunkDocument({
  documentId,
  sectionIdByKey,
  blocks,
  targetChars = 900,
  overlapChars = 160,
}: ChunkDocumentInput) {
  const chunks: ChunkRecord[] = []
  const grouped = groupBySection(blocks)

  for (const sectionBlocks of grouped.values()) {
    const sectionText = sectionBlocks.map((block) => block.text).filter(Boolean).join('\n\n')
    if (!sectionText.trim()) continue

    const firstBlock = sectionBlocks[0]
    const sectionId = sectionIdByKey.get(firstBlock.sectionKey) ?? null
    let start = 0

    while (start < sectionText.length) {
      const end = Math.min(start + targetChars, sectionText.length)
      const content = sectionText.slice(start, end).trim()
      if (!content) break

      const paragraphStart = firstBlock.ordinal
      const paragraphEnd = sectionBlocks[sectionBlocks.length - 1].ordinal
      const chunkIndex = chunks.length
      const contentWithContext = [
        `章节路径：${firstBlock.sectionPath}`,
        `章节标题：${firstBlock.heading}`,
        '',
        content,
      ].join('\n')

      chunks.push({
        id: '',
        documentId,
        sectionId,
        chunkIndex,
        sectionPath: firstBlock.sectionPath,
        heading: firstBlock.heading,
        content,
        contentWithContext,
        paragraphStart,
        paragraphEnd,
        charStart: start,
        charEnd: end,
        tokenEstimate: estimateTokens(contentWithContext),
      })

      if (end >= sectionText.length) break
      start = Math.max(end - overlapChars, start + 1)
    }
  }

  return chunks
}

function groupBySection(blocks: ParsedBlock[]) {
  const grouped = new Map<string, ParsedBlock[]>()

  for (const block of blocks) {
    const list = grouped.get(block.sectionKey) ?? []
    list.push(block)
    grouped.set(block.sectionKey, list)
  }

  return grouped
}

function estimateTokens(text: string) {
  return Math.ceil(text.length / 2)
}
