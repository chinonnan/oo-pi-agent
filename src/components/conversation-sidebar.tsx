'use client'

import {
  HistoryOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MessageOutlined,
  PlusOutlined,
} from '@ant-design/icons'
import { Conversations } from '@ant-design/x'
import { Button, Empty, Spin, Typography } from 'antd'
import type { ConversationSummary } from '@/lib/shared/chat'

type ConversationSidebarProps = {
  conversations: ConversationSummary[]
  activeConversationId: string | null
  expanded: boolean
  loading: boolean
  error: string | null
  busy: boolean
  onToggle: () => void
  onNewConversation: () => void
  onSelectConversation: (conversationId: string) => void
}

export function ConversationSidebar({
  conversations,
  activeConversationId,
  expanded,
  loading,
  error,
  busy,
  onToggle,
  onNewConversation,
  onSelectConversation,
}: ConversationSidebarProps) {
  return (
    <>
      {expanded ? (
        <button
          type="button"
          className="conversation-sidebar-backdrop"
          aria-label="收起历史会话"
          onClick={onToggle}
        />
      ) : null}
      <aside className={`conversation-sidebar ${expanded ? 'conversation-sidebar-expanded' : 'conversation-sidebar-collapsed'}`} aria-label="历史会话">
        <div className="conversation-sidebar-toolbar">
          {expanded ? (
            <div className="conversation-sidebar-title">
              <HistoryOutlined aria-hidden="true" />
              <Typography.Text strong>历史会话</Typography.Text>
            </div>
          ) : null}
          <Button
            type="text"
            icon={expanded ? <MenuFoldOutlined /> : <MenuUnfoldOutlined />}
            aria-label={expanded ? '折叠历史会话' : '展开历史会话'}
            aria-expanded={expanded}
            title={expanded ? '折叠历史会话' : '展开历史会话'}
            onClick={onToggle}
          />
        </div>

        {expanded ? (
          <div className="conversation-sidebar-body">
            <Conversations
              activeKey={activeConversationId ?? undefined}
              items={conversations.map((conversation) => ({
                key: conversation.id,
                icon: <MessageOutlined />,
                label: (
                  <span className="conversation-item-label">
                    <span className="conversation-item-title">{conversation.title}</span>
                    <span className="conversation-item-time">{formatUpdatedAt(conversation.updatedAt)}</span>
                  </span>
                ),
                disabled: busy && conversation.id !== activeConversationId,
              }))}
              creation={{
                icon: <PlusOutlined />,
                label: '新建会话',
                disabled: busy,
                onClick: onNewConversation,
              }}
              onActiveChange={(conversationId) => onSelectConversation(conversationId)}
              className="conversation-list"
            />
            {loading ? (
              <div className="conversation-sidebar-status">
                <Spin size="small" />
                <Typography.Text type="secondary">正在加载会话…</Typography.Text>
              </div>
            ) : conversations.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无历史会话" className="conversation-empty" />
            ) : null}
            {error ? <Typography.Text type="danger" className="conversation-sidebar-error">{error}</Typography.Text> : null}
          </div>
        ) : (
          <div className="conversation-sidebar-rail">
            <Button
              type="text"
              icon={<PlusOutlined />}
              disabled={busy}
              aria-label="新建会话"
              title="新建会话"
              onClick={onNewConversation}
            />
          </div>
        )}
      </aside>
    </>
  )
}

function formatUpdatedAt(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  const now = new Date()
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }

  return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
}
