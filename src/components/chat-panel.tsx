'use client'

import { BulbOutlined, StopOutlined } from '@ant-design/icons'
import { Bubble, Prompts, Sender, Welcome } from '@ant-design/x'
import { Button, Space, Switch, Typography } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { ChatMessageBubble } from './chat-message'
import { ConversationSidebar } from './conversation-sidebar'
import { SourceDetailsDrawer } from './source-details-drawer'
import {
  applyAnswerState,
  applyAnswerVersion,
  CONVERSATION_OWNER_HEADER,
  createAnswerVersion,
  getActiveAnswerVersion,
  MAX_ANSWER_VERSIONS,
  updateAnswerVersion,
  type ChatAnswerState,
  type ChatMessage,
  type ChatRequest,
  type ChatSource,
  type ChatStreamEvent,
  type ConversationDetail,
  type ConversationListResponse,
  type ConversationSummary,
} from '@/lib/shared/chat'

const PROMPT_ITEMS = [
  { key: 'projects', label: '检测项目', description: '当前支持哪些检测项目？' },
  { key: 'samples', label: '样本中心', description: '样本中心如何导入样本？' },
  { key: 'cnv', label: 'CNV-seq', description: 'CNV-seq 解读中心有哪些操作？' },
  { key: 'xome', label: 'XOME 解读', description: 'XOME 解读中心如何新建解读任务？' },
]

const DEFAULT_CHAT_API = '/pi-agent/api/chat'
const DEFAULT_CONVERSATIONS_API = '/pi-agent/api/conversations'
const ANONYMOUS_OWNER_STORAGE_KEY = 'omicsone-ai-conversation-owner'
const SESSION_LIMIT_MESSAGE = '当前会话次数已达到上限，请新建会话'

type SaveQueue = Map<string, Promise<void>>
type RequestTarget = { messageId: string; versionId?: string }
type RequestMode = 'append' | 'version' | 'retry'

type StartRequestOptions = {
  mode?: RequestMode
  assistantId?: string
  regenerateOf?: string
}

export type ChatPanelProps = {
  embedded?: boolean
  apiEndpoint?: string
  conversationsEndpoint?: string
  ownerId?: string
  portalContainer?: HTMLElement | null
}

