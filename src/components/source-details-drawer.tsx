'use client'

import { Descriptions, Drawer, Typography } from 'antd'
import type { ChatSource } from '@/lib/shared/chat'

type SourceDetailsDrawerProps = {
  source: ChatSource | null
  open: boolean
  onClose: () => void
  container?: HTMLElement | null
}

export function SourceDetailsDrawer({ source, open, onClose, container }: SourceDetailsDrawerProps) {
  return (
    <Drawer
      title={source ? `[${source.marker}] ${source.heading || source.sectionPath}` : '来源详情'}
      open={open}
      onClose={onClose}
      size="min(440px, 100%)"
      getContainer={container ?? false}
      rootStyle={container ? { position: 'absolute' } : undefined}
    >
      {source ? (
        <div className="source-drawer-content">
          <Descriptions column={1} size="small" items={[
            { key: 'document', label: '文档', children: source.documentName },
            { key: 'section', label: '章节', children: source.sectionPath },
            { key: 'score', label: '检索得分', children: source.score.toFixed(4) },
          ]} />
          <Typography.Title level={5}>原文摘录</Typography.Title>
          <Typography.Paragraph className="source-drawer-excerpt">{source.excerpt}</Typography.Paragraph>
          <Typography.Title level={5}>完整内容</Typography.Title>
          <pre className="source-drawer-pre">{source.content}</pre>
        </div>
      ) : null}
    </Drawer>
  )
}
