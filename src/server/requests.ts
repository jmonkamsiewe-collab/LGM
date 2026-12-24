import { createHmac, timingSafeEqual } from 'node:crypto'
import { ProtocolError, type Server } from '@modelcontextprotocol/server'
import type { WebhookSender } from '@modelcontextprotocol/server/ext/events'
import { nodeWebhookSender } from '@modelcontextprotocol/server/ext/events/node'
import { and, asc, count, desc, eq, gt, isNull, lt, lte } from 'drizzle-orm'
import { z } from 'zod'
import { db, eventSubscriptions, oauthClients, oauthGrants, requests, users } from '@/db'
import { contextBrief } from './context'
import { newId, randomToken, sha256 } from './crypto'
import { actorFor } from './actor'
import { getProject, listProjects, listTasks, UserError, type Actor } from './service'

/**
 * Demandes écrites dans l'app et remises à l'assistant de la personne.
 * L'assistant s'abonne avec MCP Events (https://developers.openai.com/plugins/build/mcp-events),
 * reçoit un signal signé à chaque demande, agit avec les outils puis répond avec answer_request.
 */
const MINUTE = 60_000
const DAY = 86_400_000
const EVENT = 'request.created'
const MAX_ATTEMPTS = 8

export type Request = typeof requests.$inferSelect
type Subscription = typeof eventSubscriptions.$inferSelect

/** Remplacé dans les tests ; en production, refuse toute adresse privée et ne suit aucune redirection. */
let send: WebhookSender = nodeWebhookSender()
export const useSender = (sender: WebhookSender) => { send = sender }

/* ---------- Demandes ---------- */

const mine = (actor: Actor) => eq(requests.userId, actor.userId)

/** Les 30 dernières, de la plus ancienne à la plus récente. */
export async function listRequests(actor: Actor, projectId?: string): Promise<Request[]> {
  return (await db.select().from(requests).where(and(mine(actor), projectId ? eq(requests.projectId, projectId) : undefined)).orderBy(desc(requests.createdAt)).limit(30)).reverse()
}

/** Ce que lit l'assistant. La consigne part avec chaque demande : ses instructions générales peuvent dater. */
export async function requestText(actor: Actor, r: Request) {
  return `${await requestBody(actor, r)}

[Contexte de la personne, à prendre en compte dans ta réponse : ${JSON.stringify(await contextBrief(actor))}
Pars de currentPosition si elle est donnée et si la demande concerne ici et maintenant, sinon de home. Compte les trajets. N'invente pas ce qui manque : demande-le.]`
}

async function requestBody(actor: Actor, r: Request) {
  if (r.auto) return `${r.text}

[Point automatique envoyé par Maisonnée. Comporte-toi en assistant personnel qui prend les devants : lis get_overview, choisis les 1 à 3 sujets les plus urgents, et réponds avec answer_request par un message court et chaleureux qui pose des questions précises, en proposant à chaque fois une ou deux réponses possibles. Signale aussi un conflit ou un oubli que tu remarques. Ne crée et ne modifie rien sans accord. Ne repose pas une question déjà posée dans les derniers échanges.]`
  // Le projet a pu être supprimé ou rendu privé depuis.
  const content = r.projectId && await projectBrief(actor, r.projectId).catch(() => null)
  if (!content) return r.text
  return `${r.text}

[Cette demande concerne UN SEUL projet, déjà créé dans Maisonnée. Le voici en entier : inutile de lister les projets, et ne parle pas des autres.
${JSON.stringify(content)}
Ne crée pas un autre projet. S'il te manque une information importante (budget, délai, contraintes, goûts), pose d'abord 2 à 4 questions avec answer_request, sans proposer d'étapes. Sinon, cherche ce qu'il faut savoir, puis propose des étapes concrètes et datées avec create_tasks et projectId ${r.projectId}. Pour des courses ou une liste, fais une étape par rayon ou catégorie et mets dans items chaque article avec sa quantité, un par entrée. Elles restent des propositions tant que la personne ne les a pas validées dans l'app. Une nouvelle liste remplace la précédente : redonne-la complète. Ajuste le titre et les notes avec update_project si utile, et termine par answer_request avec requestId ${r.id}.]`
}

