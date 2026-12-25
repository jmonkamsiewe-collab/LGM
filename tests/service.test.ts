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
  // Selon le jour, cette routine occuperait les week-ends du test suivant.
  await s.deleteEvent(ana, id)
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
  const id = await s.createProject(ana, { title: 'Cuisine', scope: 'family' }, [{ title: 'Devis', due: addDays(now, 5) }, { title: 'Peinture' }, { title: 'Dorure' }])
  // Rien n'est ajouté sans validation.
  const { proposed, open } = (await s.listProjects(ben)).find((p) => p.id === id)!
  expect([proposed.length, open]).toEqual([3, 0])
  await expect(s.settleProposals(eve, id, proposed.map((p) => p.id), [])).rejects.toThrow('introuvable')
  expect(await s.settleProposals(ben, id, proposed.map((p) => p.id), proposed.filter((p) => p.title !== 'Dorure').map((p) => p.id))).toBe(2)
  expect((await s.listProjects(ben)).find((p) => p.id === id)!.proposed).toHaveLength(0)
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

test('ma journée : placer, reporter, prioriser, cocher', async () => {
  const day = addDays(now, 3)
  const titles = async (a: Actor, d: string, all = false) => (await s.getDay(a, d, all)).tasks.map((t) => t.title)
  const id = await s.createTask(ana, { title: 'Impôts', scope: 'family', due: day })
  expect(await titles(ben, day)).toContain('Impôts')
  await s.planTask(ana, id, { plannedOn: day, plannedAt: '10:00', minutes: 45, priority: true })
  expect(await s.getTask(ana, id)).toMatchObject({ assigneeId: 'ana', plannedAt: '10:00', minutes: 45, priority: true, due: day })
  expect(await titles(ben, day)).not.toContain('Impôts')
  expect(await titles(ben, day, true)).toContain('Impôts')
  await expect(s.planTask(eve, id, { plannedOn: day })).rejects.toThrow('introuvable')

  for (const t of ['b', 'c']) await s.createTask(ana, { title: t, scope: 'personal', plannedOn: day, priority: true })
  await expect(s.createTask(ana, { title: 'd', scope: 'personal', plannedOn: day, priority: true })).rejects.toThrow('Trois priorités')
  await s.createTask(ben, { title: 'e', scope: 'personal', plannedOn: day, priority: true })

  await s.planTask(ana, id, { plannedOn: addDays(day, 1) })
  expect(await s.getTask(ana, id)).toMatchObject({ plannedAt: null, priority: false, minutes: 45 })
  await s.updateTask(ana, id, { title: 'Impôts 2' })
  expect((await s.getTask(ana, id)).plannedOn).toBe(addDays(day, 1))
  // Prévue un autre jour, une tâche en retard ne revient pas aujourd'hui ; prévue hier et pas faite, si.
  await s.updateTask(ana, id, { due: now })
  expect(await titles(ana, now)).not.toContain('Impôts 2')
  await s.planTask(ana, id, { plannedOn: addDays(now, -1) })
  expect(await titles(ana, now)).toContain('Impôts 2')

  const sport = await s.createEvent(ana, { ...base, title: 'Sport', scope: 'personal', startDate: now, startTime: '07:00', recurrence: { freq: 'daily', interval: 1 } as never })
  await s.checkEvent(ana, sport, now, true)
  const done = async (d: string) => (await s.getDay(ana, d)).occurrences.find((o) => o.event.id === sport)!.done
  expect(await done(now)).toBe(true)
  expect(await done(addDays(now, 1))).toBe(false)
  await expect(s.checkEvent(ben, sport, now, true)).rejects.toThrow('introuvable')
  await expect(s.checkEvent(ana, sport, addDays(now, -1), true)).rejects.toThrow('ce jour-là')
  await s.deleteEvent(ana, sport)
})

