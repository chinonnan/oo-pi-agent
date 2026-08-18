import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  basePath: '/pi-agent',
  serverExternalPackages: ['@earendil-works/pi-agent-core', '@earendil-works/pi-ai', '@xenova/transformers', 'pg'],
}

export default nextConfig
