import { SCOPES, type Scope } from '../lib/scopes'
import type { Rhythm } from '@/lib/planning'
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import type { Recurrence } from '@/lib/recurrence'

/** family : visible par tout le foyer. personal / work : visible par son seul propriétaire. */
export { SCOPES, type Scope }
export const PROJECT_STATUS = ['active', 'paused', 'done'] as const
export const WISH_KINDS = ['buy', 'gift', 'place', 'do'] as const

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
  /** Rappels : heures locales, nul ou 0 = désactivé. */
  morningAt: text('morning_at').default('07:30'),
  eveningAt: text('evening_at').default('20:00'),
  beforeMinutes: integer('before_minutes').notNull().default(30),
  /** Conversation habituelle avec l'assistant, rouverte à chaque relance manuelle. */
  chatUrl: text('chat_url').notNull().default(''),
  /** Rythme de vie, voir lib/planning ; nul = pas encore décrit. */
  rhythm: text('rhythm', { mode: 'json' }).$type<Rhythm>(),
  /** Dernière position partagée, arrondie ; nul = pas de partage. */
  position: text('position', { mode: 'json' }).$type<{ lat: number; lon: number; at: number }>(),
  /** Points automatiques : l'assistant relance de lui-même sur ce qui n'avance pas. */
  proactive: integer('proactive', { mode: 'boolean' }).notNull().default(true),
  checkupAt: integer('checkup_at').notNull().default(0),
  checkupKeys: text('checkup_keys').notNull().default(''),
  createdAt: createdAt(),
})

export const sessions = sqliteTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  expiresAt: integer('expires_at').notNull(),
})

/** Appareil qui reçoit les rappels. Lié à une session : se déconnecter les coupe. */
export const pushDevices = sqliteTable('push_devices', {
  endpoint: text('endpoint').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  sessionHash: text('session_hash').notNull(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: createdAt(),
}, (t) => [index('push_user').on(t.userId)])

/** Rappels déjà partis, pour ne jamais envoyer deux fois le même. */
export const sentReminders = sqliteTable('sent_reminders', {
  userId: text('user_id').notNull().references(() => users.id),
  key: text('key').notNull(),
  sentAt: integer('sent_at').notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.key] })])

export const settings = sqliteTable('settings', { key: text('key').primaryKey(), value: text('value').notNull() })

/** Listes de préparatifs propres au foyer. */
export const templates = sqliteTable('templates', {
  id: id(),
  householdId: text('household_id').notNull().references(() => households.id),
  name: text('name').notNull(),
  steps: text('steps', { mode: 'json' }).$type<{ title: string; daysBefore: number }[]>().notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('templates_name').on(t.householdId, t.name)])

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

/** Agenda Google relié par une personne ; son adresse est secrète et ne quitte pas le serveur. */
export const calendars = sqliteTable('calendars', {
  id: id(),
  userId: text('user_id').notNull().references(() => users.id),
  name: text('name').notNull(),
  url: text('url').notNull(),
  /** Espace donné aux nouveaux événements. */
  scope: text('scope', { enum: SCOPES }).notNull(),
  /** Événements retirés dans l'app, à ne pas ramener. */
  hidden: text('hidden', { mode: 'json' }).$type<string[]>().notNull().default([]),
  triedAt: integer('tried_at').notNull().default(0),
  syncedAt: integer('synced_at'),
  error: text('error').notNull().default(''),
  createdAt: createdAt(),
}, (t) => [index('calendars_user').on(t.userId)])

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
  /** Agenda d'origine et identifiant dans cet agenda ; nul = saisi dans l'app. */
  feedId: text('feed_id').references(() => calendars.id, { onDelete: 'set null' }),
  feedKey: text('feed_key'),
  feedExdates: text('feed_exdates', { mode: 'json' }).$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
}, (t) => [index('events_household').on(t.householdId, t.startDate), uniqueIndex('events_feed').on(t.feedId, t.feedKey)])

/** Étape de préparation d'un événement : devient une tâche datée (une par occurrence). */
export const prepSteps = sqliteTable('prep_steps', {
  id: id(),
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  /** Jours avant l'événement ; négatif = après. */
  daysBefore: integer('days_before').notNull(),
  assigneeId: text('assignee_id').references(() => members.id),
}, (t) => [index('prep_event').on(t.eventId)])

/** Objectif à plusieurs étapes ; ses tâches ont toujours la même visibilité que lui. */
export const projects = sqliteTable('projects', {
  id: id(),
  householdId: text('household_id').notNull().references(() => households.id),
  ownerId: text('owner_id').notNull().references(() => members.id),
  scope: text('scope', { enum: SCOPES }).notNull(),
  title: text('title').notNull(),
  notes: text('notes').notNull().default(''),
  due: text('due'),
  status: text('status', { enum: PROJECT_STATUS }).notNull().default('active'),
  /** Origine : `repas:<lundi>` ou `evenement:<id>`. Évite d'ouvrir deux projets pour la même chose. */
  source: text('source'),
  createdAt: createdAt(),
}, (t) => [index('projects_household').on(t.householdId)])

