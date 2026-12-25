import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { beforeAll, expect, test, vi } from 'vitest'
import { readFeed, similar } from '@/lib/ical'
import type { Actor } from '@/server/service'

process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), 'maisonnee-')), 'test.db')}`
const { calendars, db, events, households, members, users } = await import('@/db')
const s = await import('@/server/service')
const c = await import('@/server/calendars')
const { addDays, startOfWeek } = await import('@/lib/dates')

const ana: Actor = { userId: 'u-ana', memberId: 'ana', householdId: 'h', timezone: 'Europe/Paris', name: 'ana' }
const ben: Actor = { ...ana, userId: 'u-ben', memberId: 'ben', name: 'ben' }
const now = s.today(ana)
const url = (who: string) => `https://calendar.google.com/calendar/ical/${who}%40x.fr/private-abc123/basic.ics`

const ZONE = (id: string, std: string, dst: string, from: string, to: string) => `BEGIN:VTIMEZONE
TZID:${id}
BEGIN:DAYLIGHT
TZOFFSETFROM:${std}
TZOFFSETTO:${dst}
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;${from}
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:${dst}
TZOFFSETTO:${std}
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;${to}
END:STANDARD
END:VTIMEZONE`
const PARIS = ZONE('Europe/Paris', '+0100', '+0200', 'BYMONTH=3;BYDAY=-1SU', 'BYMONTH=10;BYDAY=-1SU')
const NEW_YORK = ZONE('America/New_York', '-0500', '-0400', 'BYMONTH=3;BYDAY=2SU', 'BYMONTH=11;BYDAY=1SU')
const ev = (uid: string, summary: string, ...lines: string[]) => ['BEGIN:VEVENT', `UID:${uid}`, `SUMMARY:${summary}`, ...lines, 'END:VEVENT'].join('\n')
const ics = (...list: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Mon agenda', PARIS, NEW_YORK, ...list, 'END:VCALENDAR', ''].join('\n').replace(/\n/g, '\r\n')
const read = (...list: string[]) => readFeed(ics(...list), 'Europe/Paris', '2027-01-01', '2027-12-31', 'ana@x.fr').events
const d = (date: string) => date.replaceAll('-', '')

test('heures, journées entières et refus', () => {
  const [utc, trip, night] = read(
    ev('utc', 'Appel', 'DTSTART:20270701T120000Z', 'DTEND:20270701T123000Z'),
    ev('trip', 'Vacances', 'DTSTART;VALUE=DATE:20270705', 'DTEND;VALUE=DATE:20270712', 'DESCRIPTION:<b>Train</b><br>8 h &amp; valises'),
    ev('night', 'Fête', 'DTSTART;TZID=Europe/Paris:20270710T200000', 'DTEND;TZID=Europe/Paris:20270711T000000'),
    ev('no', 'Refusé', 'DTSTART:20270701T120000Z', 'ATTENDEE;PARTSTAT=DECLINED:mailto:Ana@x.fr'),
    ev('off', 'Annulé', 'DTSTART:20270701T120000Z', 'STATUS:CANCELLED'),
    ev('old', 'Ancien', 'DTSTART:20200701T120000Z'),
  )
  expect(utc).toMatchObject({ startDate: '2027-07-01', startTime: '14:00', endTime: '14:30' })
  expect(trip).toMatchObject({ startDate: '2027-07-05', endDate: '2027-07-11', startTime: null, notes: 'Train\n8 h & valises' })
  expect(night).toMatchObject({ endDate: '2027-07-10', endTime: '23:59' })
  expect(read(ev('no', 'x', 'DTSTART:20270701T120000Z', 'ATTENDEE;PARTSTAT=DECLINED:mailto:ana@x.fr'), ev('old', 'x', 'DTSTART:20200701T120000Z'))).toEqual([])
})

test('une série reste une routine quand l’app sait la dire, sinon une ligne par date', () => {
  const weekly = read(
    ev('w', 'Judo', 'DTSTART;TZID=Europe/Paris:20260902T170000', 'DTEND;TZID=Europe/Paris:20260902T180000', 'RRULE:FREQ=WEEKLY;UNTIL=20270630T215959Z;BYDAY=WE,FR', 'EXDATE;TZID=Europe/Paris:20270106T170000'),
    ev('w', 'Judo déplacé', 'RECURRENCE-ID;TZID=Europe/Paris:20270113T170000', 'DTSTART;TZID=Europe/Paris:20270114T180000', 'DTEND;TZID=Europe/Paris:20270114T190000'),
  )
  expect(weekly.find((e) => e.key === 'w')).toMatchObject({ startTime: '17:00', recurrence: { freq: 'weekly', byWeekday: [3, 5], until: '2027-06-30' }, exdates: ['2027-01-06', '2027-01-13'] })
  expect(weekly.find((e) => e.key === 'w#2027-01-13')).toMatchObject({ title: 'Judo déplacé', startDate: '2027-01-14', startTime: '18:00' })
  expect(weekly).toHaveLength(2)

  const [count] = read(ev('n', 'Kiné', 'DTSTART:20270104T090000Z', 'RRULE:FREQ=WEEKLY;COUNT=5'))
  expect(count.recurrence).toMatchObject({ until: '2027-02-01' })
  const second = read(ev('m', 'Conseil', 'DTSTART;TZID=Europe/Paris:20270112T180000', 'RRULE:FREQ=MONTHLY;BYDAY=2TU'))
  expect(second.slice(0, 3).map((e) => e.startDate)).toEqual(['2027-01-12', '2027-02-09', '2027-03-09'])
  // New York change d'heure deux semaines avant Paris : l'heure locale varie.
  const call = read(ev('us', 'Call US', 'DTSTART;TZID=America/New_York:20270305T100000', 'RRULE:FREQ=WEEKLY;COUNT=5'))
  expect(call.map((e) => e.startTime)).toEqual(['16:00', '16:00', '15:00', '15:00', '16:00'].filter((_, i) => i < call.length))
  expect(read(ev('b', 'Anniversaire', 'DTSTART;VALUE=DATE:19900514', 'RRULE:FREQ=YEARLY'))[0]).toMatchObject({ startDate: '1990-05-14', recurrence: { freq: 'yearly' } })
})

test('titres proches', () => {
  expect(similar('Dentiste Léo', 'RDV dentiste de Leo')).toBe(true)
  expect(similar('Réunion équipe', 'Réunion parents')).toBe(false)
  expect(similar('Judo', 'Piscine')).toBe(false)
})

let body = ''
let status = 200
beforeAll(async () => {
  await migrate(db, { migrationsFolder: './drizzle' })
  await db.insert(households).values({ id: 'h', name: 'Un', timezone: 'Europe/Paris' })
  for (const a of [ana, ben]) {
    await db.insert(members).values({ id: a.memberId, householdId: 'h', name: a.name, kind: 'adult', color: '#000000' })
    await db.insert(users).values({ id: a.userId, householdId: 'h', memberId: a.memberId, email: `${a.name}@x.fr`, passwordHash: '' })
  }
  vi.stubGlobal('fetch', async () => new Response(body, { status }))
})

test('seule une adresse iCal de Google est lue', () => {
  expect(c.checkUrl(` webcal://calendar.google.com/calendar/ical/a%40x.fr/private-1/basic.ics `)).toBe('https://calendar.google.com/calendar/ical/a%40x.fr/private-1/basic.ics')
  for (const bad of ['http://calendar.google.com/calendar/ical/a/private-1/basic.ics', 'https://calendar.google.com.evil.fr/calendar/ical/a/private-1/basic.ics', 'https://169.254.169.254/x.ics', 'https://calendar.google.com/calendar/embed?src=a', 'https://calendar.google.com@evil.fr/calendar/ical/a/private-1/basic.ics', '']) {
    expect(() => c.checkUrl(bad)).toThrow()
  }
})

test('synchro : reprise de l’existant, suivi des changements, rien de perdu', async () => {
  const day = addDays(now, 10)
  const monday = addDays(startOfWeek(now), -70)
  const dentist = await s.createEvent(ana, { title: 'RDV dentiste Léo', scope: 'family', startDate: day, startTime: '10:00', notes: 'Carnet de santé' }, { steps: [{ title: 'Préparer le carnet', daysBefore: 2 }] })
  const judo = await s.createEvent(ana, { title: 'Judo', scope: 'family', startDate: addDays(startOfWeek(now), 7), startTime: '17:00', recurrence: { freq: 'weekly', interval: 1, byWeekday: [1] } })
  const single = await s.createEvent(ana, { title: 'Yoga', scope: 'personal', startDate: addDays(startOfWeek(now), 8), startTime: '12:00' })
  const feed = (when: string, ...more: string[]) => ics(
    ev('dent', 'Dentiste Léo', `DTSTART;TZID=Europe/Paris:${d(when)}T100000`, `DTEND;TZID=Europe/Paris:${d(when)}T103000`),
    ev('judo', 'Judo', `DTSTART;TZID=Europe/Paris:${d(monday)}T170000`, `DTEND;TZID=Europe/Paris:${d(monday)}T180000`, 'RRULE:FREQ=WEEKLY'),
    ev('yoga', 'Yoga', `DTSTART;TZID=Europe/Paris:${d(addDays(monday, 1))}T120000`, 'RRULE:FREQ=WEEKLY'), ...more)
  body = feed(day, ev('boss', 'Point équipe', `DTSTART;TZID=Europe/Paris:${d(day)}T140000`), ev('past', 'Hier', `DTSTART;VALUE=DATE:${d(addDays(now, -5))}`))
  expect(await c.addCalendar(ana, { url: url('ana'), scope: 'work' })).toMatchObject({ added: 3, linked: 2, removed: 0 })
  await expect(c.addCalendar(ana, { url: url('ana'), scope: 'work' })).rejects.toThrow('déjà')

  // L'événement existant est relié : espace, notes et préparatifs restent.
  expect(await s.getEvent(ben, dentist)).toMatchObject({ title: 'Dentiste Léo', scope: 'family', notes: 'Carnet de santé', endTime: '10:30' })
  expect((await s.getEvent(ana, judo)).feedKey).toBe('judo')
  expect((await s.listOccurrences(ben, now, addDays(now, 20))).map((o) => o.event.title)).not.toContain('Point équipe')
  const [listed] = await c.listCalendars(ana)
  expect(listed).toMatchObject({ name: 'Mon agenda', scope: 'work', error: '' })
  expect(JSON.stringify(listed)).not.toContain('private-')
  expect(await c.listCalendars(ben)).toEqual([])
  expect((await c.refreshCalendar(ana, listed.id))).toMatchObject({ added: 0, changed: 0, linked: 0, removed: 0 })
  await expect(c.refreshCalendar(ben, listed.id)).rejects.toThrow('introuvable')

  // Yoga saisi une fois, alors que Google a la série : proposé au retrait, pas supprimé d'office.
  expect((await c.listDuplicates(ana)).map((o) => o.event.id)).toEqual([single])
  await c.removeDuplicates(ana, [single, dentist])
  await expect(s.getEvent(ana, single)).rejects.toThrow()
  await expect(c.refuseGoogleCopy(ana, { title: 'Dentiste', scope: 'family', startDate: day, startTime: '10:00' })).rejects.toThrow('Déjà présent')

  // Déplacé dans Google : la date et les préparatifs suivent, le reclassement tient.
  const boss = (await s.listOccurrences(ana, day, day)).find((o) => o.event.title === 'Point équipe')!.event
  await s.updateEvent(ana, boss.id, { ...boss, scope: 'personal' })
  await expect(s.updateEvent(ana, boss.id, { ...boss, title: 'Autre' })).rejects.toThrow('Google Agenda')
  await s.skipOccurrence(ana, judo, addDays(startOfWeek(now), 14))
  body = feed(addDays(day, 3), ev('boss', 'Point équipe', `DTSTART;TZID=Europe/Paris:${d(day)}T150000`))
  expect(await c.refreshCalendar(ana, listed.id)).toMatchObject({ added: 0, changed: 2, removed: 0 })
  expect((await s.listTasks(ana, { eventId: dentist })).map((t) => t.due)).toEqual([addDays(day, 1)])
  expect(await s.getEvent(ana, boss.id)).toMatchObject({ startTime: '15:00', scope: 'personal' })
  expect((await s.getEvent(ana, judo)).exdates).toEqual([addDays(startOfWeek(now), 14)])
  expect((await s.listOccurrences(ana, addDays(now, -5), addDays(now, -5))).map((o) => o.event.title)).toContain('Hier')

  // Retiré dans l'app : ne revient pas, sauf demande.
  await s.deleteEvent(ana, boss.id)
  expect(await c.refreshCalendar(ana, listed.id)).toMatchObject({ added: 0 })
  expect(await c.unhide(ana, listed.id)).toMatchObject({ added: 1 })

  // Flux cassé, vide ou refusé : rien ne disparaît.
  const count = async () => (await db.select().from(events).where(eq(events.feedId, listed.id))).length
  const before = await count()
  const good = body
  for (const bad of [good.slice(0, -40), '<html>', ics()]) { body = bad; await expect(c.refreshCalendar(ana, listed.id)).rejects.toThrow() }
  body = good; status = 404
  await expect(c.refreshCalendar(ana, listed.id)).rejects.toThrow('ne reconnaît plus')
  status = 200
  expect(await count()).toBe(before)
  expect((await c.listCalendars(ana))[0].error).toContain('ne reconnaît plus')

  // Passage automatique, une fois par heure au plus.
  expect(await c.syncCalendars()).toBe(0)
  body = ics(ev('judo', 'Judo', `DTSTART;TZID=Europe/Paris:${d(monday)}T170000`, `DTEND;TZID=Europe/Paris:${d(monday)}T180000`, 'RRULE:FREQ=WEEKLY'))
  await db.update(calendars).set({ triedAt: 0 })
  expect(await c.syncCalendars()).toBe(1)
  await expect(s.getEvent(ana, dentist)).rejects.toThrow('introuvable')
  expect(await s.listTasks(ana, { eventId: dentist })).toEqual([])
  expect((await c.listCalendars(ana))[0].error).toBe('')

  // Même agenda commun chez l'autre adulte : pas de doublon.
  expect(await c.addCalendar(ben, { url: url('ben'), scope: 'family' })).toMatchObject({ added: 0 })
  await c.setCalendarScope(ana, listed.id, 'personal')
  expect((await s.getEvent(ana, judo)).scope).toBe('family')
  await c.removeCalendar(ana, listed.id, true)
  expect((await s.getEvent(ana, judo)).feedId).toBeNull()
  expect(await c.listCalendars(ana)).toEqual([])
})
