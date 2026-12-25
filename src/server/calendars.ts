import { and, asc, eq, inArray, isNotNull, isNull, lt, ne } from 'drizzle-orm'
import { calendars, db, eventChecks, events, prepSteps, projects, tasks, type Scope } from '@/db'
import { addDays } from '@/lib/dates'
import { readFeed, similar, type FeedEvent } from '@/lib/ical'
import { occurrences } from '@/lib/recurrence'
import { actorFor } from './actor'
import { newId } from './crypto'
import { deleteEvent, listOccurrences, syncPrep, today, UserError, type Actor, type Event, type EventInput } from './service'

type Calendar = typeof calendars.$inferSelect
const PAST = 30
const AHEAD = 370
const EVERY = 55 * 60_000
const MAX_BYTES = 15_000_000

/** Seule l'adresse iCal de Google est acceptée : le serveur n'ira lire aucune autre page. */
export function checkUrl(value: string) {
  const url = URL.parse(value.trim().replace(/^webcal:/, 'https:'))
  if (url?.protocol !== 'https:' || url.host !== 'calendar.google.com') throw new UserError('Ce n’est pas une adresse Google Agenda. Elle commence par https://calendar.google.com/calendar/ical/')
  if (!/^\/calendar\/ical\/[^/]+\/(private-[^/]+|public)\/(basic|full)\.ics$/.test(url.pathname)) {
    throw new UserError('Ce n’est pas la bonne adresse. Copie celle de la rubrique « Adresse secrète au format iCal » ; elle se termine par basic.ics.')
  }
  return `https://calendar.google.com${url.pathname}`
}

const ownerEmail = (url: string) => { try { return decodeURIComponent(url.split('/')[5]).toLowerCase() } catch { return undefined } }

async function download(url: string) {
  let res: Response
  try {
    res = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20_000) })
  } catch {
    throw new UserError('Google Agenda ne répond pas. Nouvel essai dans l’heure.')
  }
  if ([401, 403, 404, 410].includes(res.status)) throw new UserError('Google ne reconnaît plus cette adresse. Copie de nouveau l’adresse secrète et ajoute l’agenda.')
  if (!res.ok) throw new UserError('Google Agenda est indisponible. Nouvel essai dans l’heure.')
  const text = await res.text()
  // Un fichier tronqué ferait croire à des suppressions.
  if (text.length > MAX_BYTES || !text.startsWith('BEGIN:VCALENDAR') || !text.trimEnd().endsWith('END:VCALENDAR')) throw new UserError('Google a envoyé un agenda illisible. Rien n’a été changé.')
  return text
}

const fields = (e: FeedEvent) => ({
  title: e.title, location: e.location, startDate: e.startDate, startTime: e.startTime, endDate: e.endDate, endTime: e.endTime, recurrence: e.recurrence, feedExdates: e.exdates,
})
type Slot = Pick<Event, 'title' | 'startDate' | 'startTime' | 'endDate' | 'recurrence' | 'exdates'>

/** Le même rendez-vous, saisi des deux côtés. */
function twin(a: Slot, b: Slot, now: string) {
  if (a.startTime !== b.startTime || Boolean(a.recurrence) !== Boolean(b.recurrence) || !similar(a.title, b.title)) return false
  if (!a.recurrence) return a.startDate === b.startDate
  const next = (e: Slot) => occurrences(e, now, addDays(now, 60)).filter((d) => d >= now)
  // Une série importée à la main a pu commencer plus tard que l'originale.
  const [x, y] = [next(a), next(b)]
  const from = [x[0], y[0]].sort().at(-1)
  return x.length > 0 && y.length > 0 && x.filter((d) => d >= from!).join() === y.filter((d) => d >= from!).join()
}

const chunks = <T>(list: T[], size = 50) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

