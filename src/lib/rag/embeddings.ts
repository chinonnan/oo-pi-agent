type FeatureExtractionPipeline = (input: string | string[], options?: Record<string, unknown>) => Promise<{ data: Float32Array | number[]; dims?: number[] }>

let extractorPromise: Promise<FeatureExtractionPipeline> | undefined

export async function embedTexts(texts: string[]) {
  const extractor = await getExtractor()
  const embeddings: number[][] = []
  const batchSize = 8

  for (let offset = 0; offset < texts.length; offset += batchSize) {
    const batch = texts.slice(offset, offset + batchSize)
    const output = await extractor(batch, { pooling: 'mean', normalize: true })
    const data = Array.from(output.data)
    const dimension = output.dims?.at(-1) ?? Number(process.env.EMBEDDING_DIMENSION ?? 384)

    for (let index = 0; index < batch.length; index += 1) {
      const start = index * dimension
      embeddings.push(data.slice(start, start + dimension))
    }
  }

  return embeddings
}

export async function embedText(text: string) {
  const [embedding] = await embedTexts([text])
  return embedding
}

export function vectorToSql(vector: number[]) {
  return `[${vector.map((value) => Number(value).toFixed(8)).join(',')}]`
}

async function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = loadExtractor()
  }
  return extractorPromise
}

async function loadExtractor() {
  const { pipeline, env } = await import('@xenova/transformers')
  // Allow overriding the Hugging Face host (e.g. use a mirror in networks where
  // huggingface.co is unreachable). Defaults to the official hub.
  const remoteHost = process.env.HF_ENDPOINT || process.env.TRANSFORMERS_REMOTE_HOST
  if (remoteHost) {
    env.remoteHost = remoteHost.endsWith('/') ? remoteHost : `${remoteHost}/`
  }
  const model = process.env.EMBEDDING_MODEL || 'Xenova/paraphrase-multilingual-MiniLM-L12-v2'
  return pipeline('feature-extraction', model) as Promise<FeatureExtractionPipeline>
}
