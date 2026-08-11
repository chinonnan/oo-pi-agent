'use client'

import type { ChatSource } from '@/lib/shared/chat'

type SourceSidebarProps = {
  sources: ChatSource[]
  selectedMarker: string | null
  onSelect: (marker: string) => void
}

export function SourceSidebar({ sources, selectedMarker, onSelect }: SourceSidebarProps) {
  const selected = sources.find((source) => source.marker === selectedMarker) ?? sources[0]

  return (
    <aside className="source-sidebar">
      <div className="source-header">
        <h2>来源</h2>
        <span>{sources.length} 条</span>
      </div>

      {sources.length === 0 ? (
        <p className="empty-source">暂无来源。知识库问题需要先完成文档入库。</p>
      ) : (
        <>
          <div className="source-list">
            {sources.map((source) => (
              <button
                key={source.marker}
                type="button"
                className={source.marker === selected?.marker ? 'source-item active' : 'source-item'}
                onClick={() => onSelect(source.marker)}
              >
                <strong>[{source.marker}]</strong>
                <span>{source.heading || source.sectionPath}</span>
              </button>
            ))}
          </div>

          {selected ? (
            <section className="source-detail">
              <div className="source-meta">
                <p>
                  <strong>文档</strong>
                  <span>{selected.documentName}</span>
                </p>
                <p>
                  <strong>章节</strong>
                  <span>{selected.sectionPath}</span>
                </p>
                <p>
                  <strong>得分</strong>
                  <span>{selected.score.toFixed(4)}</span>
                </p>
              </div>
              <h3>原文片段</h3>
              <p className="source-excerpt">{selected.excerpt}</p>
              <details>
                <summary>查看完整 chunk</summary>
                <pre>{selected.content}</pre>
              </details>
            </section>
          ) : null}
        </>
      )}
    </aside>
  )
}
