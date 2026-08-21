import type { QueryResultRow } from 'pg'
import { query, withTransaction } from './pool'
import { applyAnswerVersion, getActiveAnswerVersion } from '../shared/chat'
import type { ChatAnswerState, ChatMessage, ConversationDetail, ConversationSnapshot, ConversationSummary } from '../shared/chat'

type ConversationRow = QueryResultRow & {
  id: string
  title: string
  message_count: number | string
  created_at: Date | string
  updated_at: Date | string
}

type MessageRow = QueryResultRow & {
  payload: ChatMessage | string
}

export async function listConversations(ownerId: string, limit = 50): Promise<ConversationSummary[]> {
  const result = await query<ConversationRow>(
    `SELECT
       conversation.id::text,
       conversation.title,
       COUNT(message.message_id)::int AS message_count,
       conversation.created_at,
       conversation.updated_at
     FROM chat_conversations conversation
     LEFT JOIN chat_conversation_messages message
       ON message.conversation_id = conversation.id
     WHERE conversation.owner_id = $1
     GROUP BY conversation.id
     ORDER BY conversation.updated_at DESC
     LIMIT $2`,
    [ownerId, limit],
  )

  return result.rows.map(toSummary)
}

export async function getConversation(ownerId: string, conversationId: string): Promise<ConversationDetail | null> {
  const conversationResult = await query<ConversationRow>(
    `SELECT
       conversation.id::text,
       conversation.title,
       COUNT(message.message_id)::int AS message_count,
       conversation.created_at,
       conversation.updated_at
     FROM chat_conversations conversation
     LEFT JOIN chat_conversation_messages message
       ON message.conversation_id = conversation.id
     WHERE conversation.owner_id = $1 AND conversation.id = $2
     GROUP BY conversation.id`,
    [ownerId, conversationId],
  )
  const conversation = conversationResult.rows[0]
  if (!conversation) return null

  const messageResult = await query<MessageRow>(
    `SELECT payload
     FROM chat_conversation_messages
     WHERE conversation_id = $1
     ORDER BY ordinal ASC`,
    [conversationId],
  )

  return {
    ...toSummary(conversation),
    messages: messageResult.rows.map(({ payload }) => normalizeStoredMessage(parsePayload(payload))),
  }
}

export async function saveConversation(
  ownerId: string,
  conversationId: string,
  snapshot: ConversationSnapshot,
): Promise<ConversationDetail | null> {
  const saved = await withTransaction(async (client) => {
    const conversationResult = await client.query<ConversationRow>(
      `INSERT INTO chat_conversations (id, owner_id, title)
       VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE
         SET title = EXCLUDED.title,
             updated_at = NOW()
         WHERE chat_conversations.owner_id = EXCLUDED.owner_id
       RETURNING id::text, title, 0::int AS message_count, created_at, updated_at`,
      [conversationId, ownerId, snapshot.title],
    )
    const conversation = conversationResult.rows[0]
    if (!conversation) return null

    await client.query(
      `DELETE FROM chat_conversation_messages
       WHERE conversation_id = $1`,
      [conversationId],
    )

    for (const [ordinal, message] of snapshot.messages.entries()) {
      await client.query(
        `INSERT INTO chat_conversation_messages (conversation_id, message_id, ordinal, payload)
         VALUES ($1, $2, $3, $4::jsonb)`,
        [conversationId, message.id, ordinal, JSON.stringify(message)],
      )
    }

    return {
      ...toSummary({ ...conversation, message_count: snapshot.messages.length }),
      messages: snapshot.messages,
    }
  })

  return saved
}

function toSummary(row: ConversationRow): ConversationSummary {
  return {
    id: row.id,
    title: row.title,
    messageCount: Number(row.message_count),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  }
}

function toIsoString(value: Date | string) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

function parsePayload(payload: ChatMessage | string): ChatMessage {
  return typeof payload === 'string' ? JSON.parse(payload) as ChatMessage : payload
}

function normalizeStoredMessage(message: ChatMessage): ChatMessage {
  const active = getActiveAnswerVersion(message)
  if (!active) return normalizeInterruptedAnswer(message, message.role === 'assistant')

  const answerVersions = message.answerVersions!.map((version) => normalizeInterruptedAnswer(version, true))
  return applyAnswerVersion(message, answerVersions, active.index)
}

function normalizeInterruptedAnswer<T extends ChatAnswerState>(answer: T, retryable: boolean): T {
  if (answer.status !== 'pending' && answer.status !== 'streaming') return answer

  return {
    ...answer,
    status: 'aborted',
    thinking: answer.thinking?.text
      ? { ...answer.thinking, status: 'complete' }
      : undefined,
    error: '回答已中断',
    retryable,
  }
}