async function apply(actor: Actor, calendar: Calendar) {
  const now = today(actor)
  const from = addDays(now, -PAST)
  let feed: ReturnType<typeof readFeed>
  const text = await download(calendar.url)
  try {
    feed = readFeed(text, actor.timezone, from, addDays(now, AHEAD), ownerEmail(calendar.url))
  } catch (error) {
    console.error('lecture agenda', error)
    throw new UserError('Google a envoyé un agenda illisible. Rien n’a été changé.')
  }
  const [rows, shared, free] = await Promise.all([
    db.select().from(events).where(eq(events.feedId, calendar.id)),
    // Agenda commun déjà synchronisé par l'autre adulte.
    db.select({ key: events.feedKey }).from(events).where(and(eq(events.householdId, actor.householdId), eq(events.scope, 'family'), isNotNull(events.feedId), ne(events.feedId, calendar.id))),
    db.select().from(events).where(and(eq(events.householdId, actor.householdId), eq(events.ownerId, actor.memberId), isNull(events.feedId))),
  ])
  const byKey = new Map(rows.map((r) => [r.feedKey, r]))
  const taken = new Set(shared.map((s) => s.key))
  const hidden = new Set(calendar.hidden)
  const wanted = feed.events.filter((e) => !hidden.has(e.key) && !hidden.has(e.uid) && (byKey.has(e.key) || !taken.has(e.key)))
  const keys = new Set(wanted.map((e) => e.key))
  // Ce qui est passé reste dans l’historique.
  const gone = rows.filter((r) => !keys.has(r.feedKey!) && (r.recurrence ? !r.recurrence.until || r.recurrence.until >= now : r.endDate >= now))
  if (!feed.events.length && gone.length > 2) throw new UserError('Google a envoyé un agenda vide. Par prudence, rien n’a été retiré.')

  const added: (typeof events.$inferInsert)[] = []
  const changed: { id: string; set: Partial<typeof events.$inferInsert>; moved: boolean }[] = []
  let linked = 0
  for (const e of wanted) {
    const next = fields(e)
    let row = byKey.get(e.key)
    if (!row) {
      const i = free.findIndex((f) => twin(f, { ...next, exdates: e.exdates }, now))
      if (i >= 0) { row = free.splice(i, 1)[0]; linked++ }
    }
    if (!row) {
      const sibling = rows.find((r) => r.feedKey!.split('#')[0] === e.uid)
      added.push({
        id: newId(), householdId: actor.householdId, ownerId: actor.memberId, scope: sibling?.scope ?? calendar.scope, memberIds: sibling?.memberIds ?? [actor.memberId],
        notes: e.notes, exdates: e.exdates, feedId: calendar.id, feedKey: e.key, ...next,
      })
      continue
    }
    // Les dates annulées dans l'app s'ajoutent à celles de Google.
    const exdates = [...new Set([...row.exdates.filter((d) => !row.feedExdates.includes(d)), ...e.exdates])].sort()
    const set = { ...next, exdates, feedId: calendar.id, feedKey: e.key, notes: row.notes || e.notes }
    const differs = (k: keyof typeof set) => JSON.stringify(set[k]) !== JSON.stringify(row[k])
    if ((Object.keys(set) as (keyof typeof set)[]).some(differs)) changed.push({ id: row.id, set, moved: differs('startDate') || differs('recurrence') || differs('exdates') })
  }

  for (const part of chunks(added)) await db.insert(events).values(part).onConflictDoNothing()
  for (const part of chunks(changed)) await db.batch(part.map((c) => db.update(events).set(c.set).where(eq(events.id, c.id))) as never)
  await erase(gone.map((r) => r.id))
  // Les préparatifs encore à faire suivent la nouvelle date.
  for (const part of chunks(changed.filter((c) => c.moved))) {
    await db.delete(tasks).where(and(inArray(tasks.eventId, part.map((c) => c.id)), eq(tasks.status, 'open'), isNotNull(tasks.prepStepId)))
  }
  if (changed.length) await syncPrep(actor)
  return { name: feed.name, added: added.length, changed: changed.length - linked, linked, removed: gone.length }
}

async function erase(ids: string[]) {
  for (const part of chunks(ids)) {
    await db.batch([
      db.delete(tasks).where(inArray(tasks.eventId, part)),
      db.delete(prepSteps).where(inArray(prepSteps.eventId, part)),
      db.delete(eventChecks).where(inArray(eventChecks.eventId, part)),
      db.update(projects).set({ source: null }).where(inArray(projects.source, part.map((id) => `evenement:${id}`))),
      db.delete(events).where(inArray(events.id, part)),
    ])
  }
}

async function sync(actor: Actor, calendar: Calendar) {
  await db.update(calendars).set({ triedAt: Date.now() }).where(eq(calendars.id, calendar.id))
  try {
    const result = await apply(actor, calendar)
    await db.update(calendars).set({ syncedAt: Date.now(), error: '', ...(result.name && { name: result.name }) }).where(eq(calendars.id, calendar.id))
    return result
  } catch (error) {
    if (!(error instanceof UserError)) console.error('synchro agenda', error)
    const message = error instanceof UserError ? error.message : 'La mise à jour a échoué. Nouvel essai dans l’heure.'
    await db.update(calendars).set({ error: message }).where(eq(calendars.id, calendar.id))
    throw new UserError(message)
  }
}

const mine = (actor: Actor, id: string) => and(eq(calendars.id, id), eq(calendars.userId, actor.userId))
async function getCalendar(actor: Actor, id: string) {
  const [calendar] = await db.select().from(calendars).where(mine(actor, id))
  if (!calendar) throw new UserError('Agenda introuvable.')
  return calendar
}

/** Sans l'adresse secrète, qui ne ressort jamais du serveur. */
export async function listCalendars(actor: Actor) {
  const now = today(actor)
  const rows = await db.select().from(calendars).where(eq(calendars.userId, actor.userId)).orderBy(asc(calendars.createdAt))
  if (!rows.length) return []
  const linked = await db.select().from(events).where(inArray(events.feedId, rows.map((r) => r.id)))
  return rows.map(({ id, name, scope, syncedAt, error, hidden }) => ({
    id, name, scope, syncedAt, error, hidden: hidden.length,
    upcoming: linked.filter((e) => e.feedId === id && occurrences(e, now, addDays(now, AHEAD)).length).length,
  }))
}

