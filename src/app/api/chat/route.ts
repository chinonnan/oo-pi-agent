import { NextResponse } from 'next/server'
import { z } from 'zod'
import { answerQuestion } from '@/lib/agent/omicsone-agent'

export const runtime = 'nodejs'

const ChatRequestSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(8000),
      }),
    )
    .optional(),
})

export async function POST(request: Request) {
  try {
    const body = ChatRequestSchema.parse(await request.json())
    const response = await answerQuestion(body)
    return NextResponse.json(response)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid request', details: error.flatten() }, { status: 400 })
    }

    console.error(error)
    return NextResponse.json({ error: 'Chat request failed' }, { status: 500 })
  }
}