export const MEAL_SLOTS = ['lunch', 'dinner'] as const
export const meals = sqliteTable('meals', {
  householdId: text('household_id').notNull().references(() => households.id),
  day: text('day').notNull(),
  slot: text('slot', { enum: MEAL_SLOTS }).notNull(),
  title: text('title').notNull(),
}, (t) => [primaryKey({ columns: [t.householdId, t.day, t.slot] })])

/** Questions repoussées à plus tard. */
export const snoozes = sqliteTable('snoozes', {
  userId: text('user_id').notNull().references(() => users.id),
  key: text('key').notNull(),
  until: integer('until').notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.key] })])

/** Étapes proposées par l'assistant : elles ne deviennent des tâches qu'une fois validées dans l'app. */
export const proposals = sqliteTable('proposals', {
  id: id(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  due: text('due'),
  notes: text('notes').notNull().default(''),
  /** Articles à cocher dans cette étape. */
  items: text('items', { mode: 'json' }).$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
}, (t) => [index('proposals_project').on(t.projectId)])

export const wishes = sqliteTable('wishes', {
  id: id(),
  householdId: text('household_id').notNull().references(() => households.id),
  ownerId: text('owner_id').notNull().references(() => members.id),
  scope: text('scope', { enum: SCOPES }).notNull(),
  title: text('title').notNull(),
  kind: text('kind', { enum: WISH_KINDS }).notNull(),
  /** Pour qui ; nul = pour le foyer. */
  forMemberId: text('for_member_id').references(() => members.id),
  url: text('url').notNull().default(''),
  price: text('price').notNull().default(''),
  notes: text('notes').notNull().default(''),
  /** Qui s'en occupe. Caché à la personne à qui l'envie est destinée. */
  takenById: text('taken_by_id').references(() => members.id),
  done: integer('done', { mode: 'boolean' }).notNull().default(false),
  /** Projet lancé à partir de cette envie. */
  projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('wishes_household').on(t.householdId)])

/** Articles d'une tâche, cochés un par un : une ligne chacun, pour que deux personnes cochent en même temps. */
export const items = sqliteTable('items', {
  id: id(),
  taskId: text('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  done: integer('done', { mode: 'boolean' }).notNull().default(false),
  position: integer('position').notNull(),
}, (t) => [index('items_task').on(t.taskId)])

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
  /** Jour et heure où l'on compte la faire ; `due` reste la date limite. */
  plannedOn: text('planned_on'),
  plannedAt: text('planned_at'),
  minutes: integer('minutes'),
  priority: integer('priority', { mode: 'boolean' }).notNull().default(false),
  eventId: text('event_id').references(() => events.id, { onDelete: 'cascade' }),
  prepStepId: text('prep_step_id').references(() => prepSteps.id, { onDelete: 'cascade' }),
  projectId: text('project_id').references(() => projects.id),
  /** Date de l'occurrence, ou « once » pour un événement ponctuel. */
  occurrence: text('occurrence'),
  createdAt: createdAt(),
}, (t) => [
  index('tasks_household').on(t.householdId, t.status, t.due),
  uniqueIndex('tasks_prep_once').on(t.prepStepId, t.occurrence),
])

/** Rendez-vous ou moment de routine coché, pour une date donnée. */
export const eventChecks = sqliteTable('event_checks', {
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  day: text('day').notNull(),
}, (t) => [primaryKey({ columns: [t.eventId, t.day] })])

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

/** Demandes écrites dans l'app, traitées par l'assistant de la personne. Visibles d'elle seule. */
export const requests = sqliteTable('requests', {
  id: id(),
  userId: text('user_id').notNull().references(() => users.id),
  text: text('text').notNull(),
  answer: text('answer'),
  projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
  answeredAt: integer('answered_at'),
  /** Transmise à l'assistant, qui a accusé réception. */
  deliveredAt: integer('delivered_at'),
  attempts: integer('attempts').notNull().default(0),
  /** Envoyée par l'app et non écrite par la personne. */
  auto: integer('auto', { mode: 'boolean' }).notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index('requests_user').on(t.userId, t.createdAt)])

/** Assistants à prévenir d'une nouvelle demande (MCP Events). Le secret, fourni par l'assistant, sert à signer. */
export const eventSubscriptions = sqliteTable('event_subscriptions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  grantId: text('grant_id').notNull().references(() => oauthGrants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  url: text('url').notNull(),
  secret: text('secret').notNull(),
  previousSecret: text('previous_secret'),
  previousUntil: integer('previous_until').notNull().default(0),
  verifiedAt: integer('verified_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  createdAt: createdAt(),
}, (t) => [index('event_subscriptions_user').on(t.userId)])
