export type ChatHistoryItem = {
  role: 'user' | 'assistant'
  content: string
}

export type ChatMessageStatus = 'pending' | 'streaming' | 'success' | 'error' | 'aborted'

export type ChatThinkingState = {
  text: string
  status: 'idle' | 'streaming' | 'complete'
}

export type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  status: ChatMessageStatus
  thinking?: ChatThinkingState
  sources: ChatSource[]
  selectedModel?: string
  modelRouteReason?: string
  traceId?: string
  warning?: string
  error?: string
  retryable?: boolean
  requestId?: string
  deepThinking?: boolean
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
  thinking?: string
  sources: ChatSource[]
  traceId?: string
  selectedModel?: string
  modelRouteReason?: string
  warning?: string
  requestId?: string
  messageId?: string
}

export type ChatStreamMetadata = {
  sources: ChatSource[]
  selectedModel?: string
  modelRouteReason?: string
}

export type ChatStreamErrorCode =
  | 'invalid_request'
  | 'retrieval_failed'
  | 'llm_failed'
  | 'trace_failed'
  | 'aborted'
  | 'protocol_failed'
  | 'server_error'

export type ChatStreamEventBase = {
  requestId: string
  messageId: string
  sequence: number
}

export type ChatStreamEvent =
  | ({ type: 'start' } & ChatStreamEventBase)
  | ({ type: 'metadata' } & ChatStreamMetadata & ChatStreamEventBase)
  | ({ type: 'thinking_start' } & ChatStreamEventBase)
  | ({ type: 'thinking_delta'; delta: string } & ChatStreamEventBase)
  | ({ type: 'thinking_end'; thinking: string } & ChatStreamEventBase)
  | ({ type: 'text_delta'; delta: string } & ChatStreamEventBase)
  | ({ type: 'done'; response: ChatResponse } & ChatStreamEventBase)
  | ({ type: 'error'; code: ChatStreamErrorCode; message: string; retryable?: boolean } & ChatStreamEventBase)

export type ChatStreamPayload =
  | { type: 'start' }
  | ({ type: 'metadata' } & ChatStreamMetadata)
  | { type: 'thinking_start' }
  | { type: 'thinking_delta'; delta: string }
  | { type: 'thinking_end'; thinking: string }
  | { type: 'text_delta'; delta: string }
  | { type: 'done'; response: ChatResponse }
  | { type: 'error'; code: ChatStreamErrorCode; message: string; retryable?: boolean }

export type ChatRequest = {
  requestId: string
  messageId: string
  message: string
  history: ChatHistoryItem[]
  deepThinking: boolean
  regenerateOf?: string
}

export type ChatStreamEventType = ChatStreamEvent['type']
