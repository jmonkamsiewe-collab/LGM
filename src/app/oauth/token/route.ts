import { exchangeToken, OAuthError } from '@/server/oauth'

const headers = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  try {
    return Response.json(await exchangeToken(new URLSearchParams(await request.text())), { headers })
  } catch (error) {
    if (!(error instanceof OAuthError)) throw error
    return Response.json({ error: error.code, error_description: error.message }, { status: 400, headers })
  }
}
