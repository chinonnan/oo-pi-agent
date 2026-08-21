export type ChatHistoryItem = {
  role: 'user' | 'assistant'
  content: string
}

export type ChatMessageStatus = 'pending' | 'streaming' | 'success' | 'error' | 'aborted'

export type ChatThinkingState = {
  text: string
  status: 'idle' | 'streaming' | 'complete'
}

export type ChatAnswerState = {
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

export const MAX_ANSWER_VERSIONS = 30

export type ChatAnswerVersion = ChatAnswerState & {
  id: string
}

export type ChatMessage = ChatAnswerState & {
  id: string
  role: 'user' | 'assistant'
  answerVersions?: ChatAnswerVersion[]
  activeAnswerIndex?: number
}

export function createAnswerVersion(message: ChatMessage, id = message.id): ChatAnswerVersion {
  return {
    id,
    content: message.content,
    status: message.status,
    thinking: message.thinking,
    sources: message.sources,
    selectedModel: message.selectedModel,
    modelRouteReason: message.modelRouteReason,
    traceId: message.traceId,
    warning: message.warning,
    error: message.error,
    retryable: message.retryable,
    requestId: message.requestId,
    deepThinking: message.deepThinking,
  }
}

export function getActiveAnswerVersion(message: ChatMessage) {
  const versions = message.answerVersions
  if (!versions?.length) return null

  const requestedIndex = message.activeAnswerIndex
  const index = typeof requestedIndex === 'number'
    && Number.isInteger(requestedIndex)
    && requestedIndex >= 0
    && requestedIndex < versions.length
    ? requestedIndex
    : versions.length - 1

  return { index, version: versions[index] }
}

export function applyAnswerState(message: ChatMessage, answer: ChatAnswerState): ChatMessage {
  return {
    ...message,
    content: answer.content,
    status: answer.status,
    thinking: answer.thinking,
    sources: answer.sources,
    selectedModel: answer.selectedModel,
    modelRouteReason: answer.modelRouteReason,
    traceId: answer.traceId,
    warning: answer.warning,
    error: answer.error,
    retryable: answer.retryable,
    requestId: answer.requestId,
    deepThinking: answer.deepThinking,
  }
}

export function applyAnswerVersion(
  message: ChatMessage,
  versions: ChatAnswerVersion[],
  activeAnswerIndex: number,
): ChatMessage {
  const version = versions[activeAnswerIndex]
  if (!version) return message

  return {
    ...applyAnswerState(message, version),
    answerVersions: versions,
    activeAnswerIndex,
  }
}

export function updateAnswerVersion(
  message: ChatMessage,
  versionId: string,
  updater: (version: ChatAnswerVersion) => ChatAnswerVersion,
): ChatMessage {
  const versions = message.answerVersions
  if (!versions?.length) return message

  const versionIndex = versions.findIndex((version) => version.id === versionId)
  if (versionIndex < 0) return message

  const nextVersions = versions.map((version, index) => (index === versionIndex ? updater(version) : version))
  const active = getActiveAnswerVersion(message)
  return active?.index === versionIndex
    ? applyAnswerVersion(message, nextVersions, versionIndex)
    : { ...message, answerVersions: nextVersions }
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

export const CONVERSATION_OWNER_HEADER = 'X-OmicsOne-Owner-Id'

export type ConversationSummary = {
  id: string
  title: string
  messageCount: number
  createdAt: string
  updatedAt: string
}

export type ConversationDetail = ConversationSummary & {
  messages: ChatMessage[]
}

export type ConversationSnapshot = {
  title: string
  messages: ChatMessage[]
}

export type ConversationListResponse = {
  conversations: ConversationSummary[]
}
