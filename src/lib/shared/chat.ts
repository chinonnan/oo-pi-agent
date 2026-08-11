export type ChatHistoryItem = {
  role: 'user' | 'assistant'
  content: string
}

export type ChatSource = {
  marker: string
  chunkId: string
  documentName: string
  sectionPath: string
  heading: string
  excerpt: string
  content: string
  score: number
}

export type ChatResponse = {
  answer: string
  sources: ChatSource[]
  traceId?: string
  selectedModel?: string
  modelRouteReason?: string
  warning?: string
}
