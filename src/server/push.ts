import { and, eq, gt, lt } from 'drizzle-orm'
import { generateVAPIDKeys, sendNotification } from 'web-push'
import { db, pushDevices, sentReminders, sessions, settings, users } from '@/db'
import { addDays, nowIn } from '@/lib/dates'
import { dueNotices, type Prefs } from '@/lib/reminders'
import { actorFor } from './actor'
import { listGaps } from './proactive'
import { siteUrl } from './site'
import { getHousehold, listOccurrences, listRituals, listTasks, UserError, type Actor } from './service'

type Session = { tokenHash: string; userId: string }
type Message = { title: string; body: string; url: string; tag: string }

/** Clés d'identification du serveur, créées une fois pour toutes et gardées en base. */
async function vapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const read = async () => (await db.select().from(settings).where(eq(settings.key, 'vapid')))[0]
  let row = await read()
  if (!row) {
    await db.insert(settings).values({ key: 'vapid', value: JSON.stringify(generateVAPIDKeys()) }).onConflictDoNothing()
    row = await read()
  }
  return JSON.parse(row.value)
}

export const publicKey = async () => (await vapidKeys()).publicKey

/** Seuls les services de notification des navigateurs : le serveur n'appelle pas une adresse quelconque. */
const SERVICES = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/

export async function addDevice(session: Session, device: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  const url = URL.canParse(device.endpoint) ? new URL(device.endpoint) : null
  if (!url || url.protocol !== 'https:' || url.port || !SERVICES.test(url.hostname)) throw new UserError('Ce navigateur n’est pas pris en charge pour les rappels.')
  const values = { userId: session.userId, sessionHash: session.tokenHash, p256dh: String(device.keys.p256dh), auth: String(device.keys.auth) }
  await db.insert(pushDevices).values({ endpoint: device.endpoint, ...values }).onConflictDoUpdate({ target: pushDevices.endpoint, set: values })
}

/** Rattache l'appareil à la session en cours, seulement s'il appartenait déjà à cette personne. */
export const refreshDevice = (session: Session, endpoint: string) =>
  db.update(pushDevices).set({ sessionHash: session.tokenHash }).where(and(eq(pushDevices.endpoint, endpoint), eq(pushDevices.userId, session.userId)))

export const removeDevice = (actor: Actor, endpoint: string) =>
  db.delete(pushDevices).where(and(eq(pushDevices.endpoint, endpoint), eq(pushDevices.userId, actor.userId)))

export async function getPrefs(actor: Actor): Promise<Prefs> {
  const [row] = await db.select({ morningAt: users.morningAt, eveningAt: users.eveningAt, beforeMinutes: users.beforeMinutes }).from(users).where(eq(users.id, actor.userId))
  return row
}

export const savePrefs = (actor: Actor, prefs: Prefs) => db.update(users).set(prefs).where(eq(users.id, actor.userId))

/** Appareils dont la session est encore ouverte. */
const devicesOf = (userId?: string) =>
  db.select({ device: pushDevices }).from(pushDevices)
    .innerJoin(sessions, and(eq(pushDevices.sessionHash, sessions.tokenHash), gt(sessions.expiresAt, Date.now())))
    .where(userId ? eq(pushDevices.userId, userId) : undefined)

export type Send = typeof sendNotification

/** Envoie à tous les appareils de la personne ; renvoie le nombre d'envois acceptés. */
export async function notify(userId: string, message: Message, send: Send = sendNotification) {
  const [keys, rows] = await Promise.all([vapidKeys(), devicesOf(userId)])
  const site = siteUrl()
  const subject = site?.startsWith('https://') ? site : 'mailto:rappels@example.com'
  const results = await Promise.all(rows.map(async ({ device }) => {
    try {
      await send({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify(message), {
        vapidDetails: { subject, ...keys }, TTL: 3600, urgency: 'high', timeout: 10_000,
      })
      return true
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) await db.delete(pushDevices).where(eq(pushDevices.endpoint, device.endpoint))
      else console.error('rappel non envoyé', status ?? (error as Error).message)
      return false
    }
  }))
  return results.filter(Boolean).length
}

/** Passage régulier : envoie à chacun ce qui est dû. Peut tourner aussi souvent qu'on veut, sans doublon. */
export async function sendDueReminders(at = new Date(), send?: Send) {
  const ids = [...new Set((await devicesOf()).map((r) => r.device.userId))]
  let sent = 0
  for (const userId of ids) {
    try {
      sent += await remind(userId, at, send)
    } catch (error) {
      console.error('rappels', error) // Un foyer en échec ne bloque pas les autres.
    }
  }
  await db.delete(sentReminders).where(lt(sentReminders.sentAt, at.getTime() - 7 * 86_400_000))
  return sent
}

async function remind(userId: string, at: Date, send?: Send) {
  const actor = await actorFor(userId)
  if (!actor) return 0
  const now = nowIn(actor.timezone, at)
  const tomorrow = addDays(now.date, 1)
  const [prefs, { members }, occurrences, tasks, rituals, gaps] = await Promise.all([
    getPrefs(actor), getHousehold(actor), listOccurrences(actor, now.date, tomorrow), listTasks(actor, { status: 'open' }), listRituals(actor, 1), listGaps(actor),
  ])
  const monday = new Date(`${now.date}T00:00:00Z`).getUTCDay() === 1
  const notices = dueNotices({
    now, tomorrow, prefs, me: actor.memberId, childIds: members.filter((m) => m.kind === 'child').map((m) => m.id), occurrences, tasks,
    toPlan: monday ? rituals.filter((r) => r.periods[0].missing).map((r) => r.title) : [],
    questions: gaps.filter((g) => !g.key.startsWith('rituel:')).map((g) => g.question),
    // Sur Vercel, le passage a lieu au mieux tous les quarts d'heure.
    slack: process.env.VERCEL ? 15 : 0,
  })
  let sent = 0
  for (const { key, ...message } of notices) {
    // Réserver avant d'envoyer : deux passages simultanés ne notifient qu'une fois.
    const claimed = await db.insert(sentReminders).values({ userId, key, sentAt: at.getTime() }).onConflictDoNothing().returning()
    if (!claimed.length) continue
    if (await notify(userId, { ...message, tag: key }, send)) sent++
    else await db.delete(sentReminders).where(and(eq(sentReminders.userId, userId), eq(sentReminders.key, key)))
  }
  return sent
}
