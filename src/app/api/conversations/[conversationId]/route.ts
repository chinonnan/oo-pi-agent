import { NextResponse } from 'next/server'
import { getConversation, saveConversation } from '@/lib/db/conversations'
import {
  ConversationIdSchema,
  ConversationSnapshotSchema,
  parseConversationOwner,
} from '@/lib/db/conversation-validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type ConversationRouteContext = {
  params: Promise<{ conversationId: string }>
}

export async function GET(request: Request, context: ConversationRouteContext) {
  const input = await parseRequest(request, context)
  if (!input.success) return input.response

  try {
    const conversation = await getConversation(input.ownerId, input.conversationId)
    if (!conversation) {
      return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })
    }
    return NextResponse.json(conversation)
  } catch (error) {
    console.error('[conversations] Failed to load conversation', {
      conversationId: input.conversationId,
      error,
    })
    return NextResponse.json({ error: 'Failed to load conversation' }, { status: 500 })
  }
}

export async function PUT(request: Request, context: ConversationRouteContext) {
  const input = await parseRequest(request, context)
  if (!input.success) return input.response

  const body = ConversationSnapshotSchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return NextResponse.json({ error: 'Invalid conversation snapshot', details: body.error.issues }, { status: 400 })
  }

  try {
    const conversation = await saveConversation(input.ownerId, input.conversationId, body.data)
    if (!conversation) {
      return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })
    }
    return NextResponse.json(conversation)
  } catch (error) {
    console.error('[conversations] Failed to save conversation', {
      conversationId: input.conversationId,
      error,
    })
    return NextResponse.json({ error: 'Failed to save conversation' }, { status: 500 })
  }
}

async function parseRequest(request: Request, context: ConversationRouteContext) {
  const owner = parseConversationOwner(request)
  if (!owner.success) {
    return {
      success: false as const,
      response: NextResponse.json({ error: 'Invalid conversation owner' }, { status: 400 }),
    }
  }

  const params = await context.params
  const conversationId = ConversationIdSchema.safeParse(params.conversationId)
  if (!conversationId.success) {
    return {
      success: false as const,
      response: NextResponse.json({ error: 'Invalid conversation id' }, { status: 400 }),
    }
  }

  return {
    success: true as const,
    ownerId: owner.data,
    conversationId: conversationId.data,
  }
}
