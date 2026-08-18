'use client'

import { BulbOutlined, PlusOutlined, StopOutlined } from '@ant-design/icons'
import { Bubble, Prompts, Sender, Welcome } from '@ant-design/x'
import { Button, Space, Switch, Typography } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { ChatMessageBubble } from './chat-message'
import { SourceDetailsDrawer } from './source-details-drawer'
import type { ChatMessage, ChatRequest, ChatSource, ChatStreamEvent } from '@/lib/shared/chat'

const PROMPT_ITEMS = [
  { key: 'projects', label: '检测项目', description: '当前支持哪些检测项目？' },
  { key: 'samples', label: '样本中心', description: '样本中心如何导入样本？' },
  { key: 'cnv', label: 'CNV-seq', description: 'CNV-seq 解读中心有哪些操作？' },
  { key: 'xome', label: 'XOME 解读', description: 'XOME 解读中心如何新建解读任务？' },
]

const DEFAULT_CHAT_API = '/pi-agent/api/chat'
const SESSION_LIMIT_MESSAGE = '当前会话次数已达到上限，请新建会话'

export type ChatPanelProps = {
  embedded?: boolean
  apiEndpoint?: string
  portalContainer?: HTMLElement | null
}

export function ChatPanel({
  embedded = false,
  apiEndpoint = DEFAULT_CHAT_API,
  portalContainer,
}: ChatPanelProps = {}) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [deepThinking, setDeepThinking] = useState(true)
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null)
  const [selectedSource, setSelectedSource] = useState<ChatSource | null>(null)
  const activeController = useRef<AbortController | null>(null)
  const activeMessageId = useRef<string | null>(null)
  const mounted = useRef(true)

  const busy = activeRequestId !== null

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      activeController.current?.abort()
    }
  }, [])

  function resetConversation() {
    activeController.current?.abort()
    activeController.current = null
    activeMessageId.current = null
    setActiveRequestId(null)
    setMessages([])
    setInput('')
    setSelectedSource(null)
  }
  function patchMessage(messageId: string, patch: Partial<ChatMessage>) {
    setMessages((current) => current.map((message) => (message.id === messageId ? { ...message, ...patch } : message)))
  }

  async function submit(nextInput?: string) {
    const content = (nextInput ?? input).trim()
    if (!content || busy) return

    setInput('')
    await startRequest(content)
  }

  async function startRequest(content: string, options: { assistantId?: string; regenerateOf?: string } = {}) {
    const requestId = crypto.randomUUID()
    const assistantId = options.assistantId ?? crypto.randomUUID()
    const existingAssistantIndex = options.assistantId ? messages.findIndex((message) => message.id === options.assistantId) : -1
    const userIndex = existingAssistantIndex >= 0 ? Math.max(0, existingAssistantIndex - 1) : messages.length
    const history = toHistory(existingAssistantIndex >= 0 ? messages.slice(0, userIndex) : messages)
    const assistantMessage = createAssistantMessage(assistantId, requestId)

    if (existingAssistantIndex >= 0) {
      setMessages((current) => [...current.slice(0, userIndex + 1), assistantMessage])
    } else {
      setMessages((current) => [
        ...current,
        { id: crypto.randomUUID(), role: 'user', content, status: 'success', sources: [] },
        assistantMessage,
      ])
    }

    const controller = new AbortController()
    activeController.current = controller
    activeMessageId.current = assistantId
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
          patchMessage(assistantId, {
            status: 'error',
            error: SESSION_LIMIT_MESSAGE,
            retryable: false,
          })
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
            patchMessage(assistantId, { status: 'streaming' })
            break
          case 'metadata':
            patchMessage(assistantId, {
              status: 'streaming',
              sources: event.sources,
              selectedModel: event.selectedModel,
              modelRouteReason: event.modelRouteReason,
            })
            break
          case 'thinking_start':
            patchMessage(assistantId, { thinking: { text: '', status: 'streaming' }, status: 'streaming' })
            break
          case 'thinking_delta':
            setMessages((current) => current.map((message) => message.id === assistantId
              ? { ...message, status: 'streaming', thinking: { text: `${message.thinking?.text ?? ''}${event.delta}`, status: 'streaming' } }
              : message))
            break
          case 'thinking_end':
            patchMessage(assistantId, { thinking: { text: event.thinking, status: 'complete' } })
            break
          case 'text_delta':
            setMessages((current) => current.map((message) => message.id === assistantId
              ? { ...message, content: message.content + event.delta, status: 'streaming' }
              : message))
            break
          case 'done':
            finished = true
            patchMessage(assistantId, {
              content: event.response.answer,
              thinking: event.response.thinking ? { text: event.response.thinking, status: 'complete' } : undefined,
              sources: event.response.sources,
              selectedModel: event.response.selectedModel,
              modelRouteReason: event.response.modelRouteReason,
              warning: event.response.warning,
              traceId: event.response.traceId,
              requestId,
              status: 'success',
            })
            break
          case 'error':
            finished = true
            patchMessage(assistantId, {
              status: event.code === 'aborted' ? 'aborted' : 'error',
              error: event.message,
              retryable: event.retryable,
            })
            break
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
      if (controller.signal.aborted) {
        patchMessage(assistantId, { status: 'aborted', error: '回答已停止' })
      } else {
        patchMessage(assistantId, { status: 'error', error: error instanceof Error ? error.message : '请求失败', retryable: true })
      }
    } finally {
      if (activeController.current === controller) activeController.current = null
      if (activeMessageId.current === assistantId) activeMessageId.current = null
      if (mounted.current) {
        setActiveRequestId((current) => (current === requestId ? null : current))
      }
    }
  }

  function stopRequest() {
    const messageId = activeMessageId.current
    activeController.current?.abort()
    if (messageId) patchMessage(messageId, { status: 'aborted', error: '回答已停止' })
    setActiveRequestId(null)
  }

  function regenerate(messageId: string) {
    const assistantIndex = messages.findIndex((message) => message.id === messageId)
    const userMessage = assistantIndex > 0 ? messages[assistantIndex - 1] : null
    const assistant = messages[assistantIndex]
    if (!assistant || !userMessage || userMessage.role !== 'user' || busy) return
    void startRequest(userMessage.content, { assistantId: messageId, regenerateOf: assistant.traceId })
  }

  function selectSource(messageId: string, marker: string) {
    const message = messages.find((item) => item.id === messageId)
    const source = message?.sources.find((item) => item.marker === marker)
    if (source) setSelectedSource(source)
  }

  return (
    <section className={`chat-shell ${embedded ? 'chat-shell-embedded' : ''} ${messages.length > 0 ? 'chat-shell-active' : ''}`}>
      {!embedded ? (
        <header className="chat-topbar">
          <div className="brand-mark">✦</div>
          <div>
            <Typography.Title level={4}>OmicsOne AI 助理</Typography.Title>
            <Typography.Text type="secondary">知识库问答与操作指引</Typography.Text>
          </div>
          <Button type="text" icon={<PlusOutlined />} onClick={resetConversation} aria-label="新建会话" />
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
              content: message.role === 'user' ? message.content : <ChatMessageBubble message={message} onRegenerate={regenerate} onSourceSelect={selectSource} />,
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
                disabled={busy || !input.trim()}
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
    </section>
  )
}

function createAssistantMessage(id: string, requestId: string): ChatMessage {
  return {
    id,
    role: 'assistant',
    content: '',
    status: 'pending',
    sources: [],
    requestId,
  }
}

function toHistory(messages: ChatMessage[]) {
  return messages
    .filter((message) => message.content.trim())
    .map(({ role, content }) => ({ role, content }))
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
