import { siteUrl } from './site'
import { and, desc, eq, gt } from 'drizzle-orm'
import { db, eventSubscriptions, oauthClients, oauthCodes, oauthGrants } from '@/db'
import { newId, randomToken, sha256 } from './crypto'
import type { Actor } from './service'

/**
 * Serveur OAuth 2.1 minimal pour le connecteur MCP : enregistrement dynamique,
 * code d'autorisation + PKCE S256, clients publics, jetons renouvelés à chaque usage.
 */
const HOUR = 3_600_000
const ACCESS_TTL = HOUR
const REFRESH_TTL = 90 * 24 * HOUR

export class OAuthError extends Error {
  constructor(readonly code: string, message: string) { super(message) }
}

export function baseUrl(request: Request | Headers) {
  const site = siteUrl()
  if (site) return site
  const headers = request instanceof Request ? request.headers : request
  const host = headers.get('x-forwarded-host') ?? headers.get('host') ?? 'localhost:3000'
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host)
  return `${headers.get('x-forwarded-proto') ?? (local ? 'http' : 'https')}://${host}`
}

const isLoopback = (url: URL) => url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)

export function validRedirect(uri: unknown): uri is string {
  if (typeof uri !== 'string' || !URL.canParse(uri)) return false
  const url = new URL(uri)
  return !url.hash && !url.username && (url.protocol === 'https:' || isLoopback(url))
}

/** Égalité stricte, sauf le port des adresses locales (RFC 8252 §7.3). */
function sameRedirect(registered: string, requested: string) {
  if (registered === requested) return true
  if (!validRedirect(requested)) return false
  const [a, b] = [new URL(registered), new URL(requested)]
  if (!isLoopback(a) || !isLoopback(b)) return false
  a.port = b.port = ''
  return a.href === b.href
}

export async function registerClient(body: { client_name?: unknown; redirect_uris?: unknown }) {
  const uris = body.redirect_uris
  if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every(validRedirect)) {
    throw new OAuthError('invalid_redirect_uri', 'redirect_uris must be https or loopback URLs')
  }
  const client = { id: newId(), name: String(body.client_name ?? 'Assistant').slice(0, 80), redirectUris: uris }
  await db.insert(oauthClients).values(client)
  return client
}

export type AuthRequest = { client_id?: string; redirect_uri?: string; response_type?: string; code_challenge?: string; code_challenge_method?: string; state?: string; resource?: string }

export async function checkAuthRequest(q: AuthRequest, base: string) {
  const [client] = await db.select().from(oauthClients).where(eq(oauthClients.id, q.client_id ?? ''))
  if (!client || !q.redirect_uri || !client.redirectUris.some((uri) => sameRedirect(uri, q.redirect_uri!))) {
    throw new OAuthError('invalid_request', 'Assistant inconnu ou adresse de retour non reconnue.')
  }
  if (q.response_type !== 'code' || !q.code_challenge || q.code_challenge_method !== 'S256') {
    throw new OAuthError('invalid_request', 'Demande de connexion incomplète.')
  }
  if (q.resource && q.resource.replace(/\/$/, '') !== `${base}/mcp`) {
    throw new OAuthError('invalid_target', 'Cette demande vise une autre application.')
  }
  return { client, redirectUri: q.redirect_uri, challenge: q.code_challenge }
}

export function redirectWith(uri: string, params: Record<string, string | undefined>) {
  const url = new URL(uri)
  for (const [key, value] of Object.entries(params)) if (value !== undefined) url.searchParams.set(key, value)
  return url.toString()
}

export async function issueCode(actor: Actor, request: { client: { id: string }; redirectUri: string; challenge: string }) {
  const code = randomToken()
  await db.insert(oauthCodes).values({
    codeHash: sha256(code), clientId: request.client.id, userId: actor.userId,
    redirectUri: request.redirectUri, challenge: request.challenge, expiresAt: Date.now() + 5 * 60_000,
  })
  return code
}

function freshTokens() {
  const access = randomToken()
  const refresh = randomToken()
  return {
    row: {
      accessHash: sha256(access), accessExpiresAt: Date.now() + ACCESS_TTL,
      refreshHash: sha256(refresh), refreshExpiresAt: Date.now() + REFRESH_TTL,
    },
    response: { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL / 1000, refresh_token: refresh, scope: 'maisonnee' },
  }
}

export async function exchangeToken(form: URLSearchParams) {
  const clientId = form.get('client_id') ?? ''
  const invalid = () => new OAuthError('invalid_grant', 'Expired, already used or unknown grant')

  if (form.get('grant_type') === 'authorization_code') {
    const [code] = await db.delete(oauthCodes).where(eq(oauthCodes.codeHash, sha256(form.get('code') ?? ''))).returning()
    if (!code || code.expiresAt < Date.now() || code.clientId !== clientId || code.redirectUri !== form.get('redirect_uri')
      || code.challenge !== sha256(form.get('code_verifier') ?? '')) throw invalid()
    const tokens = freshTokens()
    await db.insert(oauthGrants).values({ id: newId(), clientId, userId: code.userId, ...tokens.row })
    return tokens.response
  }
  if (form.get('grant_type') === 'refresh_token') {
    const tokens = freshTokens()
    const [grant] = await db.update(oauthGrants).set(tokens.row).where(and(
      eq(oauthGrants.refreshHash, sha256(form.get('refresh_token') ?? '')),
      eq(oauthGrants.clientId, clientId),
      gt(oauthGrants.refreshExpiresAt, Date.now()),
    )).returning()
    if (!grant) throw invalid()
    return tokens.response
  }
  throw new OAuthError('unsupported_grant_type', 'Use authorization_code or refresh_token')
}

export async function verifyAccess(token: string) {
  const [grant] = await db.update(oauthGrants).set({ lastUsedAt: Date.now() })
    .where(and(eq(oauthGrants.accessHash, sha256(token)), gt(oauthGrants.accessExpiresAt, Date.now()))).returning()
  return grant ?? null
}

export const listGrants = (actor: Actor) =>
  db.select({ id: oauthGrants.id, name: oauthClients.name, createdAt: oauthGrants.createdAt, lastUsedAt: oauthGrants.lastUsedAt })
    .from(oauthGrants).innerJoin(oauthClients, eq(oauthGrants.clientId, oauthClients.id))
    .where(and(eq(oauthGrants.userId, actor.userId), gt(oauthGrants.refreshExpiresAt, Date.now()))).orderBy(desc(oauthGrants.createdAt))

export const revokeGrant = (actor: Actor, id: string) => db.batch([
  db.delete(eventSubscriptions).where(and(eq(eventSubscriptions.grantId, id), eq(eventSubscriptions.userId, actor.userId))),
  db.delete(oauthGrants).where(and(eq(oauthGrants.id, id), eq(oauthGrants.userId, actor.userId))),
])
