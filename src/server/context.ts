import { eq } from 'drizzle-orm'
import { db, users } from '@/db'
import { nowIn } from '@/lib/dates'
import { PEAKS } from '@/lib/planning'
import { getHousehold, getRhythm, listFacts, UserError, type Actor } from './service'

/** Au-delà, la personne a pu bouger : la position n'est plus donnée comme actuelle. */
const FRESH = 3 * 3_600_000

export async function getPosition(actor: Actor) {
  const [row] = await db.select({ position: users.position }).from(users).where(eq(users.id, actor.userId))
  return row?.position ?? null
}

/** Arrondie à environ un kilomètre : assez pour des idées et des trajets, pas pour une adresse. Seule la dernière est gardée. */
export async function savePosition(actor: Actor, lat: number, lon: number) {
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new UserError('Position illisible.')
  const round = (n: number) => Math.round(n * 100) / 100
  await db.update(users).set({ position: { lat: round(lat), lon: round(lon), at: Date.now() } }).where(eq(users.id, actor.userId))
}

export const forgetPosition = async (actor: Actor) => { await db.update(users).set({ position: null }).where(eq(users.id, actor.userId)) }

/** Contexte joint à chaque demande : l'assistant n'a pas à penser à le chercher. */
export async function contextBrief(actor: Actor) {
  const [{ household, members }, facts, { rhythm: r, known }, position] = await Promise.all([getHousehold(actor), listFacts(actor), getRhythm(actor), getPosition(actor)])
  const now = nowIn(actor.timezone)
  const year = Number(now.date.slice(0, 4))
  const fresh = position && Date.now() - position.at < FRESH
  return {
    now: `${now.date} ${now.time}`, timezone: actor.timezone,
    home: household.homeCity || 'inconnue, à demander si utile',
    currentPosition: fresh ? { lat: position.lat, lon: position.lon, precision: 'environ 1 km', minutesAgo: Math.round((Date.now() - position.at) / 60_000) } : undefined,
    you: actor.name,
    household: members.map((m) => ({ name: m.name, kind: m.kind, age: m.birthYear ? year - m.birthYear : undefined })),
    toKnow: facts.map((f) => f.text),
    rhythm: known ? { day: `${r.dayStart}-${r.dayEnd}`, best: PEAKS[r.peak], work: r.workDays.length ? `jours ${r.workDays.join(', ')} (1 = lundi), ${r.workStart}-${r.workEnd}` : undefined } : undefined,
  }
}
