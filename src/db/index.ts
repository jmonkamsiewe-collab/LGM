import { mkdirSync } from 'node:fs'
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from './schema'

// Les noms TURSO_* sont ceux que l'intégration Turso de Vercel renseigne elle-même.
const remote = process.env.DATABASE_URL || process.env.TURSO_DATABASE_URL
if (!remote && process.env.VERCEL) throw new Error('Aucune base de données. Dans Vercel : onglet Storage, créer une base Turso et la relier à ce projet, puis redéployer.')
const url = remote || 'file:./data/maisonnee.db'
if (url === 'file:./data/maisonnee.db') mkdirSync('./data', { recursive: true })

export const db = drizzle(createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN || undefined }), { schema })
export * from './schema'
