import { eq } from 'drizzle-orm'
import { db, sessions, users } from '../src/db'
import { hashPassword, randomToken } from '../src/server/crypto'

const email = process.argv[2]?.trim().toLowerCase()
if (!email) throw new Error('Usage : npm run reset-password -- adresse@example.com')
const [user] = await db.select().from(users).where(eq(users.email, email))
if (!user) throw new Error(`Aucun compte pour ${email}`)
const password = randomToken(9)
await db.update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, user.id))
await db.delete(sessions).where(eq(sessions.userId, user.id))
console.log(`Nouveau mot de passe pour ${email} : ${password}`)
