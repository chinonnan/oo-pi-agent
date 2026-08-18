'use client'

import XMarkdown, { type ComponentProps as MarkdownComponentProps } from '@ant-design/x-markdown'
import { Tag } from 'antd'
import type { ChatSource } from '@/lib/shared/chat'

type AnswerWithCitationsProps = {
  answer: string
  sources: ChatSource[]
  onSelect: (marker: string) => void
}

export function AnswerWithCitations({ answer, sources, onSelect }: AnswerWithCitationsProps) {
  const markers = new Set(sources.map((source) => source.marker))
  const content = answer.replace(/\[(S\d+)\]/g, (match, marker: string) => (
    markers.has(marker) ? `[${marker}](#citation-${marker})` : match
  ))

  return (
    <XMarkdown
      content={content}
      className="answer-text"
      escapeRawHtml
      openLinksInNewTab
      disableDefaultStyles={['ol', 'ul', 'li', 'p']}
      components={{
        a: (props: MarkdownComponentProps & { href?: string }) => {
          const marker = props.href?.match(/^#citation-(S\d+)$/)?.[1]
          if (marker && markers.has(marker)) {
            return (
              <Tag className="citation-tag" color="blue" onClick={() => onSelect(marker)}>
                {marker}
              </Tag>
            )
          }

          const { domNode, streamStatus, ...anchorProps } = props
          void domNode
          void streamStatus
          return <a {...anchorProps} />
        },
      }}
    />
  )
}
