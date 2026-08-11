import { closePool } from '../lib/db/pool'
import { loadEnv } from '../lib/env'
import { generateClaudeText } from '../lib/llm/anthropic'

loadEnv()

async function main() {
  const complexModel = process.env.ANTHROPIC_MODEL || 'claude-opus-4-7'
  const simpleModel = process.env.ANTHROPIC_SIMPLE_MODEL || 'claude-haiku-4-5-20251001'

  await smoke(simpleModel, false)
  await smoke(complexModel, process.env.ANTHROPIC_ENABLE_THINKING !== '0')
}

async function smoke(model: string, enableThinking: boolean) {
  const { text } = await generateClaudeText({
    model,
    maxTokens: 128,
    system: '你是一个连通性测试助手。请只回复 OK。',
    user: '回复 OK',
    enableThinking,
  })

  console.log(`${model}: ${text}`)
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await closePool()
  })
