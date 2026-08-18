'use client'

import { CopyOutlined, DislikeOutlined, LikeOutlined, ReloadOutlined } from '@ant-design/icons'
import { Bubble, Sources, Think } from '@ant-design/x'
import XMarkdown from '@ant-design/x-markdown'
import { Button, Space, Typography } from 'antd'
import { AnswerWithCitations } from './citation-link'
import type { ChatMessage } from '@/lib/shared/chat'

type ChatMessageBubbleProps = {
  message: ChatMessage
  onRegenerate: (messageId: string) => void
  onSourceSelect: (messageId: string, marker: string) => void
}

export function ChatMessageBubble({ message, onRegenerate, onSourceSelect }: ChatMessageBubbleProps) {
  const thinking = message.thinking?.text
  const sourceItems = message.sources.map((source) => ({
    key: source.marker,
    title: `[${source.marker}] ${source.heading || source.sectionPath}`,
    description: `${source.documentName} · ${source.excerpt}`,
  }))

  return (
    <div className="assistant-message-content">
      {message.thinking && (thinking || message.thinking.status === 'streaming') ? (
        <Think
          title="深度思考"
          loading={message.thinking.status === 'streaming'}
          defaultExpanded={message.thinking.status === 'streaming'}
          className="thinking-block"
        >
          <XMarkdown
            content={thinking || '正在分析问题和检索到的资料…'}
            className="thinking-markdown"
            escapeRawHtml
            openLinksInNewTab
          />
        </Think>
      ) : null}
      {message.content ? (
        <AnswerWithCitations answer={message.content} sources={message.sources} onSelect={(marker) => onSourceSelect(message.id, marker)} />
      ) : message.status === 'pending' || (message.status === 'streaming' && message.thinking?.status !== 'streaming') ? (
        <Bubble loading content="正在生成回答…" />
      ) : null}
      {message.warning ? <Typography.Paragraph type="warning" className="assistant-warning">{message.warning}</Typography.Paragraph> : null}
      {message.error ? <Typography.Paragraph type="danger" className="assistant-error">{message.error}</Typography.Paragraph> : null}
      {message.sources.length > 0 ? (
        <Sources
          title={`已阅读 ${message.sources.length} 个来源`}
          items={sourceItems}
          inline
          activeKey={message.sources[0]?.marker}
          onClick={(item) => onSourceSelect(message.id, String(item.key))}
          className="message-sources"
        />
      ) : null}
      <Space size={4} className="message-actions">
        {message.status === 'error' && message.retryable ? (
          <Button type="text" size="small" icon={<ReloadOutlined />} onClick={() => onRegenerate(message.id)}>
            重试
          </Button>
        ) : null}
        {message.status === 'success' ? (
          <>
            <Button type="text" size="small" icon={<ReloadOutlined />} onClick={() => onRegenerate(message.id)} aria-label="重新生成" />
            <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => void copyText(message.content)} aria-label="复制回答" />
            <Button type="text" size="small" icon={<LikeOutlined />} aria-label="回答有帮助" />
            <Button type="text" size="small" icon={<DislikeOutlined />} aria-label="回答没有帮助" />
          </>
        ) : null}
      </Space>
    </div>
  )
}

async function copyText(value: string) {
  await navigator.clipboard.writeText(value)
}
