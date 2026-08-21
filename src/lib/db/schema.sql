CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  absolute_path TEXT NOT NULL,
  sha256 TEXT NOT NULL UNIQUE,
  version TEXT NOT NULL DEFAULT 'v1',
  parser_version TEXT NOT NULL,
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sections (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES sections(id) ON DELETE SET NULL,
  level INTEGER NOT NULL,
  heading TEXT NOT NULL,
  section_path TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS sections_document_id_idx ON sections(document_id);
CREATE INDEX IF NOT EXISTS sections_path_idx ON sections USING BTREE(section_path);

CREATE TABLE IF NOT EXISTS chunks (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  section_id TEXT REFERENCES sections(id) ON DELETE SET NULL,
  chunk_index INTEGER NOT NULL,
  section_path TEXT NOT NULL,
  heading TEXT,
  content TEXT NOT NULL,
  content_with_context TEXT NOT NULL,
  paragraph_start INTEGER,
  paragraph_end INTEGER,
  char_start INTEGER,
  char_end INTEGER,
  token_estimate INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  search_vector TSVECTOR GENERATED ALWAYS AS (
    to_tsvector('simple', COALESCE(section_path, '') || ' ' || COALESCE(heading, '') || ' ' || COALESCE(content, ''))
  ) STORED,
  UNIQUE(document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS chunks_document_id_idx ON chunks(document_id);
CREATE INDEX IF NOT EXISTS chunks_section_id_idx ON chunks(section_id);
CREATE INDEX IF NOT EXISTS chunks_search_idx ON chunks USING GIN(search_vector);

CREATE TABLE IF NOT EXISTS chunk_embeddings (
  chunk_id TEXT PRIMARY KEY REFERENCES chunks(id) ON DELETE CASCADE,
  embedding VECTOR(384) NOT NULL,
  embedding_model TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS chunk_embeddings_vector_idx ON chunk_embeddings USING HNSW (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS qa_traces (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  rewritten_query TEXT,
  selected_model TEXT NOT NULL,
  model_route_reason TEXT NOT NULL,
  retrieved_chunk_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  answer TEXT NOT NULL,
  warning TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qa_citations (
  id TEXT PRIMARY KEY,
  trace_id TEXT NOT NULL REFERENCES qa_traces(id) ON DELETE CASCADE,
  marker TEXT NOT NULL,
  chunk_id TEXT NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
  verified BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS qa_citations_trace_id_idx ON qa_citations(trace_id);

CREATE TABLE IF NOT EXISTS chat_conversations (
  id UUID PRIMARY KEY,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS chat_conversations_owner_updated_idx
  ON chat_conversations(owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS chat_conversation_messages (
  conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  message_id UUID NOT NULL,
  ordinal INTEGER NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, message_id),
  UNIQUE (conversation_id, ordinal)
);

CREATE INDEX IF NOT EXISTS chat_conversation_messages_order_idx
  ON chat_conversation_messages(conversation_id, ordinal);