/** Tout ce qu'il faut savoir d'un projet, avec les derniers échanges de la personne à son sujet. */
export async function projectBrief(actor: Actor, projectId: string) {
  const project = await getProject(actor, projectId)
  const [tasks, all, exchanges] = await Promise.all([listTasks(actor, { projectId }), listProjects(actor), listRequests(actor, projectId)])
  const step = (t: { title: string; due: string | null; items: (string | { title: string; done: boolean })[] }) => ({
    title: t.title, due: t.due ?? undefined, items: t.items.length ? t.items.map((i) => (typeof i === 'string' ? i : `${i.title}${i.done ? ' (coché)' : ''}`)) : undefined,
  })
  return {
    projectId, title: project.title, notes: project.notes || undefined, due: project.due ?? undefined, scope: project.scope, status: project.status,
    openSteps: tasks.filter((t) => t.status === 'open').map(step), doneSteps: tasks.filter((t) => t.status === 'done').map((t) => t.title),
    proposedSteps: all.find((p) => p.id === projectId)?.proposed.map(step),
    previousExchanges: exchanges.filter((r) => r.answer !== null).slice(-5).map((r) => ({ person: r.text, you: r.answer })),
  }
}

/** Vérifie qu'une demande peut partir, avant de créer ce qui l'accompagne. */
export async function checkRequest(actor: Actor, raw: string) {
  const text = raw.trim()
  if (!text) throw new UserError('Écris ta demande.')
  if (text.length > 4000) throw new UserError('Demande trop longue : 4000 caractères au maximum.')
  const [{ waiting }] = await db.select({ waiting: count() }).from(requests).where(and(mine(actor), isNull(requests.answer)))
  if (waiting >= 15) throw new UserError('15 demandes attendent déjà une réponse. Supprime celles qui ne servent plus.')
  return text
}

export async function createRequest(actor: Actor, raw: string, projectId: string | null = null, auto = false) {
  const text = await checkRequest(actor, raw)
  if (projectId) await getProject(actor, projectId)
  const id = newId()
  await db.insert(requests).values({ id, userId: actor.userId, text, projectId, auto })
  return id
}

export async function answerRequest(actor: Actor, id: string, answer: string) {
  const done = await db.update(requests).set({ answer, answeredAt: Date.now() })
    .where(and(eq(requests.id, id), mine(actor), isNull(requests.answer))).returning({ projectId: requests.projectId })
  if (!done.length) throw new UserError('Demande introuvable ou déjà traitée.')
  return done[0]
}

export const deleteRequest = async (actor: Actor, id: string) => { await db.delete(requests).where(and(eq(requests.id, id), mine(actor))) }

/* ---------- Conversation habituelle ---------- */

export async function getChatUrl(actor: Actor) {
  const [row] = await db.select({ url: users.chatUrl }).from(users).where(eq(users.id, actor.userId))
  return row?.url ?? ''
}

export async function saveChatUrl(actor: Actor, raw: string) {
  const parsed = URL.canParse(raw) ? new URL(raw) : null
  const known = parsed?.protocol === 'https:' && (
    (parsed.host === 'chatgpt.com' && /^\/(g\/[\w-]+\/)?c\/[\w:-]+\/?$/.test(parsed.pathname))
    || (parsed.host === 'claude.ai' && /^\/chat\/[\w-]+\/?$/.test(parsed.pathname)))
  if (raw && !known) throw new UserError('Ce n’est pas l’adresse d’une conversation. Elle ressemble à https://chatgpt.com/c/… ; un lien de partage ne convient pas.')
  await db.update(users).set({ chatUrl: known ? `https://${parsed!.host}${parsed!.pathname}` : '' }).where(eq(users.id, actor.userId))
}

/* ---------- Envoi ---------- */

const keyOf = (secret: string) => Buffer.from(secret.slice('whsec_'.length), 'base64')
const validSecret = (secret: string) => /^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret) && keyOf(secret).length >= 24 && keyOf(secret).length <= 64

/** Signature Standard Webhooks. */
export function sign(secret: string, id: string, timestamp: string, body: string) {
  return `v1,${createHmac('sha256', keyOf(secret)).update(`${id}.${timestamp}.${body}`).digest('base64')}`
}

