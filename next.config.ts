import type { NextConfig } from 'next'

const config: NextConfig = {
  serverExternalPackages: ['@libsql/client', 'libsql'],
  async headers() {
    return [{
      source: '/sw.js',
      headers: [{ key: 'Cache-Control', value: 'no-cache' }],
    }, {
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    }]
  },
}
export default config
