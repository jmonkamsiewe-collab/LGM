import { eq } from 'drizzle-orm'
import { db, households, members, users } from '@/db'
import type { Actor } from './service'

export async function actorFor(userId: string): Promise<Actor | null> {
  const [row] = await db.select({
    userId: users.id, memberId: users.memberId, householdId: users.householdId, timezone: households.timezone, name: members.name,
  }).from(users).innerJoin(households, eq(users.householdId, households.id)).innerJoin(members, eq(users.memberId, members.id))
    .where(eq(users.id, userId))
  return row ?? null
}