test('envie, repas et rendez-vous deviennent des projets, sans doublon ni fuite', async () => {
  const gift = await s.createWish(ana, { title: 'Montre', scope: 'family', kind: 'gift', forMemberId: 'ben' } as never)
  const { projectId } = await s.launchWish(ana, gift)
  expect(await s.launchWish(ana, gift)).toEqual({ projectId, created: false })
  expect((await s.getProject(ana, projectId)).scope).toBe('personal')
  await expect(s.getProject(ben, projectId)).rejects.toThrow('introuvable')
  expect((await s.listWishes(ben)).find((w) => w.id === gift)).toMatchObject({ takenById: null, projectId: null })
  // La personne lance sa propre envie : rien ne trahit la surprise, et le projet secret reste relié.
  expect((await s.launchWish(ben, gift)).created).toBe(true)
  expect((await s.listWishes(ana)).find((w) => w.id === gift)!.projectId).toBe(projectId)

  const toy = await s.createWish(ana, { title: 'Vélo', scope: 'family', kind: 'buy' } as never)
  const bike = await s.launchWish(ana, toy)
  await expect(s.launchWish(ben, toy)).rejects.toThrow('Quelqu’un d’autre')
  await s.updateProject(ana, bike.projectId, { status: 'done' })
  expect((await s.listWishes(ben)).find((w) => w.id === toy)!.done).toBe(true)
  await s.deleteProject(ana, bike.projectId)

  const [first] = await s.planMeals(ana, [{ date: '2031-03-04', slot: 'dinner', title: 'Lasagnes' }])
  const [again] = await s.planMeals(ben, [{ date: '2031-03-05', slot: 'lunch', title: 'Soupe' }])
  expect(first).toMatchObject({ week: '2031-03-03', changed: true })
  expect(again.projectId).toBe(first.projectId)
  expect((await s.getProject(ben, first.projectId)).notes).toMatch(/Lasagnes\n.*Soupe/)
  expect((await s.planMeals(ben, [{ date: '2031-03-05', slot: 'lunch', title: 'Soupe' }]))[0].changed).toBe(false)
  expect(await s.listMeals(eve, '2031-03-03', '2031-03-09')).toEqual([])

  const trip = await s.createEvent(ana, { ...base, title: 'Séminaire', scope: 'work', startDate: addDays(now, 20) })
  const event = await s.launchEvent(ana, trip)
  expect(await s.getProject(ana, event.projectId)).toMatchObject({ scope: 'work', due: addDays(now, 20) })
  expect((await s.launchEvent(ana, trip)).created).toBe(false)
})

test('plan refusé : rien n’est écrit', async () => {
  const day = addDays(now, 9)
  const a = await s.createTask(ana, { title: 'Bien', scope: 'personal' })
  const b = await s.createTask(ana, { title: 'Mal', scope: 'personal' })
  await expect(s.planDay(ana, day, [{ taskId: a, at: '10:00', minutes: 30 }, { taskId: b, at: '10:10', minutes: 30 }])).rejects.toThrow('Plan refusé')
  expect((await s.getTask(ana, a)).plannedOn).toBeNull()
  await s.planDay(ana, day, [{ taskId: a, at: '10:00', minutes: 30 }, { taskId: b, at: '10:40', minutes: 30 }])
  expect((await s.getTask(ana, b)).plannedAt).toBe('10:40')
  await expect(s.planDay(ben, day, [{ taskId: a, minutes: 30 }])).rejects.toThrow('introuvable')
  await s.saveRhythm(ana, { peak: 'evening' })
  expect(await s.getRhythm(ana)).toMatchObject({ known: true, rhythm: { peak: 'evening', fill: 60 } })
  await expect(s.saveRhythm(ana, { dayEnd: '08:30' })).rejects.toThrow('deux heures')
})

test('la liste de courses se coche article par article', async () => {
  const [{ projectId }] = await s.planMeals(ana, [{ date: '2031-05-06', slot: 'dinner', title: 'Gratin' }])
  const shown = async () => (await s.listProjects(ana)).find((p) => p.id === projectId)!.proposed
  // Un nom de rayon seul ne suffit pas ; des articles dans les notes sont repris.
  await expect(s.proposeSteps(ana, projectId, [{ title: 'Légumes' }])).rejects.toThrow('il manque les articles')
  await s.proposeSteps(ana, projectId, [{ title: 'Légumes', items: ['1 kg de courgettes', '2 oignons'] }, { title: 'Crèmerie', notes: '- 1,5 l de lait\n- 6 œufs' }])
  const steps = await shown()
  expect(steps.find((p) => p.title === 'Crèmerie')!.items).toEqual(['1,5 l de lait', '6 œufs'])
  const [veg, milk] = ['Légumes', 'Crèmerie'].map((t) => steps.find((p) => p.title === t)!.id)
  await s.settleProposals(ana, projectId, [veg, milk], [], [`${veg}:0`, `${veg}:1`, `${milk}:1`])
  const get = async (title: string) => (await s.listTasks(ben, { projectId })).filter((t) => t.title === title)
  expect((await get('Crèmerie'))[0].items.map((i) => i.title)).toEqual(['6 œufs'])

  const [task] = await get('Légumes')
  await Promise.all([s.setItemDone(ana, task.items[0].id, true), s.setItemDone(ben, task.items[1].id, true)])
  expect((await get('Légumes'))[0].status).toBe('done')
  await s.setItemDone(ben, task.items[0].id, false)
  expect((await get('Légumes'))[0].status).toBe('open')
  await expect(s.setItemDone(eve, task.items[0].id, true)).rejects.toThrow('introuvable')

  // Un complément rejoint le rayon existant, sans doublon.
  await s.proposeSteps(ana, projectId, [{ title: 'légumes', items: ['2 oignons', 'Ail'] }])
  const [more] = await shown()
  expect(more.items).toEqual(['Ail'])
  await s.settleProposals(ana, projectId, [more.id], [], [`${more.id}:0`])
  expect((await get('Légumes')).map((t) => t.items.map((i) => i.title))).toEqual([['1 kg de courgettes', '2 oignons', 'Ail']])
  await s.deleteProject(ana, projectId)
})
