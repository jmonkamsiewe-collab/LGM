import { createECDH, randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { beforeAll, beforeEach, expect, test } from 'vitest'
import { generateRequestDetails, type sendNotification } from 'web-push'
import type { Actor } from '@/server/service'

process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), 'maisonnee-')), 'test.db')}`
const { db, households, members, pushDevices, sentReminders, sessions, users } = await import('@/db')
const s = await import('@/server/service')
const push = await import('@/server/push')
const { addDays, weekday } = await import('@/lib/dates')
const { firstDay } = await import('@/lib/routine')

const actor = (id: string): Actor => ({ userId: `u-${id}`, memberId: id, householdId: 'h1', timezone: 'Europe/Paris', name: id })
const ana = actor('ana')
const ben = actor('ben')
const today = s.today(ana)
const DAY = 86_400_000

/** Instant où il est cette heure-là aujourd'hui à Paris. */
function at(time: string) {
  const utc = Date.parse(`${today}T${time}:00Z`)
  const shown = new Date(utc).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })
  const shift = (Date.parse(`${today}T${shown}:00Z`) - utc + DAY) % DAY
  return new Date(utc - shift)
}

type Got = { to: string; title: string; body: string }
let got: Got[] = []
const send = (async (sub: { endpoint: string }, payload: string) => { got.push({ to: sub.endpoint.split('/').at(-1)!, ...JSON.parse(payload) }) }) as unknown as typeof sendNotification
const run = async (time: string) => { got = []; await push.sendDueReminders(at(time), send); return got }

beforeAll(async () => {
  await migrate(db, { migrationsFolder: './drizzle' })
  await db.insert(households).values({ id: 'h1', name: 'Un', timezone: 'Europe/Paris' })
  await db.insert(members).values({ id: 'leo', householdId: 'h1', name: 'Léo', kind: 'child', color: '#000000' })
  for (const a of [ana, ben]) {
    await db.insert(members).values({ id: a.memberId, householdId: 'h1', name: a.name, kind: 'adult', color: '#000000' })
    await db.insert(users).values({ id: a.userId, householdId: 'h1', memberId: a.memberId, email: `${a.name}@x.fr`, passwordHash: '' })
    await db.insert(sessions).values({ tokenHash: `s-${a.name}`, userId: a.userId, expiresAt: Date.now() + 30 * DAY })
    const ecdh = createECDH('prime256v1')
    await push.addDevice({ tokenHash: `s-${a.name}`, userId: a.userId }, {
      endpoint: `https://fcm.googleapis.com/fcm/send/${a.name}`, keys: { p256dh: ecdh.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') },
    })
  }
})
beforeEach(() => db.delete(sentReminders))

test('avant un événement : une seule fois, au bon parent, privé compris', async () => {
  await s.createEvent(ana, { title: 'Dentiste', scope: 'personal', startDate: today, startTime: '14:00', location: 'Centre', memberIds: ['ana'] })
  await s.createEvent(ana, { title: 'Judo', scope: 'family', startDate: today, startTime: '14:10', memberIds: ['leo'] })
  expect(await run('13:20')).toEqual([])
  expect(await run('13:40')).toEqual([
    expect.objectContaining({ to: 'ana', title: '14 h : Dentiste', body: 'Dans 20 min\nCentre' }),
    expect.objectContaining({ to: 'ana', title: '14 h 10 : Judo' }),
    expect.objectContaining({ to: 'ben', title: '14 h 10 : Judo' }),
  ])
  expect(await run('13:41')).toEqual([])
})

test('matin et veille : programme, tâches, préparatifs de demain', async () => {
  await s.createEvent(ana, { title: 'Piscine', scope: 'family', startDate: addDays(today, 1), startTime: '09:00', memberIds: ['leo'] }, { steps: [{ title: 'Préparer le sac', daysBefore: 1 }] })
  await s.createTask(ana, { title: 'Impôts', scope: 'personal', due: today })
  expect(await run('07:29')).toEqual([])
  const morning = await run('07:31')
  expect(morning.find((m) => m.to === 'ana')!.body).toContain('À faire : Impôts')
  expect(morning.find((m) => m.to === 'ben')!.body).not.toMatch(/Impôts|Dentiste/)
  const evening = await run('20:05')
  expect(evening[0].title).toBe('À préparer ce soir')
  expect(evening[0].body).toBe('Préparer le sac (Piscine)\nDemain 9 h Piscine')
  await push.savePrefs(ben, { morningAt: null, eveningAt: null, beforeMinutes: 0 })
  await db.delete(sentReminders)
  expect((await run('20:06')).map((m) => m.to)).toEqual(['ana'])
})

