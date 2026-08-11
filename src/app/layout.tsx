import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'OmicsOne 知识库问答',
  description: 'OmicsOne manual-grounded RAG assistant with citations.',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  )
}