async function post(target: Pick<Subscription, 'id' | 'url'>, secrets: string[], messageId: string, payload: object) {
  const body = JSON.stringify(payload)
  const timestamp = String(Math.floor(Date.now() / 1000))
  return send({
    url: target.url, body, trusted: false, signal: AbortSignal.timeout(10_000),
    headers: {
      'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)), 'webhook-id': messageId, 'webhook-timestamp': timestamp,
      'webhook-signature': secrets.map((secret) => sign(secret, messageId, timestamp, body)).join(' '),
      'X-MCP-Subscription-Id': target.id,
    },
  })
}

/** Abonnements encore valables, dont l'accès n'a pas été coupé, du plus récent au plus ancien. */
const activeSubscriptions = (userId: string) =>
  db.select({ sub: eventSubscriptions, client: oauthClients.name }).from(eventSubscriptions)
    .innerJoin(oauthGrants, eq(eventSubscriptions.grantId, oauthGrants.id)).innerJoin(oauthClients, eq(oauthGrants.clientId, oauthClients.id))
    .where(and(eq(eventSubscriptions.userId, userId), gt(eventSubscriptions.expiresAt, Date.now()), gt(oauthGrants.refreshExpiresAt, Date.now())))
    .orderBy(desc(eventSubscriptions.createdAt))

/** Nom de l'assistant qui reçoit les demandes, s'il y en a un. */
export const listener = async (actor: Actor) => (await activeSubscriptions(actor.userId))[0]?.client ?? null

/**
 * Remet les demandes en attente. Rejouable sans risque : l'identifiant d'événement ne change pas.
 * Un seul abonnement reçoit chaque demande, le plus récent qui répond, pour ne pas la traiter deux fois.
 */
export async function deliverRequests(userId?: string) {
  const waiting = await db.select().from(requests).where(and(
    userId ? eq(requests.userId, userId) : undefined, isNull(requests.answer), isNull(requests.deliveredAt),
    lt(requests.attempts, MAX_ATTEMPTS), gt(requests.createdAt, Date.now() - DAY),
  )).orderBy(asc(requests.createdAt)).limit(100)
  let delivered = 0
  for (const request of waiting) {
    const subs = await activeSubscriptions(request.userId)
    if (!subs.length) continue
    let attempts = request.attempts + 1
    let accepted = false
    const actor = await actorFor(request.userId)
    const text = actor ? await requestText(actor, request) : request.text
    for (const { sub } of subs) {
      const secrets = [sub.secret, ...(sub.previousSecret && sub.previousUntil > Date.now() ? [sub.previousSecret] : [])]
      const eventId = `evt_${request.id}`
      const outcome = await post(sub, secrets, eventId, {
        eventId, name: EVENT, timestamp: new Date(request.createdAt).toISOString(), data: { request_id: request.id, text }, cursor: null,
      }).catch(() => ({ error: 'connection_refused' as const }))
      accepted = 'status' in outcome && outcome.status >= 200 && outcome.status < 300
      if (accepted) break
      console.error('demande non remise', 'status' in outcome ? outcome.status : outcome.error)
      if ('status' in outcome && [410, 413].includes(outcome.status)) attempts = MAX_ATTEMPTS
    }
    await db.update(requests).set({ attempts, deliveredAt: accepted ? Date.now() : null }).where(eq(requests.id, request.id))
    if (accepted) delivered++
  }
  return delivered
}

/* ---------- Abonnement (MCP Events) ---------- */

const noArguments = z.strictObject({}).optional()
const target = z.object({ mode: z.literal('webhook'), url: z.string().max(2000) })
const subscribeParams = z.object({
  name: z.string(), arguments: noArguments, delivery: target.extend({ secret: z.string().max(200) }), ttlMs: z.number().positive().nullish(),
})
const result = z.looseObject({})
const invalid = (message: string) => new ProtocolError(-32602, message)
const callbackError = (reason: string) => new ProtocolError(-32015, 'CallbackEndpointError', { reason })

const subscriptionId = (userId: string, url: string) => `sub_${sha256(JSON.stringify([userId, url, EVENT, {}])).slice(0, 32)}`

