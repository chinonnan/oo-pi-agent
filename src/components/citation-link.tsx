'use client'

import type { ChatSource } from '@/lib/shared/chat'

type AnswerWithCitationsProps = {
  answer: string
  sources: ChatSource[]
  onSelect: (marker: string) => void
}

export function AnswerWithCitations({ answer, sources, onSelect }: AnswerWithCitationsProps) {
  const markers = new Set(sources.map((source) => source.marker))
  const parts = answer.split(/(\[S\d+\])/g).filter(Boolean)

  return (
    <div className="answer-text">
      {parts.map((part, index) => {
        const marker = part.match(/^\[(S\d+)\]$/)?.[1]
        if (!marker || !markers.has(marker)) {
          return <span key={`${part}-${index}`}>{part}</span>
        }

        return (
          <button key={`${marker}-${index}`} type="button" className="citation-button" onClick={() => onSelect(marker)}>
            [{marker}]
          </button>
        )
      })}
    </div>
  )
}