export function ChatPanel({
  embedded = false,
  apiEndpoint = DEFAULT_CHAT_API,
  conversationsEndpoint = DEFAULT_CONVERSATIONS_API,
  ownerId,
  portalContainer,
}: ChatPanelProps = {}) {
  const [messages, setMessagesState] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [deepThinking, setDeepThinking] = useState(true)
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null)
  const [selectedSource, setSelectedSource] = useState<ChatSource | null>(null)
  const [resolvedOwnerId, setResolvedOwnerId] = useState<string | null>(ownerId?.trim() || null)
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null)
  const [sidebarExpanded, setSidebarExpanded] = useState(true)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [conversationLoading, setConversationLoading] = useState(false)
  const [conversationError, setConversationError] = useState<string | null>(null)
  const activeController = useRef<AbortController | null>(null)
  const activeRequestTarget = useRef<RequestTarget | null>(null)
  const shellRef = useRef<HTMLElement | null>(null)
  const sidebarSizeInitialized = useRef(false)
  const activeConversationIdRef = useRef<string | null>(null)
  const conversationTitleRef = useRef<string | null>(null)
  const messagesRef = useRef<ChatMessage[]>([])
  const saveQueues = useRef<SaveQueue>(new Map())
  const mounted = useRef(true)
  const previousOwnerId = useRef<string | null>(null)

  const busy = activeRequestId !== null
  const navigationDisabled = busy || conversationLoading

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      activeController.current?.abort()
    }
  }, [])

  useEffect(() => {
    const shell = shellRef.current
    if (!shell || sidebarSizeInitialized.current) return

    sidebarSizeInitialized.current = true
    setSidebarExpanded(shell.clientWidth > 700)
  }, [])

  useEffect(() => {
    const providedOwnerId = ownerId?.trim()
    let nextOwnerId: string

    if (providedOwnerId) {
      nextOwnerId = providedOwnerId
    } else {
      try {
        nextOwnerId = window.localStorage.getItem(ANONYMOUS_OWNER_STORAGE_KEY) ?? crypto.randomUUID()
        window.localStorage.setItem(ANONYMOUS_OWNER_STORAGE_KEY, nextOwnerId)
      } catch {
        nextOwnerId = crypto.randomUUID()
      }
    }

    queueMicrotask(() => {
      if (mounted.current) setResolvedOwnerId(nextOwnerId)
    })
  }, [ownerId])

  useEffect(() => {
    if (!resolvedOwnerId) return

    let cancelled = false
    const ownerChanged = Boolean(previousOwnerId.current && previousOwnerId.current !== resolvedOwnerId)
    previousOwnerId.current = resolvedOwnerId

    queueMicrotask(() => {
      if (cancelled) return

      if (ownerChanged) {
        activeController.current?.abort()
        activeController.current = null
        activeRequestTarget.current = null
        activeConversationIdRef.current = null
        conversationTitleRef.current = null
        messagesRef.current = []
        setActiveRequestId(null)
        setConversationLoading(false)
        setActiveConversationId(null)
        setMessagesState([])
        setInput('')
        setSelectedSource(null)
        setConversations([])
      }
      setHistoryLoading(true)
      setConversationError(null)
    })

    void fetchConversationList(conversationsEndpoint, resolvedOwnerId)
      .then((items) => {
        if (!cancelled) setConversations(items)
      })
      .catch((error) => {
        if (!cancelled) setConversationError(toErrorMessage(error, '历史会话加载失败'))
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [conversationsEndpoint, resolvedOwnerId])

  function replaceMessages(nextMessages: ChatMessage[]) {
    messagesRef.current = nextMessages
    if (mounted.current) setMessagesState(nextMessages)
    return nextMessages
  }

  function updateMessages(updater: (current: ChatMessage[]) => ChatMessage[]) {
    return replaceMessages(updater(messagesRef.current))
  }

  function resetConversation() {
    if (busy) return

    activeConversationIdRef.current = null
    conversationTitleRef.current = null
    setActiveConversationId(null)
    replaceMessages([])
    setInput('')
    setSelectedSource(null)
    setConversationError(null)
  }

  function enqueueConversationSave(conversationId: string, title: string, nextMessages: ChatMessage[]) {
    if (!resolvedOwnerId) return Promise.resolve()

    const saveOwnerId = resolvedOwnerId
    const requestBody = JSON.stringify({ title, messages: nextMessages })
    const previous = saveQueues.current.get(conversationId) ?? Promise.resolve()
    setConversationError(null)
    const task = previous
      .catch(() => undefined)
      .then(async () => {
        const response = await fetch(conversationUrl(conversationsEndpoint, conversationId), {
          method: 'PUT',
          headers: conversationHeaders(saveOwnerId, true),
          body: requestBody,
        })
        if (!response.ok) throw new Error(await readApiError(response, '历史会话保存失败'))

        const detail = await response.json() as ConversationDetail
        if (mounted.current && previousOwnerId.current === saveOwnerId) {
          setConversations((current) => upsertConversation(current, detail))
        }
      })
      .catch((error) => {
        if (mounted.current && previousOwnerId.current === saveOwnerId) {
          setConversationError(toErrorMessage(error, '历史会话保存失败'))
        }
        throw error
      })
      .finally(() => {
        if (saveQueues.current.get(conversationId) === task) {
          saveQueues.current.delete(conversationId)
        }
      })

    saveQueues.current.set(conversationId, task)
    return task
  }

  async function selectConversation(conversationId: string) {
    if (navigationDisabled || conversationId === activeConversationIdRef.current || !resolvedOwnerId) return

    const selectedOwnerId = resolvedOwnerId
    setConversationLoading(true)
    setConversationError(null)

    try {
      const currentConversationId = activeConversationIdRef.current
      if (currentConversationId) {
        await saveQueues.current.get(currentConversationId)?.catch(() => undefined)
      }
      await saveQueues.current.get(conversationId)?.catch(() => undefined)

      const response = await fetch(conversationUrl(conversationsEndpoint, conversationId), {
        headers: conversationHeaders(selectedOwnerId),
        cache: 'no-store',
      })
      if (!response.ok) throw new Error(await readApiError(response, '会话加载失败'))

      const detail = await response.json() as ConversationDetail
      if (previousOwnerId.current !== selectedOwnerId) return

      activeConversationIdRef.current = detail.id
      conversationTitleRef.current = detail.title
      setActiveConversationId(detail.id)
      replaceMessages(detail.messages)
      setInput('')
      setSelectedSource(null)
      setConversationError(null)
      setConversations((current) => upsertConversation(current, detail))
    } catch (error) {
      if (previousOwnerId.current === selectedOwnerId) {
        setConversationError(toErrorMessage(error, '会话加载失败'))
      }
    } finally {
      if (mounted.current && previousOwnerId.current === selectedOwnerId) {
        setConversationLoading(false)
      }
    }
  }

  async function submit(nextInput?: string) {
    const content = (nextInput ?? input).trim()
    if (!content || busy || !resolvedOwnerId) return

    setInput('')
    await startRequest(content)
  }

  async function startRequest(content: string, options: StartRequestOptions = {}) {
    const currentMessages = messagesRef.current
    const mode = options.mode ?? 'append'
    const requestId = crypto.randomUUID()
    const assistantId = options.assistantId ?? crypto.randomUUID()
    const requestSetup = prepareRequestMessages(currentMessages, content, assistantId, requestId, mode, deepThinking)
    if (!requestSetup) return

    const { history, nextMessages, target } = requestSetup
    const conversationId = activeConversationIdRef.current ?? crypto.randomUUID()
    const title = conversationTitleRef.current ?? createConversationTitle(content)

    activeConversationIdRef.current = conversationId
    conversationTitleRef.current = title
    setActiveConversationId(conversationId)
    replaceMessages(nextMessages)
    setConversations((current) => upsertOptimisticConversation(current, conversationId, title, nextMessages.length))
    void enqueueConversationSave(conversationId, title, nextMessages).catch(() => undefined)

    const controller = new AbortController()
    activeController.current = controller
    activeRequestTarget.current = target
    setActiveRequestId(requestId)

    const body: ChatRequest = {
      requestId,
      messageId: assistantId,
      message: content,
      history,
      deepThinking,
      regenerateOf: options.regenerateOf,
    }

    try {
      const result = await fetch(apiEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      if (!result.ok) {
        const data = await result.json().catch(() => null)
        if (isHistoryLimitError(data)) {
          const savedMessages = patchRequestTarget(target, {
            status: 'error',
            error: SESSION_LIMIT_MESSAGE,
            retryable: false,
          })
          void enqueueConversationSave(conversationId, title, savedMessages).catch(() => undefined)
          return
        }
        throw new Error(data?.error ?? '请求失败')
      }
      if (!result.body) throw new Error('回答流不可用')

      const reader = result.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let finished = false
      let lastSequence = -1

      const processEvent = (event: ChatStreamEvent) => {
        if (event.requestId !== requestId || event.messageId !== assistantId || event.sequence <= lastSequence) return
        lastSequence = event.sequence

        switch (event.type) {
          case 'start':
            patchRequestTarget(target, { status: 'streaming' })
            break
          case 'metadata':
            patchRequestTarget(target, {
              status: 'streaming',
              sources: event.sources,
              selectedModel: event.selectedModel,
              modelRouteReason: event.modelRouteReason,
            })
            break
          case 'thinking_start':
            patchRequestTarget(target, { thinking: { text: '', status: 'streaming' }, status: 'streaming' })
            break
          case 'thinking_delta':
            updateRequestTarget(target, (answer) => ({
              status: 'streaming',
              thinking: { text: `${answer.thinking?.text ?? ''}${event.delta}`, status: 'streaming' },
            }))
            break
          case 'thinking_end':
            patchRequestTarget(target, { thinking: { text: event.thinking, status: 'complete' } })
            break
          case 'text_delta':
            updateRequestTarget(target, (answer) => ({ content: answer.content + event.delta, status: 'streaming' }))
            break
          case 'done': {
            finished = true
            const savedMessages = patchRequestTarget(target, {
              content: event.response.answer,
              thinking: event.response.thinking ? { text: event.response.thinking, status: 'complete' } : undefined,
              sources: event.response.sources,
              selectedModel: event.response.selectedModel,
              modelRouteReason: event.response.modelRouteReason,
              warning: event.response.warning,
              traceId: event.response.traceId,
              requestId,
              status: 'success',
              error: undefined,
              retryable: undefined,
            })
            void enqueueConversationSave(conversationId, title, savedMessages).catch(() => undefined)
            break
          }
          case 'error': {
            finished = true
            const savedMessages = patchRequestTarget(target, {
              status: event.code === 'aborted' ? 'aborted' : 'error',
              error: event.message,
              retryable: event.retryable,
            })
            void enqueueConversationSave(conversationId, title, savedMessages).catch(() => undefined)
            break
          }
        }
      }

      const processSseBlock = (block: string) => {
        const data = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice('data:'.length).trimStart())
          .join('\n')
        if (data) processEvent(JSON.parse(data) as ChatStreamEvent)
      }

      while (true) {
        const { value, done } = await reader.read()
        buffer += decoder.decode(value, { stream: !done })
        const blocks = buffer.split(/\r?\n\r?\n/)
        buffer = blocks.pop() ?? ''
        for (const block of blocks) if (block.trim()) processSseBlock(block)
        if (done) break
      }
      if (buffer.trim()) processSseBlock(buffer)
      if (!finished) throw new Error('回答流意外中断')
    } catch (error) {
      const savedMessages = controller.signal.aborted
        ? patchRequestTarget(target, { status: 'aborted', error: '回答已停止' })
        : patchRequestTarget(target, {
            status: 'error',
            error: error instanceof Error ? error.message : '请求失败',
            retryable: true,
          })
      void enqueueConversationSave(conversationId, title, savedMessages).catch(() => undefined)
    } finally {
      if (activeController.current === controller) activeController.current = null
      if (sameRequestTarget(activeRequestTarget.current, target)) activeRequestTarget.current = null
      if (mounted.current) {
        setActiveRequestId((current) => (current === requestId ? null : current))
      }
    }
  }

  function updateRequestTarget(target: RequestTarget, updater: (answer: ChatAnswerState) => Partial<ChatAnswerState>) {
    return updateMessages((current) => current.map((message) => {
      if (message.id !== target.messageId) return message
      if (target.versionId) {
        return updateAnswerVersion(message, target.versionId, (version) => ({ ...version, ...updater(version) }))
      }
      return applyAnswerState(message, { ...message, ...updater(message) })
    }))
  }

  function patchRequestTarget(target: RequestTarget, patch: Partial<ChatAnswerState>) {
    return updateRequestTarget(target, () => patch)
  }

  function stopRequest() {
    const target = activeRequestTarget.current
    activeController.current?.abort()
    if (target && activeConversationIdRef.current && conversationTitleRef.current) {
      const savedMessages = patchRequestTarget(target, { status: 'aborted', error: '回答已停止' })
      void enqueueConversationSave(activeConversationIdRef.current, conversationTitleRef.current, savedMessages).catch(() => undefined)
    }
  }

  function regenerate(messageId: string) {
    const currentMessages = messagesRef.current
    const assistantIndex = currentMessages.findIndex((message) => message.id === messageId)
    const userMessage = assistantIndex > 0 ? currentMessages[assistantIndex - 1] : null
    const assistant = currentMessages[assistantIndex]
    if (!assistant || !userMessage || userMessage.role !== 'user' || busy) return

    const isLastAnswer = assistantIndex === currentMessages.length - 1
    const mode: RequestMode = !isLastAnswer
      ? 'append'
      : assistant.status === 'error'
        ? 'retry'
        : 'version'

    if (mode === 'version' && (assistant.answerVersions?.length ?? 1) >= MAX_ANSWER_VERSIONS) {
      setConversationError(`每条回答最多保留 ${MAX_ANSWER_VERSIONS} 个版本`)
      return
    }

    void startRequest(userMessage.content, {
      mode,
      assistantId: mode === 'append' ? undefined : messageId,
      regenerateOf: assistant.traceId,
    })
  }

  function selectAnswerVersion(messageId: string, answerIndex: number) {
    const message = messagesRef.current.find((item) => item.id === messageId)
    if (!message?.answerVersions?.[answerIndex] || message.activeAnswerIndex === answerIndex) return

    const nextMessages = updateMessages((current) => current.map((item) => (
      item.id === messageId ? applyAnswerVersion(item, item.answerVersions!, answerIndex) : item
    )))
    setSelectedSource(null)

    const conversationId = activeConversationIdRef.current
    const title = conversationTitleRef.current
    if (conversationId && title) {
      void enqueueConversationSave(conversationId, title, nextMessages).catch(() => undefined)
    }
  }

  function selectSource(messageId: string, marker: string) {
    const message = messagesRef.current.find((item) => item.id === messageId)
    const source = message?.sources.find((item) => item.marker === marker)
    if (source) setSelectedSource(source)
  }

  return (
    <section ref={shellRef} className={`chat-shell ${embedded ? 'chat-shell-embedded' : ''} ${messages.length > 0 ? 'chat-shell-active' : ''}`}>
      <ConversationSidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        expanded={sidebarExpanded}
        loading={historyLoading || conversationLoading}
        error={conversationError}
        busy={navigationDisabled}
        onToggle={() => setSidebarExpanded((current) => !current)}
        onNewConversation={resetConversation}
        onSelectConversation={(conversationId) => void selectConversation(conversationId)}
      />

      <div className="chat-main">
        {!embedded ? (
          <header className="chat-topbar">
            <div className="brand-mark">✦</div>
            <div>
              <Typography.Title level={4}>OmicsOne AI 助理</Typography.Title>
              <Typography.Text type="secondary">知识库问答与操作指引</Typography.Text>
            </div>
          </header>
        ) : null}

        <div className="chat-content">
          {messages.length === 0 ? (
            <div className="welcome-panel">
              <Welcome
                variant="borderless"
                title={<span>你好，我是 <strong>OmicsOne AI 助理</strong></span>}
                description="基于 OmicsOne 使用手册，为你检索资料、解释功能和梳理操作流程。"
              />
              <Prompts
                title="你可以这样问"
                items={PROMPT_ITEMS}
                wrap
                onItemClick={({ data }) => void submit(data.description as string)}
              />
            </div>
          ) : (
            <Bubble.List
              items={messages.map((message) => ({
                key: message.id,
                role: message.role === 'user' ? 'user' : 'ai',
                content: message.role === 'user' ? message.content : (
                  <ChatMessageBubble
                    message={message}
                    onRegenerate={regenerate}
                    onAnswerVersionChange={selectAnswerVersion}
                    onSourceSelect={selectSource}
                  />
                ),
              }))}
              autoScroll
              role={{
                user: { placement: 'end', variant: 'filled', shape: 'round' },
                ai: {
                  placement: 'start',
                  variant: 'borderless',
                  avatar: <span className="assistant-avatar" aria-hidden="true">✦</span>,
                },
              }}
              className="message-list"
            />
          )}
        </div>

        <div className="composer-wrap">
          <Sender
            value={input}
            onChange={setInput}
            onSubmit={(message) => void submit(message)}
            onCancel={stopRequest}
            loading={busy}
            submitType="enter"
            placeholder="请将您遇到的问题告诉我，使用 Ctrl + Enter 换行"
            autoSize={{ minRows: 2, maxRows: 6 }}
            footer={(_, { components: { SendButton } }) => (
              <div className="sender-footer">
                <Space>
                  <Switch checked={deepThinking} onChange={setDeepThinking} checkedChildren={<BulbOutlined />} unCheckedChildren={<BulbOutlined />} />
                  <Typography.Text type="secondary">深度思考</Typography.Text>
                  {busy ? <Typography.Text type="secondary">正在生成回答…</Typography.Text> : null}
                </Space>
                <SendButton
                  type="primary"
                  shape="round"
                  disabled={busy || !resolvedOwnerId || !input.trim()}
                >
                  发送
                </SendButton>
              </div>
            )}
            suffix={busy ? <Button type="text" icon={<StopOutlined />} onClick={stopRequest} /> : false}
          />
          <Typography.Text type="secondary" className="disclaimer">内容由 AI 生成，仅供参考，请依据此判断及操作均由您自行承担责任。</Typography.Text>
        </div>

        <SourceDetailsDrawer
          source={selectedSource}
          open={Boolean(selectedSource)}
          onClose={() => setSelectedSource(null)}
          container={portalContainer}
        />
      </div>
    </section>
  )
}

function createAssistantMessage(id: string, requestId: string, deepThinking: boolean): ChatMessage {
  return {
    id,
    role: 'assistant',
    content: '',
    status: 'pending',
    sources: [],
    requestId,
    deepThinking,
  }
}

function prepareRequestMessages(
  currentMessages: ChatMessage[],
  content: string,
  assistantId: string,
  requestId: string,
  mode: RequestMode,
  deepThinking: boolean,
) {
  const pendingAssistant = createAssistantMessage(assistantId, requestId, deepThinking)

  if (mode === 'append') {
    return {
      history: toHistory(currentMessages),
      nextMessages: [
        ...currentMessages,
        { id: crypto.randomUUID(), role: 'user' as const, content, status: 'success' as const, sources: [] },
        pendingAssistant,
      ],
      target: { messageId: assistantId } satisfies RequestTarget,
    }
  }

  const assistantIndex = currentMessages.findIndex((message) => message.id === assistantId)
  const userIndex = assistantIndex - 1
  if (assistantIndex < 0 || userIndex < 0 || currentMessages[userIndex]?.role !== 'user') return null

  const assistant = currentMessages[assistantIndex]
  let nextAssistant: ChatMessage
  let target: RequestTarget

  if (mode === 'version') {
    const answerVersions = assistant.answerVersions?.length
      ? assistant.answerVersions
      : [createAnswerVersion(assistant)]
    const nextVersion = createAnswerVersion(pendingAssistant, requestId)
    const nextVersions = [...answerVersions, nextVersion]
    nextAssistant = applyAnswerVersion(assistant, nextVersions, nextVersions.length - 1)
    target = { messageId: assistantId, versionId: nextVersion.id }
  } else {
    const active = getActiveAnswerVersion(assistant)
    if (active) {
      const nextVersion = createAnswerVersion(pendingAssistant, active.version.id)
      const nextVersions = assistant.answerVersions!.map((version, index) => (
        index === active.index ? nextVersion : version
      ))
      nextAssistant = applyAnswerVersion(assistant, nextVersions, active.index)
      target = { messageId: assistantId, versionId: nextVersion.id }
    } else {
      nextAssistant = pendingAssistant
      target = { messageId: assistantId }
    }
  }

  return {
    history: toHistory(currentMessages.slice(0, userIndex)),
    nextMessages: currentMessages.map((message, index) => (index === assistantIndex ? nextAssistant : message)),
    target,
  }
}

function sameRequestTarget(left: RequestTarget | null, right: RequestTarget) {
  return left?.messageId === right.messageId && left.versionId === right.versionId
}

function createConversationTitle(content: string) {
  const compact = content.replace(/\s+/g, ' ').trim()
  return compact.length > 36 ? `${compact.slice(0, 36)}…` : compact
}

function toHistory(messages: ChatMessage[]) {
  return messages
    .filter((message) => message.content.trim())
    .map(({ role, content }) => ({ role, content }))
}

function conversationHeaders(ownerId: string, json = false) {
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    [CONVERSATION_OWNER_HEADER]: ownerId,
  }
}

function conversationUrl(endpoint: string, conversationId: string) {
  return `${endpoint.replace(/\/$/, '')}/${encodeURIComponent(conversationId)}`
}

async function fetchConversationList(endpoint: string, ownerId: string) {
  const response = await fetch(endpoint, {
    headers: conversationHeaders(ownerId),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(await readApiError(response, '历史会话加载失败'))
  const body = await response.json() as ConversationListResponse
  return body.conversations
}

async function readApiError(response: Response, fallback: string) {
  const body = await response.json().catch(() => null) as { error?: unknown } | null
  return typeof body?.error === 'string' ? body.error : fallback
}

function upsertConversation(conversations: ConversationSummary[], next: ConversationSummary) {
  return [next, ...conversations.filter((conversation) => conversation.id !== next.id)]
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
}

function upsertOptimisticConversation(
  conversations: ConversationSummary[],
  conversationId: string,
  title: string,
  messageCount: number,
) {
  const existing = conversations.find((conversation) => conversation.id === conversationId)
  const now = new Date().toISOString()
  return upsertConversation(conversations, {
    id: conversationId,
    title,
    messageCount,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  })
}

function toErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

function isHistoryLimitError(value: unknown) {
  if (!value || typeof value !== 'object') return false

  const details = (value as { details?: unknown }).details
  if (!Array.isArray(details)) return false

  return details.some((detail) => {
    if (!detail || typeof detail !== 'object') return false

    const issue = detail as { code?: unknown; maximum?: unknown; path?: unknown }
    return issue.code === 'too_big'
      && issue.maximum === 12
      && Array.isArray(issue.path)
      && issue.path.length === 1
      && issue.path[0] === 'history'
  })
}
