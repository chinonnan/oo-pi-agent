import { Client, RunTree } from 'langsmith'
import type { AssistantMessage, ModelThinkingLevel, Usage } from '@earendil-works/pi-ai'

type LangSmithScalar = string | number | boolean

export type ModelUsageTraceMetadata = Record<string, LangSmithScalar | null | undefined>

export type StartModelUsageTraceInput = {
  model: string
  provider: string
  maxTokens: number
  thinkingLevel: ModelThinkingLevel
  cacheRetention: 'none' | 'short' | 'long'
  metadata?: ModelUsageTraceMetadata
}

type TraceHandle = {
  run: RunTree
  startedAt: number
}

type TraceConfig = {
  apiKey?: string
  apiUrl?: string
  project: string
  metadata?: Record<string, unknown>
}

const DEFAULT_PROJECT = 'omicsone-model-usage'
const TRUTHY_VALUES = new Set(['1', 'true', 'yes', 'on'])
let client: Client | undefined
let clientKey: string | undefined

export async function startModelUsageTrace(input: StartModelUsageTraceInput): Promise<TraceHandle | undefined> {
  if (!isTracingEnabled()) return undefined

  try {
    const config = getTraceConfig()
    const traceClient = getClient(config)
    const run = new RunTree({
      name: `${input.provider}:${input.model}`,
      run_type: 'llm',
      project_name: config.project,
      client: traceClient,
      inputs: {
        max_tokens: input.maxTokens,
        thinking_enabled: input.thinkingLevel !== 'off',
        prompt_cache_enabled: input.cacheRetention !== 'none',
      },
      metadata: compactRecord({
        ...config.metadata,
        ...input.metadata,
        ls_provider: input.provider,
        ls_model_name: input.model.toLowerCase(),
        thinking_level: input.thinkingLevel,
        cache_retention: input.cacheRetention,
        content_recording: 'disabled',
      }),
      tags: ['pi-agent-core', 'model-usage', 'privacy-no-content'],
    })

    await run.postRun()
    return { run, startedAt: Date.now() }
  } catch (error) {
    reportTraceError('start', error)
    return undefined
  }
}

export async function finishModelUsageTrace(handle: TraceHandle | undefined, response: AssistantMessage) {
  if (!handle) return

  try {
    await handle.run.end(
      {
        stop_reason: response.stopReason,
        response_model: response.responseModel ?? response.model,
      },
      undefined,
      undefined,
      compactRecord({
        duration_ms: Date.now() - handle.startedAt,
        stop_reason: response.stopReason,
        response_model: response.responseModel ?? response.model,
        usage_metadata: extractUsageMetadata(response.usage),
      }),
    )
    await handle.run.patchRun()
  } catch (error) {
    reportTraceError('finish', error)
  }
}

export async function failModelUsageTrace(handle: TraceHandle | undefined, _error: unknown, aborted = false) {
  if (!handle) return

  try {
    const message = aborted ? 'Model request aborted' : 'Model request failed'
    await handle.run.end(
      { status: aborted ? 'aborted' : 'error' },
      message,
      undefined,
      {
        duration_ms: Date.now() - handle.startedAt,
        stop_reason: aborted ? 'aborted' : 'error',
      },
    )
    await handle.run.patchRun()
  } catch (traceError) {
    reportTraceError('fail', traceError)
  }
}

export function extractUsageMetadata(usage: Usage) {
  const totalTokens = usage.totalTokens
  const totalCost = usage.cost.total
  const costUnknown = totalTokens > 0 && totalCost === 0
  const metadata: Record<string, unknown> = {
    input_tokens: safeAdd(usage.input, usage.cacheRead, usage.cacheWrite),
    output_tokens: usage.output,
    total_tokens: totalTokens,
    input_token_details: {
      cache_read: usage.cacheRead,
      cache_creation: usage.cacheWrite,
    },
  }

  if (usage.reasoning != null) {
    metadata.output_token_details = { reasoning: usage.reasoning }
  }

  if (!costUnknown) {
    metadata.input_cost = safeAdd(usage.cost.input, usage.cost.cacheRead, usage.cost.cacheWrite)
    metadata.output_cost = usage.cost.output
    metadata.total_cost = totalCost
    metadata.input_cost_details = {
      cache_read: usage.cost.cacheRead,
      cache_creation: usage.cost.cacheWrite,
    }
  }

  return metadata
}

function isTracingEnabled() {
  return TRUTHY_VALUES.has(process.env.TRACE_TO_LANGSMITH?.trim().toLowerCase() ?? '')
}

function getTraceConfig(): TraceConfig {
  return {
    apiKey: getLangSmithEnv('API_KEY'),
    apiUrl: getLangSmithEnv('ENDPOINT'),
    project: getLangSmithEnv('PROJECT')?.trim() || DEFAULT_PROJECT,
    metadata: parseMetadata(getLangSmithEnv('METADATA')),
  }
}

function getClient(config: TraceConfig) {
  const nextKey = JSON.stringify([config.apiUrl ?? '', config.apiKey ?? ''])
  if (!client || clientKey !== nextKey) {
    client = new Client({
      apiKey: config.apiKey,
      apiUrl: config.apiUrl,
      hideInputs: false,
      hideOutputs: false,
    })
    clientKey = nextKey
  }
  return client
}

function getLangSmithEnv(suffix: string) {
  return process.env[`LANGSMITH_PI_${suffix}`] ?? process.env[`LANGSMITH_${suffix}`]
}

function parseMetadata(value: string | undefined) {
  if (!value?.trim()) return undefined

  try {
    const parsed: unknown = JSON.parse(value)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    reportTraceError('config', new Error('LANGSMITH_PI_METADATA must be a JSON object'))
    return undefined
  }
}

function compactRecord(input: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined))
}

function safeAdd(...values: Array<number | undefined>) {
  return values.reduce<number>((total, value) => total + (value ?? 0), 0)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function reportTraceError(stage: string, error: unknown) {
  console.warn(`[langsmith] Failed to ${stage} model usage trace`, error)
}
