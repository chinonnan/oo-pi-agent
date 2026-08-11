import { ChatPanel } from '@/components/chat-panel'

export default function Home() {
  return (
    <main className="app-shell">
      <section className="hero">
        <p className="eyebrow">OmicsOne Knowledge Base</p>
        <h1>OmicsOne 系统知识库问答</h1>
        <p className="hero-copy">基于 OmicsOne 使用手册进行检索增强问答，回答自动附带来源引用和原文溯源。</p>
      </section>
      <ChatPanel />
    </main>
  )
}
