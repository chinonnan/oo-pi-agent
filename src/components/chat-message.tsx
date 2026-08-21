'use client'

import { CopyOutlined, DislikeOutlined, LeftOutlined, LikeOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons'
import { Bubble, Sources, Think } from '@ant-design/x'
import XMarkdown from '@ant-design/x-markdown'
import { Button, Space, Tooltip, Typography } from 'antd'
import { AnswerWithCitations } from './citation-link'
import { getActiveAnswerVersion, type ChatMessage } from '@/lib/shared/chat'

type ChatMessageBubbleProps = {
  message: ChatMessage
  onRegenerate: (messageId: string) => void
  onAnswerVersionChange: (messageId: string, answerIndex: number) => void
  onSourceSelect: (messageId: string, marker: string) => void
}

export function ChatMessageBubble({ message, onRegenerate, onAnswerVersionChange, onSourceSelect }: ChatMessageBubbleProps) {
  const thinking = message.thinking?.text
  const activeAnswer = getActiveAnswerVersion(message)
  const answerCount = message.answerVersions?.length ?? 0
  const activeAnswerIndex = activeAnswer?.index ?? 0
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
          <Tooltip title="重新生成">
            <Button type="text" size="small" icon={<ReloadOutlined />} onClick={() => onRegenerate(message.id)} aria-label="重新生成" />
          </Tooltip>
        ) : null}
        {answerCount > 1 ? (
          <Space size={0} className="answer-version-navigation">
            <Tooltip title="上一版回答">
              <span>
                <Button
                  type="text"
                  size="small"
                  icon={<LeftOutlined />}
                  disabled={activeAnswerIndex === 0}
                  onClick={() => onAnswerVersionChange(message.id, activeAnswerIndex - 1)}
                  aria-label="上一版回答"
                />
              </span>
            </Tooltip>
            <Typography.Text type="secondary" className="answer-version-count">
              {activeAnswerIndex + 1} / {answerCount}
            </Typography.Text>
            <Tooltip title="下一版回答">
              <span>
                <Button
                  type="text"
                  size="small"
                  icon={<RightOutlined />}
                  disabled={activeAnswerIndex === answerCount - 1}
                  onClick={() => onAnswerVersionChange(message.id, activeAnswerIndex + 1)}
                  aria-label="下一版回答"
                />
              </span>
            </Tooltip>
          </Space>
        ) : null}
        {message.status === 'success' ? (
          <>
            <Tooltip title="复制回答">
              <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => void copyText(message.content)} aria-label="复制回答" />
            </Tooltip>
            <Tooltip title="回答有帮助">
              <Button type="text" size="small" icon={<LikeOutlined />} aria-label="回答有帮助" />
            </Tooltip>
            <Tooltip title="回答没有帮助">
              <Button type="text" size="small" icon={<DislikeOutlined />} aria-label="回答没有帮助" />
            </Tooltip>
          </>
        ) : null}
      </Space>
    </div>
  )
}

async function copyText(value: string) {
  await navigator.clipboard.writeText(value)
}
