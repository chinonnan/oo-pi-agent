import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  serverExternalPackages: ['@earendil-works/pi-agent-core', '@earendil-works/pi-ai', '@xenova/transformers', 'pg'],
}

export default nextConfig
