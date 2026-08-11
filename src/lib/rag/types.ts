export type ParsedSection = {
  key: string
  parentKey: string | null
  level: number
  heading: string
  sectionPath: string
  ordinal: number
}

export type ParsedBlock = {
  kind: 'paragraph' | 'table' | 'image'
  text: string
  sectionKey: string
  sectionPath: string
  heading: string
  ordinal: number
}

export type ParsedDocument = {
  sections: ParsedSection[]
  blocks: ParsedBlock[]
  warnings: string[]
}

export type ChunkRecord = {
  id: string
  documentId: string
  sectionId: string | null
  chunkIndex: number
  sectionPath: string
  heading: string
  content: string
  contentWithContext: string
  paragraphStart: number
  paragraphEnd: number
  charStart: number
  charEnd: number
  tokenEstimate: number
}

export type RetrievedChunk = {
  id: string
  documentId: string
  documentName: string
  sectionPath: string
  heading: string
  content: string
  contentWithContext: string
  score: number
  vectorScore: number
  keywordScore: number
}

export type CitationSource = {
  marker: string
  chunkId: string
  documentName: string
  sectionPath: string
  heading: string
  excerpt: string
  content: string
  score: number
}