export async function addCalendar(actor: Actor, input: { url: string; scope: Scope }) {
  const url = checkUrl(input.url)
  const known = await db.select({ url: calendars.url }).from(calendars).where(eq(calendars.userId, actor.userId))
  if (known.some((c) => c.url === url)) throw new UserError('Cet agenda est déjà synchronisé.')
  if (known.length >= 10) throw new UserError('10 agendas au maximum.')
  const [calendar] = await db.insert(calendars).values({ id: newId(), userId: actor.userId, name: 'Google Agenda', url, scope: input.scope }).returning()
  try {
    return await sync(actor, calendar)
  } catch (error) {
    await stop(calendar.id, false)
    throw error
  }
}

export const refreshCalendar = async (actor: Actor, id: string) => sync(actor, await getCalendar(actor, id))

/** Change l'espace de l'agenda et des événements qui l'avaient encore. */
export async function setCalendarScope(actor: Actor, id: string, scope: Scope) {
  const calendar = await getCalendar(actor, id)
  if (calendar.scope === scope) return
  const rows = await db.select({ id: events.id }).from(events).where(and(eq(events.feedId, id), eq(events.scope, calendar.scope)))
  await db.update(calendars).set({ scope }).where(eq(calendars.id, id))
  for (const part of chunks(rows.map((r) => r.id))) {
    await db.batch([
      db.update(events).set({ scope }).where(inArray(events.id, part)),
      db.update(tasks).set({ scope, ownerId: actor.memberId, ...(scope !== 'family' && { assigneeId: actor.memberId }) }).where(inArray(tasks.eventId, part)),
    ])
  }
}

async function stop(id: string, keep: boolean) {
  if (!keep) await erase((await db.select({ id: events.id }).from(events).where(eq(events.feedId, id))).map((e) => e.id))
  await db.batch([
    db.update(events).set({ feedId: null, feedKey: null, feedExdates: [] }).where(eq(events.feedId, id)),
    db.delete(calendars).where(eq(calendars.id, id)),
  ])
}

export async function removeCalendar(actor: Actor, id: string, keep: boolean) {
  await getCalendar(actor, id)
  await stop(id, keep)
}

/** Réaffiche ce qui avait été retiré dans l'app. */
export async function unhide(actor: Actor, id: string) {
  await getCalendar(actor, id)
  await db.update(calendars).set({ hidden: [] }).where(eq(calendars.id, id))
  return refreshCalendar(actor, id)
}

/** Événements saisis à part alors que Google les apporte déjà : proposés au retrait, jamais retirés d'office. */
export async function listDuplicates(actor: Actor) {
  const now = today(actor)
  const all = (await listOccurrences(actor, now, addDays(now, 90))).filter((o) => o.date >= now)
  const google = Map.groupBy(all.filter((o) => o.event.feedId), (o) => o.date)
  const own = Map.groupBy(all.filter((o) => !o.event.feedId && o.event.ownerId === actor.memberId), (o) => o.event.id)
  return [...own.values()].filter((list) => list.every(({ date, event }) =>
    google.get(date)?.some((g) => g.event.startTime === event.startTime && similar(g.event.title, event.title)))).map(([first]) => first)
}

export async function removeDuplicates(actor: Actor, ids: string[]) {
  const known = new Set((await listDuplicates(actor)).map((o) => o.event.id))
  for (const id of new Set(ids)) if (known.has(id)) await deleteEvent(actor, id)
}

/** Empêche un assistant de recopier un rendez-vous que la synchro apporte déjà. */
export async function refuseGoogleCopy(actor: Actor, input: EventInput) {
  const found = (await listOccurrences(actor, input.startDate, input.startDate)).find((o) =>
    o.event.feedId && o.date === input.startDate && o.event.startTime === (input.startTime ?? null) && similar(o.event.title, input.title))
  if (found) throw new UserError(`Déjà présent, synchronisé depuis Google Agenda : « ${found.event.title} » (eventId ${found.event.id}). Ne le recopie pas.`)
}

/** Nom de l'agenda d'origine, pour la personne qui l'a relié. */
export async function calendarName(actor: Actor, event: Event) {
  if (!event.feedId) return null
  const [row] = await db.select({ name: calendars.name }).from(calendars).where(mine(actor, event.feedId))
  return row?.name ?? ''
}

/** Passage régulier : les agendas les plus anciens d'abord, dans le temps imparti. */
export async function syncCalendars(budget = 25_000) {
  const end = Date.now() + budget
  const due = await db.select().from(calendars).where(lt(calendars.triedAt, Date.now() - EVERY)).orderBy(asc(calendars.triedAt)).limit(40)
  let done = 0
  for (const calendar of due) {
    if (Date.now() > end) break
    const actor = await actorFor(calendar.userId)
    if (actor) await sync(actor, calendar).then(() => done++, () => {})
  }
  return done
}
