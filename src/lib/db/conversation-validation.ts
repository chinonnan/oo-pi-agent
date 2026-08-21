import { z } from 'zod'
import { CONVERSATION_OWNER_HEADER, MAX_ANSWER_VERSIONS } from '../shared/chat'

const ChatSourceSchema = z.object({
  marker: z.string().min(1).max(32),
  chunkId: z.string().min(1).max(256),
  documentName: z.string().max(1000),
  sectionPath: z.string().max(2000),
  heading: z.string().max(1000),
  excerpt: z.string().max(50000),
  content: z.string().max(200000),
  score: z.number().finite(),
})

const ChatThinkingSchema = z.object({
  text: z.string().max(200000),
  status: z.enum(['idle', 'streaming', 'complete']),
})

const ChatAnswerStateSchema = z.object({
  content: z.string().max(200000),
  status: z.enum(['pending', 'streaming', 'success', 'error', 'aborted']),
  thinking: ChatThinkingSchema.optional(),
  sources: z.array(ChatSourceSchema).max(20),
  selectedModel: z.string().max(256).optional(),
  modelRouteReason: z.string().max(2000).optional(),
  traceId: z.string().uuid().optional(),
  warning: z.string().max(10000).optional(),
  error: z.string().max(10000).optional(),
  retryable: z.boolean().optional(),
  requestId: z.string().uuid().optional(),
  deepThinking: z.boolean().optional(),
})

const ChatAnswerVersionSchema = ChatAnswerStateSchema.extend({
  id: z.string().uuid(),
})

const ChatMessageSchema = ChatAnswerStateSchema.extend({
  id: z.string().uuid(),
  role: z.enum(['user', 'assistant']),
  answerVersions: z.array(ChatAnswerVersionSchema).min(1).max(MAX_ANSWER_VERSIONS).optional(),
  activeAnswerIndex: z.number().int().nonnegative().optional(),
}).superRefine((message, context) => {
  if (!message.answerVersions) {
    if (message.activeAnswerIndex !== undefined) {
      context.addIssue({
        code: 'custom',
        message: 'activeAnswerIndex requires answerVersions',
        path: ['activeAnswerIndex'],
      })
    }
    return
  }

  if (message.role !== 'assistant') {
    context.addIssue({
      code: 'custom',
      message: 'Only assistant messages may contain answerVersions',
      path: ['answerVersions'],
    })
  }

  if (message.activeAnswerIndex === undefined || message.activeAnswerIndex >= message.answerVersions.length) {
    context.addIssue({
      code: 'custom',
      message: 'activeAnswerIndex must reference an answer version',
      path: ['activeAnswerIndex'],
    })
  }
})

export const ConversationIdSchema = z.string().uuid()

export const ConversationSnapshotSchema = z.object({
  title: z.string().trim().min(1).max(120),
  messages: z.array(ChatMessageSchema).max(30),
})

const OwnerIdSchema = z.string().trim().min(1).max(256)

export function parseConversationOwner(request: Request) {
  return OwnerIdSchema.safeParse(request.headers.get(CONVERSATION_OWNER_HEADER))
}
