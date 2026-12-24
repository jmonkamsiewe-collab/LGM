import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import type { Recurrence } from '@/lib/recurrence'

/** family : visible par tout le foyer. personal / work : visible par son seul propriétaire. */
export const SCOPES = ['family', 'personal', 'work'] as const
export type Scope = (typeof SCOPES)[number]

const id = () => text('id').primaryKey()
const createdAt = () => integer('created_at').notNull().$defaultFn(() => Date.now())

export const households = sqliteTable('households', {
  id: id(),
  name: text('name').notNull(),
  timezone: text('timezone').notNull(),
  homeCity: text('home_city').notNull().default(''),
  createdAt: createdAt(),
})

export const members = sqliteTable('members', {
  id: id(),
  householdId: text('household_id').notNull().references(() => households.id),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['adult', 'child'] }).notNull(),
  color: text('color').notNull(),
  birthYear: integer('birth_year'),
  createdAt: createdAt(),
}, (t) => [index('members_household').on(t.householdId)])

export const users = sqliteTable('users', {
  id: id(),
  householdId: text('household_id').notNull().references(() => households.id),
  memberId: text('member_id').notNull().references(() => members.id),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: createdAt(),
})

export const sessions = sqliteTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  expiresAt: integer('expires_at').notNull(),
})

export const invites = sqliteTable('invites', {
  tokenHash: text('token_hash').primaryKey(),
  householdId: text('household_id').notNull().references(() => households.id),
  expiresAt: integer('expires_at').notNull(),
})

export const loginAttempts = sqliteTable('login_attempts', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  resetAt: integer('reset_at').notNull(),
})

export const rituals = sqliteTable('rituals', {
  id: id(),
  householdId: text('household_id').notNull().references(() => households.id),
  ownerId: text('owner_id').notNull().references(() => members.id),
  scope: text('scope', { enum: SCOPES }).notNull(),
  title: text('title').notNull(),
  slot: text('slot', { enum: ['weekend', 'day', 'evening'] }).notNull(),
  unit: text('unit', { enum: ['week', 'month', 'quarter'] }).notNull(),
  count: integer('count').notNull(),
  preferences: text('preferences').notNull().default(''),
  template: text('template').notNull().default(''),
  createdAt: createdAt(),
}, (t) => [index('rituals_household').on(t.householdId)])

export const suggestions = sqliteTable('suggestions', {
  id: id(),
  ritualId: text('ritual_id').notNull().references(() => rituals.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  place: text('place').notNull().default(''),
  why: text('why').notNull().default(''),
  budget: text('budget').notNull().default(''),
  createdAt: createdAt(),
}, (t) => [index('suggestions_ritual').on(t.ritualId)])

export const events = sqliteTable('events', {
  id: id(),
  householdId: text('household_id').notNull().references(() => households.id),
  ownerId: text('owner_id').notNull().references(() => members.id),
  scope: text('scope', { enum: SCOPES }).notNull(),
  title: text('title').notNull(),
  /** Dates et heures « murales », dans le fuseau du foyer. Heure nulle = journée entière. */
  startDate: text('start_date').notNull(),
  startTime: text('start_time'),
  endDate: text('end_date').notNull(),
  endTime: text('end_time'),
  location: text('location').notNull().default(''),
  notes: text('notes').notNull().default(''),
  memberIds: text('member_ids', { mode: 'json' }).$type<string[]>().notNull(),
  recurrence: text('recurrence', { mode: 'json' }).$type<Recurrence>(),
  exdates: text('exdates', { mode: 'json' }).$type<string[]>().notNull().default([]),
  ritualId: text('ritual_id').references(() => rituals.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('events_household').on(t.householdId, t.startDate)])

/** Étape de préparation d'un événement : devient une tâche datée (une par occurrence). */
export const prepSteps = sqliteTable('prep_steps', {
  id: id(),
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  /** Jours avant l'événement ; négatif = après. */
  daysBefore: integer('days_before').notNull(),
  assigneeId: text('assignee_id').references(() => members.id),
}, (t) => [index('prep_event').on(t.eventId)])

export const tasks = sqliteTable('tasks', {
  id: id(),
  householdId: text('household_id').notNull().references(() => households.id),
  ownerId: text('owner_id').notNull().references(() => members.id),
  scope: text('scope', { enum: SCOPES }).notNull(),
  title: text('title').notNull(),
  notes: text('notes').notNull().default(''),
  due: text('due'),
  assigneeId: text('assignee_id').references(() => members.id),
  status: text('status', { enum: ['open', 'done', 'skipped'] }).notNull().default('open'),
  completedOn: text('completed_on'),
  eventId: text('event_id').references(() => events.id, { onDelete: 'cascade' }),
  prepStepId: text('prep_step_id').references(() => prepSteps.id, { onDelete: 'cascade' }),
  /** Date de l'occurrence, ou « once » pour un événement ponctuel. */
  occurrence: text('occurrence'),
  createdAt: createdAt(),
}, (t) => [
  index('tasks_household').on(t.householdId, t.status, t.due),
  uniqueIndex('tasks_prep_once').on(t.prepStepId, t.occurrence),
])

/** Ce que l'assistant doit savoir : goûts, contraintes, habitudes. */
export const facts = sqliteTable('facts', {
  id: id(),
  householdId: text('household_id').notNull().references(() => households.id),
  ownerId: text('owner_id').notNull().references(() => members.id),
  scope: text('scope', { enum: SCOPES }).notNull(),
  text: text('text').notNull(),
  createdAt: createdAt(),
}, (t) => [index('facts_household').on(t.householdId)])

export const oauthClients = sqliteTable('oauth_clients', {
  id: id(),
  name: text('name').notNull(),
  redirectUris: text('redirect_uris', { mode: 'json' }).$type<string[]>().notNull(),
  createdAt: createdAt(),
})

export const oauthCodes = sqliteTable('oauth_codes', {
  codeHash: text('code_hash').primaryKey(),
  clientId: text('client_id').notNull().references(() => oauthClients.id),
  userId: text('user_id').notNull().references(() => users.id),
  redirectUri: text('redirect_uri').notNull(),
  challenge: text('challenge').notNull(),
  expiresAt: integer('expires_at').notNull(),
})

/** Une ligne par assistant connecté ; les deux jetons sont renouvelés ensemble. */
export const oauthGrants = sqliteTable('oauth_grants', {
  id: id(),
  clientId: text('client_id').notNull().references(() => oauthClients.id),
  userId: text('user_id').notNull().references(() => users.id),
  accessHash: text('access_hash').notNull().unique(),
  accessExpiresAt: integer('access_expires_at').notNull(),
  refreshHash: text('refresh_hash').notNull().unique(),
  refreshExpiresAt: integer('refresh_expires_at').notNull(),
  lastUsedAt: integer('last_used_at'),
  createdAt: createdAt(),
})
