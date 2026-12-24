import { createHmac, randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { beforeAll, beforeEach, expect, test } from 'vitest'

process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), 'maisonnee-')), 'test.db')}`
const { db, eventSubscriptions, households, members, oauthClients, oauthGrants, requests, users } = await import('@/db')
const r = await import('@/server/requests')
const { revokeGrant } = await import('@/server/oauth')
const { sha256 } = await import('@/server/crypto')
const { POST } = await import('@/app/mcp/route')

const ana = { userId: 'u-ana', memberId: 'ana', householdId: 'h', timezone: 'Europe/Paris', name: 'ana' }
const ben = { ...ana, userId: 'u-ben', memberId: 'ben', name: 'ben' }
const secret = `whsec_${randomBytes(32).toString('base64')}`
const url = 'https://receiver.example.com/cb/1'
type Sent = { url: string; headers: Readonly<Record<string, string>>; body: any }
let sent: Sent[] = []
let status = 200
let echo = true

/** Joue ChatGPT : contrôle chaque signature et renvoie le défi. */
r.useSender(async (req) => {
  const h = req.headers
  const expected = createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`${h['webhook-id']}.${h['webhook-timestamp']}.${req.body}`).digest('base64')
  expect(h['webhook-signature'].split(' ')).toContain(`v1,${expected}`)
  expect(req.trusted).toBe(false)
  const body = JSON.parse(req.body)
  sent.push({ url: req.url, headers: h, body })
  if (body.type === 'verification') return { status: 200, body: JSON.stringify({ challenge: echo ? body.challenge : 'faux' }) }
  return { status, body: '' }
})

async function rpc(token: string, method: string, params: object = {}, version = '2025-06-18') {
  const res = await POST(new Request('http://localhost/mcp', {
    method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': version, ...(version > '2026' && { 'mcp-method': method, ...('name' in params && { 'mcp-name': String(params.name) }) }) },
  }))
  const text = await res.text()
  return JSON.parse(text.startsWith('{') ? text : text.split('\n').find((l) => l.startsWith('data: {'))!.slice(6))
}
const subscribe = (token = 'ana', delivery: object = {}, more: object = {}) =>
  rpc(token, 'events/subscribe', { name: 'request.created', arguments: {}, delivery: { mode: 'webhook', url, secret, ...delivery }, cursor: null, ...more })
const call = async (token: string, name: string, args: object = {}) => (await rpc(token, 'tools/call', { name, arguments: args })).result

beforeAll(async () => {
  await migrate(db, { migrationsFolder: './drizzle' })
  await db.insert(households).values({ id: 'h', name: 'H', timezone: 'Europe/Paris' })
  await db.insert(oauthClients).values({ id: 'c', name: 'ChatGPT', redirectUris: [] })
  for (const a of [ana, ben]) {
    await db.insert(members).values({ id: a.memberId, householdId: 'h', name: a.name, kind: 'adult', color: '#000000' })
    await db.insert(users).values({ id: a.userId, householdId: 'h', memberId: a.memberId, email: `${a.name}@x.fr`, passwordHash: '' })
  }
})
beforeEach(async () => {
  sent = []; status = 200; echo = true
  await db.delete(eventSubscriptions); await db.delete(requests); await db.delete(oauthGrants)
  for (const a of [ana, ben]) {
    const later = Date.now() + 1e7
    await db.insert(oauthGrants).values({ id: `g-${a.name}`, clientId: 'c', userId: a.userId, accessHash: sha256(a.name), accessExpiresAt: later, refreshHash: a.name, refreshExpiresAt: later })
  }
})

test('les événements sont annoncés, ancienne et nouvelle version du protocole', async () => {
  const init = await rpc('ana', 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } })
  expect(init.result.capabilities).toMatchObject({ events: {}, tools: {} })
  const meta = { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 't', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} } }
  const found = await rpc('ana', 'server/discover', meta, '2026-07-28')
  expect(found.result.capabilities).toMatchObject({ events: {}, tools: {} })
  for (const list of [await rpc('ana', 'events/list'), await rpc('ana', 'events/list', meta, '2026-07-28')]) {
    expect(list.result.events[0]).toMatchObject({ name: 'request.created', delivery: ['webhook'] })
  }
  const modern = await rpc('ana', 'events/subscribe', { ...meta, name: 'request.created', arguments: {}, delivery: { mode: 'webhook', url, secret }, cursor: null }, '2026-07-28')
  expect(modern.result.id).toMatch(/^sub_/)
})

test('de la demande à la réponse, sans que les autres la voient', async () => {
  const { result } = await subscribe()
  expect(result).toMatchObject({ cursor: null, truncated: false })
  expect(Date.parse(result.refreshBefore)).toBeGreaterThan(Date.now())
  expect(sent[0].headers['X-MCP-Subscription-Id']).toBe(result.id)
  expect(await r.listener(ana)).toBe('ChatGPT')
  expect(await r.listener(ben)).toBeNull()

  const id = await r.createRequest(ana, 'Prépare samedi')
  expect(await r.deliverRequests('u-ana')).toBe(1)
  expect(sent[1].body).toMatchObject({ eventId: `evt_${id}`, name: 'request.created', data: { request_id: id, text: expect.stringMatching(/^Prépare samedi/) }, cursor: null })
  expect(sent[1].headers['webhook-id']).toBe(`evt_${id}`)
  expect(await r.deliverRequests()).toBe(0)

  const parse = (x: any) => JSON.parse(x.content[0].text)
  expect(parse(await call('ben', 'list_requests')).pending).toEqual([])
  expect((await call('ben', 'answer_request', { requestId: id, answer: 'x' })).isError).toBe(true)
  expect(parse(await call('ana', 'list_requests')).pending[0].requestId).toBe(id)
  expect((await call('ana', 'answer_request', { requestId: id, answer: 'C’est prêt.' })).isError).toBeFalsy()
  expect((await call('ana', 'answer_request', { requestId: id, answer: 'Bis' })).isError).toBe(true)
  expect((await r.listRequests(ana))[0].answer).toBe('C’est prêt.')
})

test('abonnement : renouvelable sans doublon, refusé si le destinataire ne convient pas', async () => {
  const first = (await subscribe()).result
  const again = (await subscribe('ana', {}, { ttlMs: 7_200_000 })).result
  expect(again.id).toBe(first.id)
  expect(Date.parse(again.refreshBefore) - Date.now()).toBeLessThan(7_300_000)
  expect(await db.select().from(eventSubscriptions)).toHaveLength(1)
  expect(sent).toHaveLength(1) // Une seule vérification.
  expect((await subscribe('ben')).result.id).not.toBe(first.id)

  expect((await subscribe('ana', { url: 'http://receiver.example.com/x' })).error.code).toBe(-32602)
  expect((await subscribe('ana', { secret: 'whsec_court' })).error.code).toBe(-32602)
  echo = false
  expect((await subscribe('ana', { url: `${url}2` })).error).toMatchObject({ code: -32015, data: { reason: 'challenge_failed' } })
  expect(await db.select().from(eventSubscriptions)).toHaveLength(2)

  const stop = { name: 'request.created', arguments: {}, delivery: { mode: 'webhook', url } }
  expect((await rpc('ana', 'events/unsubscribe', stop)).result).toBeDefined()
  expect((await rpc('ana', 'events/unsubscribe', stop)).result).toBeDefined()
  expect(await r.listener(ana)).toBeNull()
  expect(await r.listener(ben)).toBe('ChatGPT')
})

test('changement de secret : les deux signatures pendant la transition', async () => {
  await subscribe()
  await subscribe('ana', { secret: `whsec_${randomBytes(32).toString('base64')}` })
  await r.createRequest(ana, 'x')
  expect(await r.deliverRequests()).toBe(1) // Le faux ChatGPT exige l'ancien secret parmi les signatures.
  expect(sent.at(-1)!.headers['webhook-signature'].split(' ')).toHaveLength(2)
})

test('échec : on réessaie avec le même identifiant, jamais après un 410 ni un accès coupé', async () => {
  await subscribe()
  const id = await r.createRequest(ana, 'x')
  status = 503
  expect(await r.deliverRequests()).toBe(0)
  status = 200
  expect(await r.deliverRequests()).toBe(1)
  expect(sent.slice(1).map((s) => s.body.eventId)).toEqual([`evt_${id}`, `evt_${id}`])

  await r.createRequest(ana, 'y')
  status = 410
  await r.deliverRequests()
  const n = sent.length
  await r.deliverRequests()
  expect(sent).toHaveLength(n)

  status = 200
  await revokeGrant(ana, 'g-ana')
  await r.createRequest(ana, 'z')
  expect(await r.deliverRequests()).toBe(0)
  expect(sent).toHaveLength(n)
  expect(await db.select().from(eventSubscriptions).where(eq(eventSubscriptions.userId, 'u-ana'))).toHaveLength(0)
})

test('le véritable envoi refuse les adresses privées', async () => {
  const { nodeWebhookSender } = await import('@modelcontextprotocol/server/ext/events/node')
  for (const target of ['https://127.0.0.1/x', 'https://169.254.169.254/latest', 'http://example.com']) {
    expect(await nodeWebhookSender()({ url: target, headers: {}, body: '', trusted: false, signal: AbortSignal.timeout(5000) })).toEqual({ error: 'connection_refused' })
  }
})

test('demande de projet, conversation habituelle et point automatique', async () => {
  const s = await import('@/server/service')
  const p = await import('@/server/proactive')
  const projectId = await s.createProject(ana, { title: 'Terrasse', scope: 'personal' })
  await expect(r.createRequest(ben, 'x', projectId)).rejects.toThrow('introuvable')
  await subscribe()
  sent = []
  await r.createRequest(ana, 'Refaire la terrasse', projectId)
  await r.deliverRequests()
  expect(sent[0].body.data.text).toContain(projectId)
  expect(sent[0].body.data.text).toContain('pose d\'abord')
  // Le projet concerné est joint en entier, et lui seul.
  await s.createProject(ana, { title: 'Autre projet', scope: 'personal' })
  const listed = JSON.parse((await call('ana', 'list_requests', { projectId })).content[0].text)
  expect(listed.pending).toHaveLength(1)
  expect(listed.pending[0].text).toContain('"title":"Terrasse"')
  expect(listed.pending[0].text).not.toContain('Autre projet')
  expect(JSON.parse((await call('ana', 'get_project', { projectId })).content[0].text)).toMatchObject({ title: 'Terrasse', openSteps: [] })
  expect((await call('ben', 'get_project', { projectId })).isError).toBe(true)
  // Même avec d'anciennes instructions, l'assistant ne peut que proposer.
  await call('ana', 'create_tasks', { tasks: [{ title: 'Poncer', scope: 'personal', projectId }] })
  expect(await s.listTasks(ana, { projectId })).toHaveLength(0)
  await db.update(requests).set({ createdAt: Date.now() + 5 })
  await new Promise((done) => setTimeout(done, 10))
  await call('ana', 'create_tasks', { tasks: [{ title: 'Louer une ponceuse', scope: 'personal', projectId }] })
  expect((await s.listProjects(ana)).find((x) => x.id === projectId)!.proposed.map((x) => x.title)).toEqual(['Louer une ponceuse'])

  await r.saveChatUrl(ana, 'https://chatgpt.com/c/abc-123?model=x')
  expect(await r.getChatUrl(ana)).toBe('https://chatgpt.com/c/abc-123')
  for (const bad of ['https://chatgpt.com/share/abc', 'https://evil.example/c/abc', 'javascript:alert(1)']) await expect(r.saveChatUrl(ana, bad)).rejects.toThrow('adresse')

  // Ana seule a un assistant à l'écoute : Ben ne reçoit rien.
  const noon = new Date('2027-01-12T11:00:00Z')
  expect(await p.sendCheckups(new Date('2027-01-12T02:00:00Z'))).toBe(0)
  expect(await p.sendCheckups(noon)).toBe(1)
  expect(await p.sendCheckups(noon)).toBe(0)
  const auto = (await r.listRequests(ana)).find((x) => x.auto)!
  expect(auto.text).toContain('Terrasse')
  await r.answerRequest(ana, auto.id, 'ok')
  // Rien de nouveau le lendemain ; relance après trois jours.
  expect(await p.sendCheckups(new Date(+noon + 24 * 3_600_000))).toBe(0)
  expect(await p.sendCheckups(new Date(+noon + 73 * 3_600_000))).toBe(1)
  await p.setProactive(ana, false)
  expect(await p.sendCheckups(new Date(+noon + 200 * 3_600_000))).toBe(0)

  const due = (await p.listGaps(ana)).find((g) => g.key === `echeance:${projectId}`)!
  await p.answerGap(ana, due.key, '2999-01-01')
  expect((await s.getProject(ana, projectId)).due).toBe('2999-01-01')
  await expect(p.answerGap(ben, due.key, '2999-01-01')).rejects.toThrow('introuvable')
  await p.snoozeGap(ana, 'ville')
  expect((await p.listGaps(ana)).some((g) => g.key === 'ville')).toBe(false)
})

test('le contexte part avec chaque demande, la position seulement si elle est partagée et récente', async () => {
  const c = await import('@/server/context')
  const s = await import('@/server/service')
  await db.update(households).set({ homeCity: 'Lyon' })
  await s.addFact(ana, { text: 'Pas de voiture', scope: 'family' })
  await s.addFact(ana, { text: 'Secret', scope: 'personal' })
  await r.createRequest(ana, 'Une idée pour ce soir ?')
  const read = async (who = 'ana') => JSON.parse((await call(who, 'list_requests')).content[0].text).pending.at(-1).text
  expect(await read()).toMatch(/Lyon[\s\S]*Pas de voiture/)
  expect(await read()).not.toContain('"currentPosition"')
  await c.savePosition(ana, 43.703456, 7.266789)
  expect(await read()).toContain('"lat":43.7,"lon":7.27')
  await r.createRequest(ben, 'Et moi ?')
  expect(await read('ben')).not.toMatch(/43\.7|Secret/)
  await db.update(users).set({ position: { lat: 43.7, lon: 7.27, at: Date.now() - 4 * 3_600_000 } }).where(eq(users.id, ana.userId))
  expect(await read()).not.toContain('"currentPosition"')
  await expect(c.savePosition(ana, Number.NaN, 0)).rejects.toThrow('illisible')
  await c.forgetPosition(ana)
  expect(await c.getPosition(ana)).toBeNull()
})
