import { createMcpHandler } from '@modelcontextprotocol/server'
import { actorFor } from '@/server/actor'
import { buildServer } from '@/server/mcp'
import { baseUrl, verifyAccess } from '@/server/oauth'
import type { Actor } from '@/server/service'

export const maxDuration = 60

const handler = createMcpHandler(({ authInfo }) => buildServer(authInfo!.extra!.actor as Actor, authInfo!.extra!.grantId as string), {
  onerror: (error) => console.error('mcp', error.message),
})

async function handle(request: Request) {
  const token = /^Bearer (.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  const grant = token ? await verifyAccess(token) : null
  const actor = grant && (await actorFor(grant.userId))
  if (!token || !grant || !actor) {
    const metadata = `${baseUrl(request)}/.well-known/oauth-protected-resource/mcp`
    return Response.json({ error: 'invalid_token' }, {
      status: 401,
      headers: { 'WWW-Authenticate': `Bearer ${token ? 'error="invalid_token", ' : ''}resource_metadata="${metadata}", scope="maisonnee"` },
    })
  }
  return handler.fetch(request, { authInfo: { token, clientId: grant.clientId, scopes: ['maisonnee'], extra: { actor, grantId: grant.id } } })
}

export { handle as GET, handle as POST, handle as DELETE }
