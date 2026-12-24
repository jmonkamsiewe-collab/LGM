import { migrate } from 'drizzle-orm/libsql/migrator'

// Un aperçu Vercel d'une branche en cours ne doit pas modifier la base en service.
if (process.env.VERCEL_ENV !== 'preview') {
  const { db } = await import('../src/db')
  await migrate(db, { migrationsFolder: './drizzle' })
  console.log('Base de données à jour.')
}
