import { and, eq, gt, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db, households, requests, snoozes, users } from '@/db'
import { addDays, format, isDate, nowIn, startOfWeek, weekday } from '@/lib/dates'
import { actorFor } from './actor'
import { createRequest, listener, listRequests } from './requests'
import { addFact, getHousehold, getRhythm, listFacts, listMeals, listProjects, listRituals, listRoutines, listWishes, today, updateProject, updateWish, UserError, type Actor } from './service'

/** Une information qui manque pour avancer. `input` : on y répond sur place ; sinon `href` mène au bon endroit. */
export type Gap = { key: string; question: string; input?: 'date' | 'text' | 'member'; placeholder?: string; href?: string; action?: string }

/** Ce qu'un assistant humain viendrait demander, le plus urgent d'abord. */
export async function listGaps(actor: Actor): Promise<Gap[]> {
  const now = today(actor)
  // À partir du vendredi, on pense à la semaine suivante.
  const week = addDays(startOfWeek(now), weekday(now) >= 5 ? 7 : 0)
  const [{ household, members }, projects, wishes, rituals, routines, { known }, facts, meals, exchanges, later] = await Promise.all([
    getHousehold(actor), listProjects(actor), listWishes(actor), listRituals(actor, 1), listRoutines(actor), getRhythm(actor), listFacts(actor), listMeals(actor, week, addDays(week, 6)), listRequests(actor),
    db.select({ key: snoozes.key }).from(snoozes).where(and(eq(snoozes.userId, actor.userId), gt(snoozes.until, Date.now()))),
  ])
  const active = projects.filter((p) => p.status === 'active')
  const empty = (p: (typeof active)[number]) => !p.open && !p.done && !p.proposed.length
  const gaps: Gap[] = []
  for (const p of active) {
    const href = `/projets/${p.id}`
    const last = exchanges.findLast((r) => r.projectId === p.id)
    if (p.proposed.length) gaps.push({ key: `valider:${p.id}`, question: `« ${p.title} » : ${p.proposed.length > 1 ? `${p.proposed.length} étapes proposées. Lesquelles` : 'une étape proposée. La'} gardes-tu ?`, href, action: 'Choisir' })
    else if (last?.answer && empty(p)) gaps.push({ key: `repondre:${last.id}`, question: `« ${p.title} » : ton assistant attend ta réponse.`, href, action: 'Répondre' })
  }
  if (!known) gaps.push({ key: 'rythme', question: 'À quel moment es-tu le plus en forme, et quand travailles-tu ? J’organiserai tes journées autour.', href: '/rythme', action: 'Décrire mon rythme' })
  for (const p of active) {
    if (p.due && p.due < now) gaps.push({ key: `retard:${p.id}`, question: `« ${p.title} » devait être fini le ${format(p.due, 'day')}. Quelle est la nouvelle date ?`, input: 'date' })
  }
  if (!meals.length) gaps.push({ key: `repas:${week}`, question: `Que mange-t-on la semaine du ${format(week, 'day')} ?`, href: `/repas?semaine=${week}`, action: 'Choisir les repas' })
  for (const r of rituals) {
    if (r.periods[0].missing) gaps.push({ key: `rituel:${r.id}:${r.periods[0].from}`, question: `« ${r.title} » : quelle date pour ${r.periods[0].label.toLowerCase()} ?`, href: `/rituels/${r.id}?p=0`, action: 'Choisir une date' })
  }
  for (const p of active) {
    if (!p.due) gaps.push({ key: `echeance:${p.id}`, question: `« ${p.title} » : pour quand ?`, input: 'date' })
    if (empty(p) && !exchanges.some((r) => r.projectId === p.id)) gaps.push({ key: `etapes:${p.id}`, question: `« ${p.title} » n’a aucune étape. On prépare le plan ?`, href: `/projets/${p.id}`, action: 'Préparer' })
  }
  for (const m of members) {
    if ((m.kind === 'child' || m.id === actor.memberId) && !routines.some((e) => e.memberIds.includes(m.id))) {
      gaps.push({ key: `routine:${m.id}`, question: m.id === actor.memberId ? 'À quoi ressemble ta semaine type ?' : `À quoi ressemble la semaine type de ${m.name} ?`, href: '/calendrier/routine', action: 'La décrire' })
    }
  }
  if (!household.homeCity) gaps.push({ key: 'ville', question: 'Dans quelle ville habitez-vous ? Ça sert aux idées de sorties.', input: 'text', placeholder: 'Lyon' })
  if (!facts.length) gaps.push({ key: 'contexte', question: 'Que dois-je savoir sur vous ? Budget, goûts, allergies, voiture ou transports.', input: 'text', placeholder: 'Une voiture, pas de porc…' })
  for (const w of wishes) {
    if (w.done || w.projectId) continue
    if (w.kind === 'gift' && !w.forMemberId) gaps.push({ key: `pour:${w.id}`, question: `« ${w.title} » : c’est un cadeau pour qui ?`, input: 'member' })
    if ((w.kind === 'buy' || w.kind === 'gift') && !w.price) gaps.push({ key: `prix:${w.id}`, question: `« ${w.title} » : quel budget ?`, input: 'text', placeholder: 'environ 50 €' })
  }
  return gaps.filter((g) => !later.some((s) => s.key === g.key))
}