function checkEvent(name: string) {
  if (name !== EVENT) throw new ProtocolError(-32023, 'NotFound', { kind: 'event' })
}

async function verify(sub: Pick<Subscription, 'id' | 'url'>, secret: string) {
  const challenge = randomToken()
  const outcome = await post(sub, [secret], `msg_verification_${newId()}`, { type: 'verification', challenge }).catch(() => ({ error: 'connection_refused' as const }))
  if ('error' in outcome) throw callbackError(outcome.error)
  if (outcome.status < 200 || outcome.status > 299) throw callbackError(outcome.status >= 500 ? 'http_5xx' : outcome.status >= 400 ? 'http_4xx' : 'challenge_failed')
  let echoed: unknown
  try { echoed = JSON.parse(outcome.body)?.challenge } catch { /* Réponse illisible : refusée plus bas. */ }
  if (typeof echoed !== 'string' || !timingSafeEqual(Buffer.from(sha256(echoed)), Buffer.from(sha256(challenge)))) throw callbackError('challenge_failed')
}

async function subscribe(actor: Actor, grantId: string, params: z.infer<typeof subscribeParams>) {
  checkEvent(params.name)
  const { url, secret } = params.delivery
  const parsed = URL.canParse(url) ? new URL(url) : null
  if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) throw invalid('delivery.url must be an https URL without credentials or fragment')
  if (!validSecret(secret)) throw invalid('delivery.secret must be whsec_ followed by 24 to 64 base64-encoded bytes')

  const now = Date.now()
  await db.delete(eventSubscriptions).where(and(eq(eventSubscriptions.userId, actor.userId), lte(eventSubscriptions.expiresAt, now)))
  const existing = await db.select().from(eventSubscriptions).where(eq(eventSubscriptions.userId, actor.userId))
  const id = subscriptionId(actor.userId, url)
  const before = existing.find((s) => s.id === id)
  if (!before && existing.length >= 20) throw new ProtocolError(-32025, 'ResourceExhausted', { limit: 'subscriptions', max: 20 })

  const verified = before && before.verifiedAt > now - DAY
  if (!verified) await verify({ id, url }, secret)
  const lifetime = Math.min(Math.max(params.ttlMs ?? 7 * DAY, 60 * MINUTE), 30 * DAY)
  const rotated = before && before.secret !== secret
  const values = {
    grantId, secret, expiresAt: now + lifetime, verifiedAt: verified ? before.verifiedAt : now,
    ...(rotated && { previousSecret: before.secret, previousUntil: now + 10 * MINUTE }),
  }
  await db.insert(eventSubscriptions).values({ id, userId: actor.userId, name: EVENT, url, ...values })
    .onConflictDoUpdate({ target: eventSubscriptions.id, set: values })
  return { id, refreshBefore: new Date(now + lifetime).toISOString(), cursor: null, truncated: false }
}

/** Ajoute events/* au serveur MCP d'une personne. */
export function serveEvents(server: Server, actor: Actor, grantId: string) {
  server.registerCapabilities({ events: {} } as Parameters<Server['registerCapabilities']>[0])
  server.setRequestHandler('events/list', { params: z.looseObject({}), result }, async () => ({
    events: [{
      name: EVENT,
      description: 'The connected user wrote a new request for their assistant inside Maisonnée and is waiting for the answer there.',
      delivery: ['webhook'],
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      payloadSchema: {
        type: 'object', additionalProperties: false, required: ['request_id', 'text'],
        properties: { request_id: { type: 'string', description: 'requestId for answer_request' }, text: { type: 'string', description: 'What the user wrote' } },
      },
    }],
  }))
  server.setRequestHandler('events/subscribe', { params: subscribeParams, result }, (params) => subscribe(actor, grantId, params))
  server.setRequestHandler('events/unsubscribe', { params: z.object({ name: z.string(), arguments: noArguments, delivery: target }), result }, async (params) => {
    checkEvent(params.name)
    await db.delete(eventSubscriptions).where(and(eq(eventSubscriptions.id, subscriptionId(actor.userId, params.delivery.url)), eq(eventSubscriptions.userId, actor.userId)))
    return {}
  })
}
