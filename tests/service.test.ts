import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { beforeAll, expect, test } from 'vitest'
import type { Actor } from '@/server/service'

process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), 'maisonnee-')), 'test.db')}`
const { db, households, members, users } = await import('@/db')
const s = await import('@/server/service')
const oauth = await import('@/server/oauth')
const { sha256 } = await import('@/server/crypto')
const { addDays, diffDays, weekday } = await import('@/lib/dates')

const actor = (household: string, id: string): Actor => ({ userId: `u-${id}`, memberId: id, householdId: household, timezone: 'Europe/Paris', name: id })
const ana = actor('h1', 'ana')
const ben = actor('h1', 'ben')
const eve = actor('h2', 'eve')
const now = s.today(ana)
const base = { scope: 'family' as const, title: 'Test' }

beforeAll(async () => {
  await migrate(db, { migrationsFolder: './drizzle' })
  await db.insert(households).values([{ id: 'h1', name: 'Un', timezone: 'Europe/Paris' }, { id: 'h2', name: 'Deux', timezone: 'Europe/Paris' }])
  for (const a of [ana, ben, eve]) {
    await db.insert(members).values({ id: a.memberId, householdId: a.householdId, name: a.name, kind: 'adult', color: '#000000' })
    await db.insert(users).values({ id: a.userId, householdId: a.householdId, memberId: a.memberId, email: `${a.name}@x.fr`, passwordHash: '' })
  }
})

test('le privé reste privé, le foyer voisin ne voit rien', async () => {
  const secret = await s.createEvent(ana, { ...base, title: 'Cadeau surprise', scope: 'personal', startDate: now }, { steps: [{ title: 'Commander', daysBefore: 0 }] })
  const shared = await s.createEvent(ana, { ...base, title: 'Dîner', startDate: now })
  await expect(s.getEvent(ben, secret)).rejects.toThrow('introuvable')
  await expect(s.deleteEvent(ben, secret)).rejects.toThrow('introuvable')
  await expect(s.addSteps(ben, secret, [{ title: 'x', daysBefore: 1 }])).rejects.toThrow('introuvable')
  expect((await s.listTasks(ben)).map((t) => t.title)).not.toContain('Commander')
  const [task] = await s.listTasks(ana, { eventId: secret })
  await expect(s.setTaskDone(ben, task.id, true)).rejects.toThrow('introuvable')
  expect((await s.getEvent(ben, shared)).title).toBe('Dîner')
  await expect(s.getEvent(eve, shared)).rejects.toThrow('introuvable')
  await expect(s.createTask(ana, { ...base, assigneeId: 'eve' })).rejects.toThrow('foyer')
  await expect(s.updateEvent(ben, shared, { ...base, scope: 'personal', startDate: now })).rejects.toThrow('Seule la personne')
})

test('préparatifs : créés une fois, déplacés avec l’événement, écartés sans revenir', async () => {
  const id = await s.createEvent(ana, { ...base, startDate: addDays(now, 60) }, { steps: [{ title: 'Réserver', daysBefore: 20 }, { title: 'Valises', daysBefore: 1 }] })
  await s.syncPrep(ana); await s.syncPrep(ben)
  let list = await s.listTasks(ana, { eventId: id })
  expect(list.map((t) => t.due)).toEqual([addDays(now, 40), addDays(now, 59)])
  await s.setTaskDone(ana, list[0].id, true)
  await s.updateEvent(ana, id, { ...base, startDate: addDays(now, 70) })
  list = await s.listTasks(ana, { eventId: id })
  expect(list.map((t) => [t.title, t.status, t.due])).toEqual([['Réserver', 'done', addDays(now, 40)], ['Valises', 'open', addDays(now, 69)]])
  await s.deleteTask(ana, list[1].id)
  expect(await s.listTasks(ana, { eventId: id })).toHaveLength(1)
  await s.deleteEvent(ana, id)
  expect((await s.listTasks(ana)).some((t) => t.eventId === id)).toBe(false)
})

test('routine : une tâche par date, seulement à l’approche', async () => {
  const id = await s.createEvent(ana, { ...base, startDate: addDays(now, 1), recurrence: { freq: 'weekly', interval: 1 } }, { steps: [{ title: 'Sac', daysBefore: 1 }] })
  expect((await s.listTasks(ana, { eventId: id })).map((t) => t.due)).toEqual([now, addDays(now, 7), addDays(now, 14)])
  await s.skipOccurrence(ana, id, addDays(now, 8))
  expect((await s.listTasks(ana, { eventId: id })).map((t) => t.due)).toEqual([now, addDays(now, 14)])
})

test('rituel : conflits anonymisés, puis période couverte', async () => {
  const id = await s.createRitual(ana, { title: 'Week-end', scope: 'family', slot: 'weekend', unit: 'month', count: 1, template: 'voyage' })
  const first = (await s.findSlots(ana, id, 1)).slots[0]
  expect(weekday(first.start)).toBe(6)
  await s.createEvent(ben, { title: 'Entretien secret', scope: 'work', startDate: first.start })
  const again = (await s.findSlots(ana, id, 1)).slots
  expect(again.find((x) => x.start === first.start)!.conflicts).toEqual(['ben : occupé'])
  expect(again.at(-1)!.start).toBe(first.start)
  const eventId = await s.planRitual(ana, id, { title: 'Annecy', startDate: again[0].start, endDate: again[0].end })
  const ritual = (await s.listRituals(ben)).find((r) => r.id === id)!
  expect(ritual.periods[1].missing).toBe(0)
  const tasks = await s.listTasks(ben, { eventId })
  expect(tasks).toHaveLength(12)
  expect(tasks.every((t) => diffDays(now, t.due!) >= 0)).toBe(true)
})

test('OAuth : PKCE, code à usage unique, renouvellement, révocation', async () => {
  const back = 'https://claude.ai/api/mcp/auth_callback'
  await expect(oauth.registerClient({ redirect_uris: ['http://evil.example/cb'] })).rejects.toThrow()
  await expect(oauth.registerClient({ redirect_uris: ['javascript:alert(1)'] })).rejects.toThrow()
  const client = await oauth.registerClient({ client_name: 'Claude', redirect_uris: [back, 'http://localhost/callback'] })
  const ask = { client_id: client.id, redirect_uri: back, response_type: 'code', code_challenge: sha256('verif'), code_challenge_method: 'S256', resource: 'https://m.fr/mcp' }
  await expect(oauth.checkAuthRequest({ ...ask, redirect_uri: 'https://evil.example/' }, 'https://m.fr')).rejects.toThrow()
  await expect(oauth.checkAuthRequest({ ...ask, resource: 'https://autre.fr/mcp' }, 'https://m.fr')).rejects.toThrow()
  await oauth.checkAuthRequest({ ...ask, redirect_uri: 'http://localhost:3118/callback' }, 'https://m.fr')
  const request = await oauth.checkAuthRequest(ask, 'https://m.fr')
  const form = (code: string, code_verifier: string) => new URLSearchParams({ grant_type: 'authorization_code', client_id: client.id, redirect_uri: back, code, code_verifier })
  await expect(oauth.exchangeToken(form(await oauth.issueCode(ana, request), 'faux'))).rejects.toThrow()
  const code = await oauth.issueCode(ana, request)
  const tokens = await oauth.exchangeToken(form(code, 'verif'))
  await expect(oauth.exchangeToken(form(code, 'verif'))).rejects.toThrow()
  expect((await oauth.verifyAccess(tokens.access_token))?.userId).toBe('u-ana')
  const refresh = new URLSearchParams({ grant_type: 'refresh_token', client_id: client.id, refresh_token: tokens.refresh_token })
  const next = await oauth.exchangeToken(refresh)
  await expect(oauth.exchangeToken(refresh)).rejects.toThrow()
  expect(await oauth.verifyAccess(tokens.access_token)).toBeNull()
  const [grant] = await oauth.listGrants(ana)
  await oauth.revokeGrant(ben, grant.id)
  expect(await oauth.verifyAccess(next.access_token)).not.toBeNull()
  await oauth.revokeGrant(ana, grant.id)
  expect(await oauth.verifyAccess(next.access_token)).toBeNull()
})

test('projet : ses tâches suivent sa visibilité, puis disparaissent avec lui', async () => {
  const id = await s.createProject(ana, { title: 'Cuisine', scope: 'family' }, [{ title: 'Devis', due: addDays(now, 5) }, { title: 'Peinture' }])
  const mine = await s.createTask(ben, { title: 'Choisir la couleur', scope: 'personal', projectId: id })
  expect((await s.getTask(ana, mine)).scope).toBe('family')
  await s.setTaskDone(ben, mine, true)
  expect((await s.listProjects(ben)).find((p) => p.id === id)).toMatchObject({ open: 2, done: 1, next: { title: 'Devis' } })
  await expect(s.updateTask(ana, mine, { scope: 'work' })).rejects.toThrow('projet')
  await expect(s.getProject(eve, id)).rejects.toThrow('introuvable')
  await expect(s.createTask(eve, { title: 'x', scope: 'family', projectId: id })).rejects.toThrow('introuvable')
  await expect(s.updateProject(ben, id, { scope: 'work' })).rejects.toThrow('Seule la personne')
  await s.updateProject(ana, id, { scope: 'work' })
  await expect(s.getProject(ben, id)).rejects.toThrow('introuvable')
  await expect(s.getTask(ben, mine)).rejects.toThrow('introuvable')
  expect(await s.listTasks(ana, { projectId: id })).toHaveLength(3)
  await s.updateProject(ana, id, { status: 'done' })
  expect((await s.getProject(ana, id))).toMatchObject({ scope: 'work', title: 'Cuisine', status: 'done' })
  await s.deleteProject(ana, id)
  await expect(s.getTask(ana, mine)).rejects.toThrow('introuvable')
})

test('wishlist : surprise gardée, un seul acheteur, liens sûrs', async () => {
  const id = await s.createWish(ben, { title: 'Vélo', scope: 'family', kind: 'gift', forMemberId: 'ben' })
  await s.createWish(ana, { title: 'Montre pour ben', scope: 'personal', kind: 'gift', forMemberId: 'ben' })
  await s.takeWish(ana, id, true)
  expect((await s.listWishes(ana)).find((w) => w.id === id)!.takenById).toBe('ana')
  const seen = await s.listWishes(ben)
  expect(seen.map((w) => w.title)).toEqual(['Vélo'])
  expect(seen[0].takenById).toBeNull()
  await expect(s.takeWish(ben, id, true)).rejects.toThrow('pour toi')
  await expect(s.deleteWish(eve, id)).rejects.toThrow('introuvable')
  expect(s.wishInput.safeParse({ title: 'x', scope: 'family', kind: 'buy', url: 'javascript:alert(1)' }).success).toBe(false)
  expect(s.wishInput.safeParse({ title: 'x', scope: 'family', kind: 'buy', url: 'https://example.com/a' }).success).toBe(true)
})