export async function answerGap(actor: Actor, key: string, raw: string) {
  const value = raw.trim()
  if (!value) throw new UserError('Il manque ta réponse.')
  const [kind, id] = key.split(':')
  if (kind === 'echeance' || kind === 'retard') {
    if (!isDate(value) || value < today(actor)) throw new UserError('Choisis une date à venir.')
    return updateProject(actor, id, { due: value })
  }
  if (kind === 'prix') return updateWish(actor, id, { price: z.string().max(60, 'Réponse trop longue').parse(value) })
  if (kind === 'pour') return updateWish(actor, id, { forMemberId: value })
  if (kind === 'ville') return void await db.update(households).set({ homeCity: value.slice(0, 120) }).where(eq(households.id, actor.householdId))
  if (kind === 'contexte') return void await addFact(actor, { text: value.slice(0, 500), scope: 'family' })
  throw new UserError('Question inconnue.')
}

export async function snoozeGap(actor: Actor, key: string) {
  const until = Date.now() + 7 * 86_400_000
  await db.insert(snoozes).values({ userId: actor.userId, key: key.slice(0, 200), until }).onConflictDoUpdate({ target: [snoozes.userId, snoozes.key], set: { until } })
}

export async function getProactive(actor: Actor) {
  const [row] = await db.select({ on: users.proactive }).from(users).where(eq(users.id, actor.userId))
  return row?.on ?? false
}
export const setProactive = (actor: Actor, on: boolean) => db.update(users).set({ proactive: on }).where(eq(users.id, actor.userId))

const HOUR = 3_600_000

/**
 * Passage régulier : confie à l'assistant de chacun ce qui n'avance pas, pour qu'il pose ses questions.
 * Une fois par jour au plus, en journée, et seulement s'il y a du nouveau ou après trois jours.
 */
export async function sendCheckups(at = new Date()) {
  let sent = 0
  for (const user of await db.select().from(users).where(eq(users.proactive, true))) {
    try {
      const since = at.getTime() - user.checkupAt
      if (since < 20 * HOUR) continue
      const actor = await actorFor(user.id)
      if (!actor) continue
      const { time } = nowIn(actor.timezone, at)
      if (time < '08:00' || time >= '20:00' || !(await listener(actor))) continue
      const gaps = (await listGaps(actor)).slice(0, 8)
      const keys = gaps.map((g) => g.key).join(' ')
      if (!gaps.length || (keys === user.checkupKeys && since < 72 * HOUR)) continue
      const waiting = await db.select({ id: requests.id }).from(requests).where(and(eq(requests.userId, user.id), isNull(requests.answer), inArray(requests.auto, [true])))
      if (waiting.length) continue
      // Réserver avant d'envoyer : deux passages simultanés n'en créent qu'un.
      const claimed = await db.update(users).set({ checkupAt: at.getTime(), checkupKeys: keys }).where(and(eq(users.id, user.id), eq(users.checkupAt, user.checkupAt))).returning({ id: users.id })
      if (!claimed.length) continue
      await createRequest(actor, `Ce qui attend une réponse :\n${gaps.map((g) => `- ${g.question}`).join('\n')}`.slice(0, 4000), null, true)
      sent++
    } catch (error) {
      console.error('point automatique', error)
    }
  }
  return sent
}
