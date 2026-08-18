import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prepareAnswerQuestion, streamAnswerQuestion } from '@/lib/agent/omicsone-agent'
import type { ChatRequest, ChatStreamErrorCode, ChatStreamEvent, ChatStreamPayload } from '@/lib/shared/chat'

export const runtime = 'nodejs'

const ChatRequestSchema = z.object({
  requestId: z.string().uuid(),
  messageId: z.string().uuid(),
  message: z.string().trim().min(1).max(4000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(8000),
      }),
    )
    .max(12),
  deepThinking: z.boolean().default(false),
  regenerateOf: z.string().uuid().optional(),
})

const encoder = new TextEncoder()
const MAX_HISTORY_CHARS = 24000

export async function POST(request: Request) {
  let body: ChatRequest

  try {
    const parsed = ChatRequestSchema.parse(await request.json())
    const historyChars = parsed.history.reduce((total, item) => total + item.content.length, 0)
    if (historyChars > MAX_HISTORY_CHARS) {
      return NextResponse.json({ error: 'Conversation history is too long' }, { status: 400 })
    }
    body = parsed
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid request', details: error.issues }, { status: 400 })
    }

    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  let prepared
  try {
    prepared = await prepareAnswerQuestion({
      ...body,
      traceMetadata: {
        request_id: body.requestId,
        message_id: body.messageId,
        regenerate_of: body.regenerateOf,
        deep_thinking_requested: body.deepThinking,
        history_item_count: body.history.length,
      },
    })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Chat request failed' }, { status: 500 })
  }

  let closed = false
  let unsubscribeAbort: (() => void) | undefined
  let sequence = 0
  const streamAbortController = new AbortController()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatStreamPayload) => {
        if (closed) return
        const payload = {
          ...event,
          requestId: body.requestId,
          messageId: body.messageId,
          sequence: sequence++,
        } as ChatStreamEvent
        controller.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(payload)}\n\n`))
      }

      const abort = () => streamAbortController.abort()
      request.signal.addEventListener('abort', abort, { once: true })
      unsubscribeAbort = () => request.signal.removeEventListener('abort', abort)
      if (request.signal.aborted) streamAbortController.abort()

      let stage = 'stream_answer'
      try {
        send({ type: 'start' })
        const response = await streamAnswerQuestion(prepared, {
          signal: streamAbortController.signal,
          onMetadata: (metadata) => send({ type: 'metadata', ...metadata }),
          onThinkingStart: () => send({ type: 'thinking_start' }),
          onThinkingDelta: (delta) => send({ type: 'thinking_delta', delta }),
          onThinkingEnd: (thinking) => send({ type: 'thinking_end', thinking }),
          onDelta: (delta) => send({ type: 'text_delta', delta }),
        })
        stage = 'emit_done'
        if (!closed) {
          send({
            type: 'done',
            response: {
              ...response,
              requestId: body.requestId,
              messageId: body.messageId,
            },
          })
          stage = 'close_stream'
          closed = true
          controller.close()
        }
      } catch (error) {
        const aborted = request.signal.aborted || (error instanceof Error && error.message.toLowerCase().includes('abort'))
        if (!aborted) {
          console.error('[chat-sse] Stream failed', {
            stage,
            requestId: body.requestId,
            messageId: body.messageId,
            error: describeError(error),
          })
        }
        if (!closed) {
          const code: ChatStreamErrorCode = aborted ? 'aborted' : 'server_error'
          send({
            type: 'error',
            code,
            message: aborted ? '回答已取消' : '回答生成失败，请稍后重试',
            retryable: !aborted,
          })
          closed = true
          controller.close()
        }
      } finally {
        unsubscribeAbort?.()
        unsubscribeAbort = undefined
      }
    },
    cancel() {
      closed = true
      streamAbortController.abort()
      unsubscribeAbort?.()
      unsubscribeAbort = undefined
    },
  })

  return new Response(stream, {
    headers: {
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Content-Type': 'text/event-stream; charset=utf-8',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

function describeError(error: unknown) {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, stack: error.stack }
  }

  return { name: 'UnknownError', message: String(error) }
}
