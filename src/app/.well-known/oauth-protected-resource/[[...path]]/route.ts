import { baseUrl } from '@/server/oauth'

export function GET(request: Request) {
  const base = baseUrl(request)
  return Response.json({
    resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ['maisonnee'], bearer_methods_supported: ['header'], resource_name: 'Maisonnée',
  })
}
