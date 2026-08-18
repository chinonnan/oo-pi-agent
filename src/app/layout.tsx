import type { Metadata } from 'next'
import 'antd/dist/reset.css'
import './globals.css'
import { AntProvider } from '@/components/ant-provider'

export const metadata: Metadata = {
  title: 'OmicsOne 知识库问答',
  description: 'OmicsOne manual-grounded RAG assistant with citations.',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body><AntProvider>{children}</AntProvider></body>
    </html>
  )
}
