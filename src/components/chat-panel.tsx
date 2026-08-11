'use client'

import { FormEvent, useMemo, useState } from 'react'
import { AnswerWithCitations } from './citation-link'
import { SourceSidebar } from './source-sidebar'
import type { ChatResponse } from '@/lib/shared/chat'

const EXAMPLE_QUESTIONS = [
  '当前支持哪些检测项目？',
  '样本中心如何导入样本？',
  'CNV-seq 解读中心有哪些操作？',
  'XOME 解读中心如何新建解读任务？',
]

export function ChatPanel() {
  const [question, setQuestion] = useState('')
  const [response, setResponse] = useState<ChatResponse | null>(null)
  const [selectedMarker, setSelectedMarker] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const selectedSource = useMemo(
    () => response?.sources.find((source) => source.marker === selectedMarker) ?? response?.sources[0] ?? null,
    [response, selectedMarker],
  )

  async function submit(nextQuestion?: string) {
    const message = (nextQuestion ?? question).trim()
    if (!message || loading) return

    setLoading(true)
    setError(null)

    try {
      const result = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      })

      const data = await result.json()
      if (!result.ok) {
        throw new Error(data.error ?? '请求失败')
      }

      setResponse(data)
      setSelectedMarker(data.sources?.[0]?.marker ?? null)
      setQuestion(message)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '请求失败')
    } finally {
      setLoading(false)
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submit()
  }

  return (
    <div className="qa-grid">
      <section className="chat-card">
        <form className="question-form" onSubmit={onSubmit}>
          <label htmlFor="question">请输入问题</label>
          <textarea
            id="question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="例如：XOME 解读中心如何新建解读任务？"
            rows={4}
          />
          <div className="form-actions">
            <button type="submit" disabled={loading || !question.trim()}>
              {loading ? '检索并回答中...' : '提问'}
            </button>
          </div>
        </form>

        <div className="example-list" aria-label="示例问题">
          {EXAMPLE_QUESTIONS.map((example) => (
            <button key={example} type="button" onClick={() => void submit(example)} disabled={loading}>
              {example}
            </button>
          ))}
        </div>

        {error ? <p className="error-message">{error}</p> : null}

        <article className="answer-card">
          <div className="answer-header">
            <h2>回答</h2>
            {response?.selectedModel ? <span>{response.selectedModel}</span> : null}
          </div>
          {response ? (
            <>
              <AnswerWithCitations answer={response.answer} sources={response.sources} onSelect={setSelectedMarker} />
              {response.warning ? <p className="warning-message">{response.warning}</p> : null}
              {response.modelRouteReason ? <p className="route-reason">模型路由：{response.modelRouteReason}</p> : null}
            </>
          ) : (
            <p className="empty-answer">提问后会在这里显示带引用标注的答案。</p>
          )}
        </article>
      </section>

      <SourceSidebar sources={response?.sources ?? []} selectedMarker={selectedSource?.marker ?? null} onSelect={setSelectedMarker} />
    </div>
  )
}