test('échec réseau : on réessaie ; appareil disparu : on l’oublie', async () => {
  const fail = (statusCode: number) => (async () => { throw Object.assign(new Error('x'), { statusCode }) }) as unknown as typeof send
  await push.sendDueReminders(at('13:45'), fail(500))
  expect((await run('13:46')).length).toBeGreaterThan(0)
  await db.delete(sentReminders)
  await push.sendDueReminders(at('13:47'), fail(410))
  expect(await db.select().from(pushDevices).where(eq(pushDevices.endpoint, 'https://fcm.googleapis.com/fcm/send/ana'))).toHaveLength(0)
})

test('session fermée : plus aucun rappel ; adresse quelconque refusée', async () => {
  const keys = { p256dh: 'x', auth: 'y' }
  const session = { tokenHash: 's-ana', userId: ana.userId }
  await push.addDevice(session, { endpoint: 'https://web.push.apple.com/ana', keys })
  await db.delete(sessions).where(eq(sessions.tokenHash, 's-ana'))
  expect((await run('13:50')).filter((m) => m.to === 'ana')).toEqual([])
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://169.254.169.254/x', 'https://fcm.googleapis.com.evil.fr/x', 'https://evilpush.apple.com/x', 'abc'])
    await expect(push.addDevice(session, { endpoint, keys })).rejects.toThrow('pris en charge')
})

test('message réellement chiffré et signé par la bibliothèque', async () => {
  const [device] = await db.select().from(pushDevices).where(eq(pushDevices.userId, ben.userId))
  const details: { headers: Record<string, unknown>; body: Buffer }[] = []
  const real = (async (...args: Parameters<typeof generateRequestDetails>) => { details.push(generateRequestDetails(...args) as never) }) as unknown as typeof send
  expect(device).toBeTruthy()
  expect(await push.notify(ben.userId, { title: 'Essai', body: '', url: '/', tag: 't' }, real)).toBe(1)
  expect(String(details[0].headers.Authorization)).toMatch(/^vapid t=/)
  expect(details[0].body.toString()).not.toContain('Essai')
})

test('pause : seulement la période, puis rétablie', async () => {
  const id = await s.createEvent(ana, { title: 'École', scope: 'family', startDate: addDays(today, 1), recurrence: { freq: 'daily', interval: 1 } }, { steps: [{ title: 'Cartable', daysBefore: 1 }] })
  const count = async () => (await s.listTasks(ana, { eventId: id })).length
  const before = await count()
  expect(await s.pauseRoutines(ana, [id], addDays(today, 3), addDays(today, 5))).toBe(3)
  expect(await s.pauseRoutines(ana, [id], addDays(today, 3), addDays(today, 5))).toBe(0)
  expect(await count()).toBe(before - 3)
  expect((await s.listOccurrences(ana, today, addDays(today, 6))).filter((o) => o.event.id === id).map((o) => o.date)).toEqual([1, 2, 6].map((n) => addDays(today, n)))
  await s.resumeRoutine(ana, id)
  expect(await count()).toBe(before)
})

test('modèles du foyer : enregistrés, remplacés, utilisés par un rituel, supprimés', async () => {
  const id = await s.createEvent(ana, { title: 'Ski', scope: 'family', startDate: addDays(today, 40) }, { steps: [{ title: 'Louer les skis', daysBefore: 10 }] })
  await s.saveTemplate(ana, id, 'Ski')
  await s.addSteps(ana, id, [{ title: 'Forfaits', daysBefore: 3 }])
  await s.saveTemplate(ben, id, 'Ski')
  const [own] = await s.listTemplates(ben)
  expect(own.steps).toHaveLength(2)
  const ritual = await s.createRitual(ana, { title: 'Week-end neige', scope: 'family', slot: 'weekend', unit: 'month', count: 1, template: `own:${own.id}` })
  const { slots } = await s.findSlots(ana, ritual, 1)
  const planned = await s.planRitual(ana, ritual, { title: 'Neige', startDate: slots[0].start, endDate: slots[0].end })
  expect((await s.listSteps(ana, planned)).map((x) => x.title).sort()).toEqual(['Forfaits', 'Louer les skis'])
  await s.deleteTemplate(ana, own.id)
  expect((await s.listRituals(ana)).find((r) => r.id === ritual)!.template).toBe('')
})

test('premier jour d’une routine', () => {
  const day = firstDay(today, [3])
  expect(weekday(day)).toBe(3)
  expect(day >= today && day < addDays(today, 7)).toBe(true)
})
