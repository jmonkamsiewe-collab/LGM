import { OAuthError, registerClient } from '@/server/oauth'

export async function POST(request: Request) {
  try {
    const client = await registerClient((await request.json().catch(() => null)) ?? {})
    return Response.json({
      client_id: client.id, client_name: client.name, redirect_uris: client.redirectUris,
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
    }, { status: 201 })
  } catch (error) {
    if (!(error instanceof OAuthError)) throw error
    return Response.json({ error: error.code, error_description: error.message }, { status: 400 })
  }
}
