import { and, eq, gt, lte } from 'drizzle-orm'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { db, households, invites, loginAttempts, members, sessions, users } from '@/db'
import { hashPassword, newId, randomToken, sha256, verifyPassword } from './crypto'
import { actorFor } from './actor'
import { UserError, type Actor } from './service'

const COOKIE = 'maisonnee_session'
const DAY = 86_400_000
const SESSION_DAYS = 60
export const COLORS = ['#d6532f', '#1c7c74', '#5b57c2', '#c08a10', '#b23a6b', '#3d7cc9', '#5f8a2b']

export const currentActor = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value
  if (!token) return null
  const [session] = await db.select().from(sessions).where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, Date.now())))
  return session ? actorFor(session.userId) : null
})

export async function requireActor() {
  return (await currentActor()) ?? redirect('/connexion')
}

async function openSession(userId: string) {
  const token = randomToken()
  const expiresAt = Date.now() + SESSION_DAYS * DAY
  await db.delete(sessions).where(lte(sessions.expiresAt, Date.now()))
  await db.insert(sessions).values({ tokenHash: sha256(token), userId, expiresAt })
  setCookie(await cookies(), token, expiresAt)
}

function setCookie(jar: Awaited<ReturnType<typeof cookies>>, token: string, expiresAt: number) {
  const secure = process.env.NODE_ENV === 'production' && !process.env.APP_URL?.startsWith('http://')
  jar.set(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure, path: '/', expires: new Date(expiresAt) })
}

/** Prolonge la session d'un appareil utilisé régulièrement, sans quoi ses rappels s'arrêteraient. */
export async function keepSession() {
  const jar = await cookies()
  const token = jar.get(COOKIE)?.value
  if (!token) return null
  const tokenHash = sha256(token)
  const [session] = await db.select().from(sessions).where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, Date.now())))
  if (!session) return null
  if (session.expiresAt - Date.now() < (SESSION_DAYS - 7) * DAY) {
    const expiresAt = Date.now() + SESSION_DAYS * DAY
    await db.update(sessions).set({ expiresAt }).where(eq(sessions.tokenHash, tokenHash))
    setCookie(jar, token, expiresAt)
  }
  return { tokenHash, userId: session.userId }
}

export async function logOut() {
  const jar = await cookies()
  const token = jar.get(COOKIE)?.value
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)))
  jar.delete(COOKIE)
}

/** Dix essais par quart d'heure et par adresse. */
async function throttle(key: string) {
  const now = Date.now()
  const [row] = await db.select().from(loginAttempts).where(eq(loginAttempts.key, key))
  if (row && row.resetAt > now && row.count >= 10) throw new UserError('Trop d’essais. Réessaie dans un quart d’heure.')
  const next = row && row.resetAt > now ? { count: row.count + 1, resetAt: row.resetAt } : { count: 1, resetAt: now + 15 * 60_000 }
  await db.insert(loginAttempts).values({ key, ...next }).onConflictDoUpdate({ target: loginAttempts.key, set: next })
}

let decoy: Promise<string> | undefined

export async function logIn(email: string, password: string) {
  await throttle(email)
  const [user] = await db.select().from(users).where(eq(users.email, email))
  // Même travail si le compte n'existe pas, pour ne pas révéler quelles adresses sont inscrites.
  const valid = await verifyPassword(password, user?.passwordHash ?? await (decoy ??= hashPassword(randomToken())))
  if (!user || !valid) throw new UserError('Adresse ou mot de passe incorrect.')
  await db.delete(loginAttempts).where(eq(loginAttempts.key, email))
  await openSession(user.id)
}

export async function signUp(input: { name: string; email: string; password: string; household?: string; timezone: string; code?: string; invite?: string }) {
  await throttle(`signup:${input.email}`)
  const passwordHash = await hashPassword(input.password)
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email))
  if (taken) throw new UserError('Un compte existe déjà avec cette adresse.')

  const userId = newId()
  const memberId = newId()
  await db.transaction(async (tx) => {
    let householdId: string
    if (input.invite) {
      // Supprimer d'abord garantit qu'une invitation ne sert qu'une fois.
      const [invite] = await tx.delete(invites)
        .where(and(eq(invites.tokenHash, sha256(input.invite)), gt(invites.expiresAt, Date.now()))).returning()
      if (!invite) throw new UserError('Cette invitation a expiré ou a déjà servi. Demande un nouveau lien.')
      householdId = invite.householdId
    } else {
      // Sans code défini, seul le premier foyer s'inscrit librement : ensuite, il faut une invitation.
      if (process.env.SIGNUP_CODE ? input.code !== process.env.SIGNUP_CODE : (await tx.select({ id: households.id }).from(households).limit(1)).length)
        throw new UserError(process.env.SIGNUP_CODE ? 'Code d’inscription incorrect.' : 'Les inscriptions sont fermées. Demande un lien d’invitation à ton foyer.')
      householdId = newId()
      await tx.insert(households).values({ id: householdId, name: input.household || `Chez ${input.name}`, timezone: input.timezone })
    }
    const count = (await tx.select({ id: members.id }).from(members).where(eq(members.householdId, householdId))).length
    await tx.insert(members).values({ id: memberId, householdId, name: input.name, kind: 'adult', color: COLORS[count % COLORS.length] })
    await tx.insert(users).values({ id: userId, householdId, memberId, email: input.email, passwordHash })
  })
  await openSession(userId)
}

export async function createInvite(actor: Actor) {
  const token = randomToken()
  await db.insert(invites).values({ tokenHash: sha256(token), householdId: actor.householdId, expiresAt: Date.now() + 7 * DAY })
  return token
}

export async function inviteHousehold(token: string) {
  const [row] = await db.select({ name: households.name }).from(invites).innerJoin(households, eq(invites.householdId, households.id))
    .where(and(eq(invites.tokenHash, sha256(token)), gt(invites.expiresAt, Date.now())))
  return row?.name ?? null
}
