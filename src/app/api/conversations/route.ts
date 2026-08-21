import { NextResponse } from 'next/server'
import { listConversations } from '@/lib/db/conversations'
import { parseConversationOwner } from '@/lib/db/conversation-validation'
import type { ConversationListResponse } from '@/lib/shared/chat'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const owner = parseConversationOwner(request)
  if (!owner.success) {
    return NextResponse.json({ error: 'Invalid conversation owner' }, { status: 400 })
  }

  try {
    const response: ConversationListResponse = {
      conversations: await listConversations(owner.data),
    }
    return NextResponse.json(response)
  } catch (error) {
    console.error('[conversations] Failed to list conversations', error)
    return NextResponse.json({ error: 'Failed to load conversations' }, { status: 500 })
  }
}
