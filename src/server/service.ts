import { and, asc, desc, eq, getTableColumns, gte, inArray, isNotNull, isNull, lt, lte, max, ne, or, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { calendars, db, eventChecks, events, facts, households, items, MEAL_SLOTS, meals, members, prepSteps, PROJECT_STATUS, projects, proposals, requests, rituals, SCOPES, suggestions, tasks, templates, WISH_KINDS, wishes, users, type Scope } from '@/db'
import { addDays, capitalize, diffDays, format, isDate, nowIn, startOfWeek } from '@/lib/dates'
import { parseItems } from '@/lib/checklist'
import { DEFAULT_RHYTHM, reviewPlan, toMinutes, type Rhythm } from '@/lib/planning'
import { dueDate, TEMPLATES, templateSteps, type Step } from '@/lib/prep'
import { occurrences } from '@/lib/recurrence'
import { candidates, periods } from '@/lib/rituals'
import { newId } from './crypto'

/** Personne au nom de qui on agit, depuis l'écran ou depuis son assistant. */
export type Actor = { userId: string; memberId: string; householdId: string; timezone: string; name: string }
export type Event = typeof events.$inferSelect
export type Task = typeof tasks.$inferSelect
export type Member = typeof members.$inferSelect
export type Ritual = typeof rituals.$inferSelect
export type Project = typeof projects.$inferSelect
export type Wish = typeof wishes.$inferSelect
export type Occurrence = { event: Event; date: string; endDate: string }

/** Erreur dont le message peut être montré tel quel. */
export class UserError extends Error {}

const PREP_HORIZON = 14
export const today = (actor: Actor) => nowIn(actor.timezone).date

type Owned = typeof events | typeof tasks | typeof rituals | typeof facts | typeof projects | typeof wishes
/** Règle de confidentialité unique : le familial est partagé, le reste n'appartient qu'à son propriétaire. */
const visible = (table: Owned, actor: Actor): SQL =>
  and(eq(table.householdId, actor.householdId), or(eq(table.scope, 'family'), eq(table.ownerId, actor.memberId)))!

/* ---------- Saisies ---------- */

const text = (max: number) => z.string().trim().max(max, `${max} caractères maximum`)
const title = text(200).min(1, 'Donne un titre')
const date = z.string().refine(isDate, 'Date attendue au format AAAA-MM-JJ')
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue au format HH:MM')
const scope = z.enum(SCOPES).describe('family = partagé avec le foyer ; personal ou work = visible par soi seul')

export const recurrenceInput = z.object({
  freq: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
  interval: z.number().int().min(1).max(52).default(1),
  byWeekday: z.array(z.number().int().min(1).max(7)).max(7).optional().describe('1 = lundi … 7 = dimanche, si weekly'),
  until: date.optional(),
})

export const eventInput = z.object({
  title,
  scope,
  startDate: date,
  startTime: time.nullish().describe('Absent = journée entière'),
  endDate: date.nullish().describe('Par défaut : startDate'),
  endTime: time.nullish(),
  location: text(300).optional(),
  notes: text(4000).optional(),
  memberIds: z.array(z.string()).max(30).optional().describe('Participants ; par défaut soi-même'),
  recurrence: recurrenceInput.nullish(),
})
export type EventInput = z.infer<typeof eventInput>

export const stepInput = z.object({
  title,
  daysBefore: z.number().int().min(-60).max(365).describe('Jours avant l’événement ; négatif = après'),
  assigneeId: z.string().nullish(),
})
export type StepInput = z.infer<typeof stepInput>

export const taskInput = z.object({
  title,
  scope,
  due: date.nullish(),
  assigneeId: z.string().nullish(),
  notes: text(4000).optional(),
  projectId: z.string().nullish().describe('Projet auquel rattacher la tâche ; elle prend alors sa visibilité'),
  plannedOn: date.nullish().describe('Jour où la faire, distinct de due (date limite)'),
  plannedAt: time.nullish().describe('Heure prévue ce jour-là, HH:MM'),
  minutes: z.number().int().min(5).max(720).nullish().describe('Durée estimée'),
  priority: z.boolean().optional().describe('Une des 3 priorités du jour'),
})
export type TaskInput = z.infer<typeof taskInput>

export const ritualInput = z.object({
  title,
  scope,
  slot: z.enum(['weekend', 'day', 'evening']),
  unit: z.enum(['week', 'month', 'quarter']),
  count: z.number().int().min(1).max(7),
  preferences: text(2000).optional().describe('Budget, distance, envies, contraintes'),
  template: text(40).optional(),
})
export type RitualInput = z.infer<typeof ritualInput>

export const projectInput = z.object({
  title,
  scope,
  notes: text(4000).optional().describe('But, contraintes, budget'),
  due: date.nullish().describe('Échéance visée'),
  status: z.enum(PROJECT_STATUS).optional().describe('active, paused ou done'),
})
export type ProjectInput = z.infer<typeof projectInput>

export const wishInput = z.object({
  title,
  scope,
  kind: z.enum(WISH_KINDS).describe('buy = à acheter, gift = idée cadeau, place = lieu à découvrir, do = activité à faire'),
  forMemberId: z.string().nullish().describe('Pour qui ; absent = pour le foyer'),
  url: z.union([z.literal(''), z.url({ protocol: /^https?$/, error: 'Lien attendu, ex. https://…' }).max(1000)]).optional(),
  price: text(60).optional(),
  notes: text(1000).optional(),
})
export type WishInput = z.infer<typeof wishInput>

export const ideaInput = z.object({ title, place: text(200).optional(), why: text(500).optional(), budget: text(80).optional() })
export type IdeaInput = z.infer<typeof ideaInput>

export const memberInput = z.object({
  name: text(60).min(1, 'Donne un prénom'),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  birthYear: z.number().int().min(1900).max(2100).nullable(),
})

/* ---------- Foyer ---------- */

export async function getHousehold(actor: Actor) {
  const [[household], people] = await Promise.all([
    db.select().from(households).where(eq(households.id, actor.householdId)),
    db.select().from(members).where(eq(members.householdId, actor.householdId)).orderBy(asc(members.createdAt)),
  ])
  return { household, members: people }
}

async function checkMembers(actor: Actor, ids: (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))]
  if (!wanted.length) return
  const found = await db.select({ id: members.id }).from(members)
    .where(and(eq(members.householdId, actor.householdId), inArray(members.id, wanted)))
  if (found.length !== wanted.length) throw new UserError('Cette personne ne fait pas partie du foyer.')
}

export async function updateHousehold(actor: Actor, input: { name: string; homeCity: string; timezone: string }) {
  await db.update(households).set(input).where(eq(households.id, actor.householdId))
}

export async function addChild(actor: Actor, input: z.infer<typeof memberInput>) {
  await db.insert(members).values({ id: newId(), householdId: actor.householdId, kind: 'child', ...input })
}

export async function updateMember(actor: Actor, id: string, input: z.infer<typeof memberInput>) {
  await checkMembers(actor, [id])
  await db.update(members).set(input).where(eq(members.id, id))
}

export const listFacts = (actor: Actor) => db.select().from(facts).where(visible(facts, actor)).orderBy(asc(facts.createdAt))

export async function addFact(actor: Actor, input: { text: string; scope: Scope }) {
  const id = newId()
  await db.insert(facts).values({ id, householdId: actor.householdId, ownerId: actor.memberId, ...input })
  return id
}

export const deleteFact = (actor: Actor, id: string) => db.delete(facts).where(and(eq(facts.id, id), visible(facts, actor)))

/* ---------- Événements ---------- */

export async function listOccurrences(actor: Actor, from: string, to: string): Promise<Occurrence[]> {
  const rows = await db.select().from(events).where(and(
    visible(events, actor),
    lte(events.startDate, to),
    or(isNotNull(events.recurrence), gte(events.endDate, from)),
  ))
  return expand(rows, from, to)
}

function expand(rows: Event[], from: string, to: string) {
  return rows
    .flatMap((event) => occurrences(event, from, to).map((d) => ({ event, date: d, endDate: addDays(d, diffDays(event.startDate, event.endDate)) })))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.event.startTime ?? '').localeCompare(b.event.startTime ?? ''))
}

export async function getEvent(actor: Actor, id: string) {
  const [event] = await db.select().from(events).where(and(eq(events.id, id), visible(events, actor)))
  if (!event) throw new UserError('Événement introuvable.')
  return event
}

function normalize(input: EventInput) {
  const endDate = input.endDate ?? input.startDate
  const startTime = input.startTime ?? null
  const endTime = startTime ? input.endTime ?? null : null
  if (endDate < input.startDate) throw new UserError('La fin est avant le début.')
  if (diffDays(input.startDate, endDate) > 365) throw new UserError('Un événement dure un an au maximum.')
  if (endTime && endDate === input.startDate && endTime < startTime!) throw new UserError('L’heure de fin est avant l’heure de début.')
  return {
    title: input.title, scope: input.scope, startDate: input.startDate, startTime, endDate, endTime,
    location: input.location ?? '', notes: input.notes ?? '', recurrence: input.recurrence ?? null,
  }
}

export async function createEvent(actor: Actor, input: EventInput, options: { ritualId?: string; steps?: StepInput[] } = {}) {
  const memberIds = input.memberIds?.length ? input.memberIds : [actor.memberId]
  await checkMembers(actor, memberIds)
  const id = newId()
  await db.insert(events).values({
    id, householdId: actor.householdId, ownerId: actor.memberId, memberIds, ritualId: options.ritualId ?? null, ...normalize(input),
  })
  if (options.steps?.length) await addSteps(actor, id, options.steps)
  return id
}

const ruleKey = (r: Event['recurrence']) => (r ? [r.freq, r.interval, [...(r.byWeekday ?? [])].sort(), r.until ?? ''].join('|') : '')
const sameAsGoogle = (a: Event, b: ReturnType<typeof normalize>) => ruleKey(a.recurrence) === ruleKey(b.recurrence)
  && (['title', 'startDate', 'startTime', 'endDate', 'endTime', 'location'] as const).every((k) => a[k] === b[k])

export async function updateEvent(actor: Actor, id: string, input: EventInput) {
  const before = await getEvent(actor, id)
  const next = normalize(input)
  if (before.feedId && !sameAsGoogle(before, next)) throw new UserError('Cet événement vient de Google Agenda : change son titre, sa date ou son lieu là-bas. Ici, tu peux changer l’espace, les participants et les notes.')
  if (next.scope !== 'family' && before.ownerId !== actor.memberId) {
    throw new UserError('Seule la personne qui a créé l’événement peut le rendre privé.')
  }
  const memberIds = input.memberIds?.length ? input.memberIds : before.memberIds
  await checkMembers(actor, memberIds)
  await db.update(events).set({ ...next, memberIds }).where(eq(events.id, id))
  if (next.scope !== before.scope) {
    await db.update(tasks).set({ scope: next.scope, ownerId: before.ownerId, ...(next.scope !== 'family' && { assigneeId: before.ownerId }) })
      .where(eq(tasks.eventId, id))
  }
  const moved = before.startDate !== next.startDate || JSON.stringify(before.recurrence) !== JSON.stringify(next.recurrence)
  if (moved) {
    // Les préparatifs encore à faire sont recalculés à partir de la nouvelle date.
    await db.delete(tasks).where(and(eq(tasks.eventId, id), eq(tasks.status, 'open'), isNotNull(tasks.prepStepId)))
    await syncPrep(actor)
  }
}

export async function skipOccurrence(actor: Actor, id: string, day: string) {
  const event = await getEvent(actor, id)
  if (!event.recurrence) throw new UserError('Cet événement ne se répète pas.')
  await db.update(events).set({ exdates: [...new Set([...event.exdates, day])] }).where(eq(events.id, id))
  await db.delete(tasks).where(and(eq(tasks.eventId, id), eq(tasks.occurrence, day), eq(tasks.status, 'open')))
}

/** Suspend des routines sur une période (vacances, arrêt) sans toucher au reste de la série. */
export async function pauseRoutines(actor: Actor, ids: string[], from: string, to: string) {
  if (to < from) throw new UserError('La fin de la pause est avant le début.')
  if (diffDays(from, to) > 400) throw new UserError('Une pause dure 400 jours au maximum.')
  let count = 0
  for (const id of new Set(ids)) {
    const event = await getEvent(actor, id)
    if (!event.recurrence) throw new UserError(`« ${event.title} » ne se répète pas.`)
    const days = occurrences(event, from, to).filter((d) => d >= from)
    if (!days.length) continue
    count += days.length
    await db.update(events).set({ exdates: [...event.exdates, ...days] }).where(eq(events.id, id))
    await db.delete(tasks).where(and(eq(tasks.eventId, id), inArray(tasks.occurrence, days), eq(tasks.status, 'open')))
  }
  return count
}

/** Rétablit toutes les dates annulées à venir. */
export async function resumeRoutine(actor: Actor, id: string) {
  const event = await getEvent(actor, id)
  await db.update(events).set({ exdates: event.exdates.filter((d) => d < today(actor) || event.feedExdates.includes(d)) }).where(eq(events.id, id))
  await syncPrep(actor)
}

/** Routines en cours, y compris celles qui sont en pause. */
export async function listRoutines(actor: Actor) {
  const rows = await db.select().from(events).where(and(visible(events, actor), isNotNull(events.recurrence)))
  const now = today(actor)
  return rows.filter((e) => !e.recurrence!.until || e.recurrence!.until >= now)
    .sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? '') || a.title.localeCompare(b.title))
}

export async function deleteEvent(actor: Actor, id: string) {
  const event = await getEvent(actor, id)
  if (event.feedId && event.feedKey) {
    // Toujours présent dans Google : on retient de ne pas le ramener.
    const [calendar] = await db.select().from(calendars).where(eq(calendars.id, event.feedId))
    if (calendar) await db.update(calendars).set({ hidden: [...new Set([...calendar.hidden, event.feedKey])] }).where(eq(calendars.id, calendar.id))
  }
  await db.batch([
    db.delete(tasks).where(eq(tasks.eventId, id)),
    db.delete(prepSteps).where(eq(prepSteps.eventId, id)),
    db.delete(eventChecks).where(eq(eventChecks.eventId, id)),
    db.update(projects).set({ source: null }).where(eq(projects.source, `evenement:${id}`)),
    db.delete(events).where(eq(events.id, id)),
  ])
}

/* ---------- Préparatifs ---------- */

export async function listSteps(actor: Actor, eventId: string) {
  await getEvent(actor, eventId)
  return db.select().from(prepSteps).where(eq(prepSteps.eventId, eventId)).orderBy(desc(prepSteps.daysBefore))
}

export async function addSteps(actor: Actor, eventId: string, steps: StepInput[]) {
  const event = await getEvent(actor, eventId)
  await checkMembers(actor, steps.map((s) => s.assigneeId))
  const known = new Set((await listSteps(actor, eventId)).map((s) => s.title.toLowerCase()))
  const fresh = steps.filter((s) => !known.has(s.title.toLowerCase()) && known.add(s.title.toLowerCase()))
  if (fresh.length) {
    await db.insert(prepSteps).values(fresh.map((s) => ({
      id: newId(), eventId, title: s.title, daysBefore: s.daysBefore,
      assigneeId: event.scope === 'family' ? s.assigneeId ?? null : event.ownerId,
    })))
    await syncPrep(actor)
  }
  return fresh.length
}

export async function removeStep(actor: Actor, stepId: string) {
  const [step] = await db.select().from(prepSteps).where(eq(prepSteps.id, stepId))
  if (!step) return
  await getEvent(actor, step.eventId)
  await db.batch([
    db.delete(tasks).where(and(eq(tasks.prepStepId, stepId), eq(tasks.status, 'open'))),
    db.update(tasks).set({ prepStepId: null }).where(eq(tasks.prepStepId, stepId)),
    db.delete(prepSteps).where(eq(prepSteps.id, stepId)),
  ])
}

/**
 * Transforme les étapes de préparation en tâches datées, sans doublon.
 * Ponctuel : toutes les étapes d'un coup. Récurrent : au fil de l'eau, deux semaines à l'avance.
 */
export async function syncPrep(actor: Actor) {
  const now = today(actor)
  const rows = await db.select({ step: prepSteps, event: events }).from(prepSteps)
    .innerJoin(events, eq(prepSteps.eventId, events.id)).where(visible(events, actor))
  if (!rows.length) return

  const longest = new Map<string, number>()
  for (const { step } of rows) longest.set(step.eventId, Math.max(longest.get(step.eventId) ?? 0, step.daysBefore))

  const fresh: (typeof tasks.$inferInsert)[] = []
  const over: string[] = []
  for (const { step, event } of rows) {
    const max = longest.get(event.id)!
    const dates = event.recurrence
      ? occurrences(event, now, addDays(now, PREP_HORIZON + max)).filter((d) => d >= now)
      : event.startDate >= now ? [event.startDate] : []
    if (!event.recurrence && event.endDate < now && step.daysBefore >= 0) over.push(step.id)
    for (const day of dates) {
      const due = dueDate(day, step.daysBefore, now, max)
      if (event.recurrence && due > addDays(now, PREP_HORIZON)) continue
      fresh.push({
        id: newId(), householdId: event.householdId, ownerId: event.ownerId, scope: event.scope, title: step.title,
        due, assigneeId: step.assigneeId, eventId: event.id, prepStepId: step.id, occurrence: event.recurrence ? day : 'once',
      })
    }
  }
  if (fresh.length) await db.insert(tasks).values(fresh).onConflictDoNothing()
  // Un préparatif oublié n'a plus de sens une fois l'événement passé.
  if (over.length) await db.update(tasks).set({ status: 'skipped' }).where(and(inArray(tasks.prepStepId, over), eq(tasks.status, 'open')))
  await db.update(tasks).set({ status: 'skipped' }).where(and(
    visible(tasks, actor), eq(tasks.status, 'open'), isNotNull(tasks.prepStepId),
    ne(tasks.occurrence, 'once'), lte(tasks.occurrence, addDays(now, -1)), lte(tasks.due, addDays(now, -1)),
  ))
}

/* ---------- Modèles du foyer ---------- */

const OWN = 'own:'
export const listTemplates = (actor: Actor) =>
  db.select().from(templates).where(eq(templates.householdId, actor.householdId)).orderBy(asc(templates.name))

/** Enregistre les étapes d'un événement comme modèle ; un même nom remplace l'ancien. */
export async function saveTemplate(actor: Actor, eventId: string, name: string) {
  const steps = (await listSteps(actor, eventId)).map(({ title, daysBefore }) => ({ title, daysBefore }))
  if (!steps.length) throw new UserError('Ajoute d’abord des étapes à cet événement.')
  await db.insert(templates).values({ id: newId(), householdId: actor.householdId, name, steps })
    .onConflictDoUpdate({ target: [templates.householdId, templates.name], set: { steps } })
}

export async function deleteTemplate(actor: Actor, id: string) {
  await db.batch([
    db.update(rituals).set({ template: '' }).where(and(eq(rituals.householdId, actor.householdId), eq(rituals.template, OWN + id))),
    db.delete(templates).where(and(eq(templates.id, id), eq(templates.householdId, actor.householdId))),
  ])
}

export type TemplateOption = { key: string; label: string; steps: Step[] }

/** Modèles du foyer d'abord, puis ceux de l'app adaptés aux âges. */
export async function templateOptions(actor: Actor, ages: number[] = []): Promise<TemplateOption[]> {
  const own = await listTemplates(actor)
  return [
    ...own.map((t) => ({ key: OWN + t.id, label: t.name, steps: t.steps })),
    ...Object.entries(TEMPLATES).map(([key, t]) => ({ key, label: t.label, steps: templateSteps(key, ages) })),
  ]
}

/* ---------- Tâches ---------- */

export type Item = typeof items.$inferSelect
export type TaskRow = Task & { items: Item[]; eventTitle: string | null; eventDate: string | null; projectTitle: string | null }

export async function listTasks(actor: Actor, filter: { status?: 'open' | 'done'; eventId?: string; projectId?: string; from?: string; to?: string } = {}): Promise<TaskRow[]> {
  await syncPrep(actor)
  const rows = await db.select({ task: tasks, eventTitle: events.title, eventDate: events.startDate, projectTitle: projects.title }).from(tasks)
    .leftJoin(events, eq(tasks.eventId, events.id)).leftJoin(projects, eq(tasks.projectId, projects.id))
    .where(and(
      visible(tasks, actor),
      filter.status ? eq(tasks.status, filter.status) : ne(tasks.status, 'skipped'),
      filter.eventId ? eq(tasks.eventId, filter.eventId) : undefined,
      filter.projectId ? eq(tasks.projectId, filter.projectId) : undefined,
      filter.from ? gte(tasks.due, filter.from) : undefined,
      filter.to ? lte(tasks.due, filter.to) : undefined,
    ))
    .orderBy(isNull(tasks.due), asc(tasks.due), asc(tasks.createdAt))
  const lists = Map.groupBy(rows.length ? await db.select().from(items).where(inArray(items.taskId, rows.map((r) => r.task.id))).orderBy(asc(items.position)) : [], (i) => i.taskId)
  return rows.map(({ task, eventTitle, eventDate, projectTitle }) => ({
    ...task, items: lists.get(task.id) ?? [], eventTitle, projectTitle, eventDate: task.occurrence && task.occurrence !== 'once' ? task.occurrence : eventDate,
  }))
}

export async function getTask(actor: Actor, id: string) {
  const [task] = await db.select().from(tasks).where(and(eq(tasks.id, id), visible(tasks, actor)))
  if (!task) throw new UserError('Tâche introuvable.')
  return task
}

export async function createTask(actor: Actor, input: TaskInput) {
  await checkMembers(actor, [input.assigneeId])
  const scope = input.projectId ? (await getProject(actor, input.projectId)).scope : input.scope
  const plan = await checkPlan(actor, null, input)
  const id = newId()
  await db.insert(tasks).values({
    id, householdId: actor.householdId, ownerId: actor.memberId, scope, title: input.title,
    due: input.due ?? null, notes: input.notes ?? '', projectId: input.projectId ?? null, minutes: input.minutes ?? null, ...plan,
    assigneeId: scope === 'family' ? input.assigneeId ?? null : actor.memberId,
  })
  return id
}

export async function updateTask(actor: Actor, id: string, input: Partial<TaskInput>) {
  const task = await getTask(actor, id)
  await checkMembers(actor, [input.assigneeId])
  const projectId = input.projectId === undefined ? task.projectId : input.projectId
  const scope = projectId ? (await getProject(actor, projectId)).scope : input.scope ?? task.scope
  if (projectId && input.scope && input.scope !== scope) throw new UserError('Cette tâche suit la visibilité de son projet.')
  if (task.eventId && scope !== task.scope) throw new UserError('Cette tâche suit la visibilité de son événement.')
  if (scope !== 'family' && task.ownerId !== actor.memberId) throw new UserError('Seule la personne qui a créé la tâche peut la rendre privée.')
  await db.update(tasks).set({ ...input, ...(await checkPlan(actor, task, input)), scope, ...(scope !== 'family' && { assigneeId: task.ownerId }) }).where(eq(tasks.id, id))
}

/** Sans jour prévu, ni heure ni priorité. Trois priorités par jour et par personne. */
async function checkPlan(actor: Actor, task: Task | null, input: Partial<TaskInput>) {
  const plannedOn = (input.plannedOn === undefined ? task?.plannedOn : input.plannedOn) ?? null
  // L'heure prévue ne vaut que pour son jour.
  const plannedAt = !plannedOn ? null : input.plannedAt !== undefined ? input.plannedAt : task?.plannedOn === plannedOn ? task.plannedAt : null
  // Une tâche reportée à un autre jour n'y est plus prioritaire d'office.
  const priority = plannedOn !== null && Boolean(input.priority ?? (task?.plannedOn === plannedOn && task.priority))
  if (priority && !(task?.priority && task.plannedOn === plannedOn)) {
    const others = await db.select({ id: tasks.id, assigneeId: tasks.assigneeId }).from(tasks).where(and(visible(tasks, actor), eq(tasks.plannedOn, plannedOn!), eq(tasks.priority, true), ne(tasks.status, 'skipped')))
    if (others.filter((t) => t.id !== task?.id && isMine(actor, t)).length >= 3) throw new UserError('Trois priorités par jour au maximum. Retires-en une d’abord.')
  }
  return { plannedOn, plannedAt, priority }
}

export async function setTaskDone(actor: Actor, id: string, done: boolean) {
  await getTask(actor, id)
  await db.update(tasks).set({ status: done ? 'done' : 'open', completedOn: done ? today(actor) : null }).where(eq(tasks.id, id))
}

/** Ajoute des articles à la liste d'une tâche, sans doublon. */
export async function addItems(actor: Actor, taskId: string, titles: string[]) {
  const task = await getTask(actor, taskId)
  const known = await db.select().from(items).where(eq(items.taskId, taskId))
  const seen = new Set(known.map((i) => i.title.toLowerCase()))
  const fresh = titles.filter((t) => !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
  if (known.length + fresh.length > 100) throw new UserError('Liste trop longue : 100 articles au maximum.')
  if (!fresh.length) return 0
  const from = Math.max(-1, ...known.map((i) => i.position)) + 1
  await db.insert(items).values(fresh.map((title, i) => ({ id: newId(), taskId, title, position: from + i })))
  if (task.status === 'done') await setTaskDone(actor, taskId, false)
  return fresh.length
}

async function getItem(actor: Actor, id: string) {
  const [item] = await db.select().from(items).where(eq(items.id, id))
  if (!item) throw new UserError('Article introuvable.')
  return { item, task: await getTask(actor, item.taskId) }
}

/** La tâche suit sa liste : terminée au dernier article coché, rouverte si l'on en décoche un. */
async function followItems(actor: Actor, task: Task) {
  const left = await db.select({ done: items.done }).from(items).where(eq(items.taskId, task.id))
  const done = left.length > 0 && left.every((i) => i.done)
  if (left.length && done !== (task.status === 'done')) await setTaskDone(actor, task.id, done)
}

export async function setItemDone(actor: Actor, id: string, done: boolean) {
  const { task } = await getItem(actor, id)
  await db.update(items).set({ done }).where(eq(items.id, id))
  await followItems(actor, task)
}

export async function deleteItem(actor: Actor, id: string) {
  const { task } = await getItem(actor, id)
  await db.delete(items).where(eq(items.id, id))
  if (task.status === 'open') await followItems(actor, task)
}

export async function deleteTask(actor: Actor, id: string) {
  const task = await getTask(actor, id)
  // Un préparatif est écarté et non effacé, sinon il serait recréé au prochain passage.
  if (task.prepStepId) await db.update(tasks).set({ status: 'skipped' }).where(eq(tasks.id, id))
  else await db.delete(tasks).where(eq(tasks.id, id))
}

/* ---------- Ma journée ---------- */

const isMine = (actor: Actor, task: Pick<Task, 'assigneeId'>) => !task.assigneeId || task.assigneeId === actor.memberId

export type Day = { occurrences: (Occurrence & { done: boolean })[]; tasks: TaskRow[] }

/** Tout ce qui compte pour un jour : agenda, tâches prévues, dues ou en retard. `everyone` inclut le reste du foyer. */
export async function getDay(actor: Actor, day: string, everyone = false): Promise<Day> {
  const now = today(actor)
  const [occurrences, all, checks, { members: people }] = await Promise.all([
    listOccurrences(actor, day, day), listTasks(actor), db.select().from(eventChecks).where(eq(eventChecks.day, day)), getHousehold(actor),
  ])
  const children = people.filter((m) => m.kind === 'child').map((m) => m.id)
  const checked = new Set(checks.map((c) => c.eventId))
  return {
    occurrences: occurrences
      .filter(({ event: e }) => everyone || e.memberIds.includes(actor.memberId) || e.memberIds.every((id) => children.includes(id)))
      .map((o) => ({ ...o, done: checked.has(o.event.id) })),
    tasks: all.filter((t) => (everyone || isMine(actor, t)) && (
      t.plannedOn === day || (t.status === 'done' ? t.completedOn === day
        : t.plannedOn && t.plannedOn >= now ? false
          : day === now ? Boolean((t.due && t.due <= day) || t.plannedOn) : t.due === day)
    )),
  }
}

/** Place une tâche dans une journée. Une tâche familiale que personne n'a prise revient à qui la planifie. */
export async function planTask(actor: Actor, id: string, plan: Pick<TaskInput, 'plannedOn' | 'plannedAt' | 'minutes' | 'priority'>) {
  const task = await getTask(actor, id)
  await updateTask(actor, id, { ...plan, ...(plan.plannedOn && !task.assigneeId && { assigneeId: actor.memberId }) })
}

export const rhythmInput = z.object({
  dayStart: time, dayEnd: time, peak: z.enum(['morning', 'afternoon', 'evening']).describe('Moment de meilleure concentration'),
  breakStart: time, breakMinutes: z.number().int().min(0).max(180),
  workDays: z.array(z.number().int().min(1).max(7)).max(7).describe('1 = lundi ; vide sans horaires de travail'), workStart: time, workEnd: time,
  fill: z.number().int().min(20).max(80).describe('Part du temps libre à remplir, en %'), margin: z.number().int().min(0).max(60),
})

export async function getRhythm(actor: Actor): Promise<{ rhythm: Rhythm; known: boolean }> {
  const [row] = await db.select({ rhythm: users.rhythm }).from(users).where(eq(users.id, actor.userId))
  return { rhythm: { ...DEFAULT_RHYTHM, ...row?.rhythm }, known: Boolean(row?.rhythm) }
}

export async function saveRhythm(actor: Actor, changes: Partial<Rhythm>) {
  const next = { ...(await getRhythm(actor)).rhythm, ...changes }
  if (toMinutes(next.dayEnd) - toMinutes(next.dayStart) < 120) throw new UserError('La journée doit durer au moins deux heures.')
  if (next.workDays.length && next.workEnd <= next.workStart) throw new UserError('Le travail doit finir après avoir commencé.')
  await db.update(users).set({ rhythm: next }).where(eq(users.id, actor.userId))
}

type PlanItem = { taskId: string; at?: string | null; minutes?: number | null; priority?: boolean }

/** Plan proposé par l'assistant : contrôlé en entier avant d'écrire quoi que ce soit. */
export async function planDay(actor: Actor, day: string, items: PlanItem[]) {
  const [{ rhythm }, current, all] = await Promise.all([getRhythm(actor), getDay(actor, day), listTasks(actor, { status: 'open' })])
  const planned = new Map<string, TaskRow>()
  for (const { taskId, at = null, minutes, priority } of items) {
    const task = all.find((t) => t.id === taskId)
    if (!task) throw new UserError(`Tâche introuvable ou déjà faite : ${taskId}.`)
    if (!isMine(actor, task)) throw new UserError(`« ${task.title} » est confiée à quelqu’un d’autre.`)
    planned.set(taskId, { ...task, plannedOn: day, plannedAt: at, minutes: minutes ?? task.minutes, priority: priority ?? (task.plannedOn === day && task.priority) })
  }
  const after = [...current.tasks.filter((t) => !planned.has(t.id)), ...planned.values()]
  const problems = reviewPlan(day, current.occurrences, after, [...planned.keys()], rhythm, nowIn(actor.timezone))
  if (problems.length) throw new UserError(`Plan refusé, rien n’a été enregistré. Corrige puis renvoie-le en entier :\n- ${problems.join('\n- ')}`)
  // Libérer d'abord les priorités retirées, pour ne pas dépasser trois en cours de route.
  for (const t of [...planned.values()].sort((a, b) => Number(a.priority) - Number(b.priority))) {
    await planTask(actor, t.id, { plannedOn: day, plannedAt: t.plannedAt, minutes: t.minutes, priority: t.priority })
  }
}

export async function checkEvent(actor: Actor, id: string, day: string, done: boolean) {
  const event = await getEvent(actor, id)
  if (!occurrences(event, day, day).length) throw new UserError('Cet événement n’a pas lieu ce jour-là.')
  if (done) await db.insert(eventChecks).values({ eventId: id, day }).onConflictDoNothing()
  else await db.delete(eventChecks).where(and(eq(eventChecks.eventId, id), eq(eventChecks.day, day)))
}

/* ---------- Projets ---------- */

export async function getProject(actor: Actor, id: string) {
  const [project] = await db.select().from(projects).where(and(eq(projects.id, id), visible(projects, actor)))
  if (!project) throw new UserError('Projet introuvable.')
  return project
}

export type Proposal = typeof proposals.$inferSelect
export type ProjectRow = Project & { proposed: Proposal[]; open: number; done: number; next: { title: string; due: string | null } | null }

export async function listProjects(actor: Actor): Promise<ProjectRow[]> {
  const [rows, linked, proposed] = await Promise.all([
    db.select().from(projects).where(visible(projects, actor)).orderBy(isNull(projects.due), asc(projects.due), asc(projects.createdAt)),
    db.select({ projectId: tasks.projectId, title: tasks.title, due: tasks.due, status: tasks.status }).from(tasks)
      .where(and(visible(tasks, actor), isNotNull(tasks.projectId), ne(tasks.status, 'skipped')))
      .orderBy(isNull(tasks.due), asc(tasks.due), asc(tasks.createdAt)),
    db.select(getTableColumns(proposals)).from(proposals).innerJoin(projects, eq(proposals.projectId, projects.id)).where(visible(projects, actor))
      .orderBy(isNull(proposals.due), asc(proposals.due), asc(proposals.createdAt)),
  ])
  return rows.map((p) => {
    const own = linked.filter((t) => t.projectId === p.id)
    const open = own.filter((t) => t.status === 'open')
    return { ...p, proposed: proposed.filter((s) => s.projectId === p.id), open: open.length, done: own.length - open.length, next: open[0] ? { title: open[0].title, due: open[0].due } : null }
  })
}

export async function createProject(actor: Actor, input: ProjectInput, steps: ProposedStep[] = [], source: string | null = null) {
  const id = newId()
  const { notes = '', due = null, status = 'active', ...rest } = input
  const own = { householdId: actor.householdId, ownerId: actor.memberId, scope: input.scope }
  await db.insert(projects).values({ id, ...own, ...rest, notes, due, status, source })
  if (steps.length) await proposeSteps(actor, id, steps)
  return id
}

export type ProposedStep = { title: string; due?: string | null; notes?: string; items?: string[] }

/**
 * Propose des étapes, sans créer de tâche. Une liste envoyée après un nouveau message de la personne
 * remplace la précédente ; sinon elle la complète. Les doublons sont ignorés.
 */
export async function proposeSteps(actor: Actor, projectId: string, steps: ProposedStep[]) {
  const project = await getProject(actor, projectId)
  if (project.source?.startsWith('repas:')) {
    // Une liste de courses se coche article par article ; à défaut, on lit les articles dans les notes.
    steps = steps.map((s) => (s.items?.length ? s : { ...s, items: parseItems(s.notes ?? ''), notes: '' }))
    if (!steps.some((s) => s.items!.length)) throw new UserError('Liste refusée : il manque les articles. Fais une étape par rayon, avec dans items chaque article et sa quantité (« 6 œufs », « 1 kg de courgettes »). Si items n’est pas disponible, mets-les dans notes, séparés par des virgules.')
  }
  const [last] = await db.select({ at: max(requests.createdAt) }).from(requests).where(eq(requests.projectId, projectId))
  if (last?.at) await db.delete(proposals).where(and(eq(proposals.projectId, projectId), lt(proposals.createdAt, last.at)))
  const [waiting, existing] = await Promise.all([db.select().from(proposals).where(eq(proposals.projectId, projectId)), listTasks(actor, { projectId })])
  const key = (title: string) => title.toLowerCase()
  const seen = new Set(waiting.map((s) => key(s.title)))
  const fresh = steps.map((s) => {
    // Rayon déjà dans le projet : seuls les articles nouveaux sont proposés.
    const had = new Set(existing.filter((t) => key(t.title) === key(s.title)).flatMap((t) => t.items.map((i) => key(i.title))))
    return { ...s, items: (s.items ?? []).filter((i) => !had.has(key(i)) && had.add(key(i))) }
  }).filter((s) => (s.items.length || !existing.some((t) => key(t.title) === key(s.title))) && !seen.has(key(s.title)) && seen.add(key(s.title)))
  if (waiting.length + fresh.length > 100) throw new UserError('Trop d’étapes proposées : 100 au maximum.')
  if (fresh.length) await db.insert(proposals).values(fresh.map((s) => ({ id: newId(), projectId, title: s.title, due: s.due ?? null, notes: s.notes ?? '', items: s.items })))
  return fresh.length
}

/** Les étapes choisies deviennent des tâches, les autres disparaissent. */
export async function settleProposals(actor: Actor, projectId: string, shown: string[], accepted: string[], kept?: string[]) {
  const project = await getProject(actor, projectId)
  const rows = await db.select().from(proposals).where(and(eq(proposals.projectId, projectId), inArray(proposals.id, shown)))
  // `kept` : articles gardés, « étape:rang ». Une étape à liste est retenue dès qu'un article l'est.
  const chosen = rows.map((s) => ({ ...s, items: kept ? s.items.filter((_, i) => kept.includes(`${s.id}:${i}`)) : s.items, listed: s.items.length > 0 }))
    .filter((s) => (kept && s.listed ? s.items.length > 0 : accepted.includes(s.id)))
  const open = chosen.some((s) => s.listed) ? await listTasks(actor, { projectId, status: 'open' }) : []
  const same = (s: { title: string; listed: boolean }) => (s.listed ? open.find((t) => t.title.toLowerCase() === s.title.toLowerCase()) : undefined)
  const added = chosen.filter((s) => !same(s))
  const rowsFor = (s: (typeof chosen)[number], taskId: string, from = 0) => s.items.map((title, i) => ({ id: `${s.id}-${i}`, taskId, title, position: from + i }))
  const list = chosen.flatMap((s) => { const t = same(s); return rowsFor(s, t?.id ?? s.id, t ? Math.max(-1, ...t.items.map((i) => i.position)) + 1 : 0) })
  const clear = db.delete(proposals).where(and(eq(proposals.projectId, projectId), inArray(proposals.id, shown)))
  if (!chosen.length) await clear
  else await db.batch([clear, ...(added.length ? [db.insert(tasks).values(added.map((s) => ({
    // Même identifiant : une double validation ne crée pas deux tâches.
    id: s.id, householdId: project.householdId, ownerId: project.ownerId, scope: project.scope, title: s.title, due: s.due, notes: s.notes,
    projectId, assigneeId: project.scope === 'family' ? null : actor.memberId,
  }))).onConflictDoNothing()] : []), ...(list.length ? [db.insert(items).values(list).onConflictDoNothing()] : [])])
  return chosen.length
}

export async function updateProject(actor: Actor, id: string, input: Partial<ProjectInput>) {
  const project = await getProject(actor, id)
  const scope = input.scope ?? project.scope
  if (scope !== 'family' && project.ownerId !== actor.memberId) throw new UserError('Seule la personne qui a créé le projet peut le rendre privé.')
  await db.batch([
    db.update(projects).set({ ...input, scope }).where(eq(projects.id, id)),
    ...(scope === project.scope ? [] : [
      db.update(tasks).set({ scope, ...(scope !== 'family' && { ownerId: project.ownerId, assigneeId: project.ownerId }) }).where(eq(tasks.projectId, id)),
    ]),
    // Projet terminé, envie réalisée ; sauf surprise, tenue à part dans un projet privé.
    ...(input.status === 'done' ? [db.update(wishes).set({ done: true }).where(and(eq(wishes.projectId, id), eq(wishes.scope, scope)))] : []),
  ])
}

export async function deleteProject(actor: Actor, id: string) {
  await getProject(actor, id)
  await db.batch([
    // Un préparatif d'événement survit au projet, sinon il serait recréé.
    db.update(tasks).set({ projectId: null }).where(and(eq(tasks.projectId, id), isNotNull(tasks.eventId))),
    db.delete(tasks).where(eq(tasks.projectId, id)),
    db.delete(proposals).where(eq(proposals.projectId, id)),
    db.update(wishes).set({ projectId: null }).where(eq(wishes.projectId, id)),
    db.update(requests).set({ projectId: null }).where(eq(requests.projectId, id)),
    db.delete(projects).where(eq(projects.id, id)),
  ])
}

/* ---------- Repas et projets tirés de l'agenda ---------- */

export const mealInput = z.object({ date, slot: z.enum(MEAL_SLOTS).describe('lunch = midi, dinner = soir'), title: text(200).describe('Vide pour retirer le repas') })
const SLOT_LABEL = { lunch: 'midi', dinner: 'soir' }

export const listMeals = (actor: Actor, from: string, to: string) =>
  db.select().from(meals).where(and(eq(meals.householdId, actor.householdId), gte(meals.day, from), lte(meals.day, to))).orderBy(asc(meals.day), desc(meals.slot))

async function projectFrom(actor: Actor, source: string) {
  const [project] = await db.select().from(projects).where(and(eq(projects.source, source), visible(projects, actor)))
  return project ?? null
}

/** Enregistre des repas ; chaque semaine touchée a son projet « Courses », créé ou remis à jour. */
export async function planMeals(actor: Actor, input: z.infer<typeof mealInput>[]) {
  const weeks = [...new Set(input.map((m) => startOfWeek(m.date)))]
  const before = new Map(await Promise.all(weeks.map(async (w) => [w, JSON.stringify(await listMeals(actor, w, addDays(w, 6)))] as const)))
  for (const { date: day, slot, title } of input) {
    const key = { householdId: actor.householdId, day, slot }
    if (title) await db.insert(meals).values({ ...key, title }).onConflictDoUpdate({ target: [meals.householdId, meals.day, meals.slot], set: { title } })
    else await db.delete(meals).where(and(eq(meals.householdId, actor.householdId), eq(meals.day, day), eq(meals.slot, slot)))
  }
  const shopping: { projectId: string; week: string; changed: boolean }[] = []
  for (const week of weeks) {
    const rows = await listMeals(actor, week, addDays(week, 6))
    const known = await projectFrom(actor, `repas:${week}`)
    if (!rows.length && !known) continue
    const notes = `Repas prévus :\n${rows.map((m) => `${capitalize(format(m.day, 'short'))} ${SLOT_LABEL[m.slot]} : ${m.title}`).join('\n') || 'aucun'}`
    const changed = JSON.stringify(rows) !== before.get(week)
    const now = today(actor)
    if (known && changed) await updateProject(actor, known.id, { notes, ...(known.status !== 'active' && { status: 'active' }) })
    const projectId = known?.id ?? await createProject(actor, { title: `Courses, semaine du ${format(week, 'day')}`, scope: 'family', due: week > now ? week : now, notes }, [], `repas:${week}`)
    shopping.push({ projectId, week, changed: changed || !known })
  }
  return shopping
}

/** Un rendez-vous ou un moment de routine qui demande de la préparation devient un projet. */
export async function launchEvent(actor: Actor, id: string): Promise<{ projectId: string; created: boolean }> {
  const event = await getEvent(actor, id)
  const known = await projectFrom(actor, `evenement:${id}`)
  if (known) return { projectId: known.id, created: false }
  const { members: people } = await getHousehold(actor)
  const notes = [
    event.recurrence ? 'Moment régulier de la routine.' : `Le ${format(event.startDate, 'long')}${event.endDate !== event.startDate ? ` au ${format(event.endDate, 'long')}` : ''}.`,
    event.location && `Lieu : ${event.location}`, `Avec : ${people.filter((m) => event.memberIds.includes(m.id)).map((m) => m.name).join(', ')}`, event.notes,
  ].filter(Boolean).join('\n').slice(0, 4000)
  return { projectId: await createProject(actor, { title: event.title, scope: event.scope, due: event.recurrence ? null : event.startDate, notes }, [], `evenement:${id}`), created: true }
}

export const eventProject = (actor: Actor, id: string) => projectFrom(actor, `evenement:${id}`)

/* ---------- Wishlist ---------- */

/** Garde la surprise : la personne concernée ne voit pas que quelqu'un s'en occupe. */
const veil = (actor: Actor, wish: Wish): Wish =>
  (wish.forMemberId === actor.memberId && wish.takenById !== actor.memberId ? { ...wish, takenById: null } : wish)

export async function listWishes(actor: Actor): Promise<Wish[]> {
  const [rows, own] = await Promise.all([
    db.select().from(wishes).where(visible(wishes, actor)).orderBy(asc(wishes.done), desc(wishes.createdAt)),
    db.select({ id: projects.id }).from(projects).where(visible(projects, actor)),
  ])
  // Un projet privé, une surprise par exemple, ne se devine pas depuis la wishlist.
  return rows.map((w) => ({ ...veil(actor, w), projectId: own.some((p) => p.id === w.projectId) ? w.projectId : null }))
}

async function getWish(actor: Actor, id: string) {
  const [wish] = await db.select().from(wishes).where(and(eq(wishes.id, id), visible(wishes, actor)))
  if (!wish) throw new UserError('Envie introuvable.')
  return wish
}

export async function createWish(actor: Actor, input: WishInput) {
  await checkMembers(actor, [input.forMemberId])
  const id = newId()
  await db.insert(wishes).values({ id, householdId: actor.householdId, ownerId: actor.memberId, ...input })
  return id
}

export async function updateWish(actor: Actor, id: string, input: Partial<WishInput> & { done?: boolean }) {
  const wish = await getWish(actor, id)
  await checkMembers(actor, [input.forMemberId])
  if (input.scope && input.scope !== 'family' && wish.ownerId !== actor.memberId) throw new UserError('Seule la personne qui a noté l’envie peut la rendre privée.')
  await db.update(wishes).set(input).where(eq(wishes.id, id))
}

/** « Je m'en occupe » : évite d'acheter deux fois la même chose. */
export async function takeWish(actor: Actor, id: string, take: boolean) {
  const wish = await getWish(actor, id)
  if (wish.forMemberId === actor.memberId) throw new UserError('Cette envie est pour toi.')
  if (wish.takenById && wish.takenById !== actor.memberId) throw new UserError('Quelqu’un d’autre s’en occupe déjà.')
  await db.update(wishes).set({ takenById: take ? actor.memberId : null }).where(eq(wishes.id, id))
}

/** C'est décidé : l'envie devient un projet. Pour un autre adulte, le projet reste privé afin de garder la surprise. */
export async function launchWish(actor: Actor, id: string): Promise<{ projectId: string; created: boolean }> {
  const wish = await getWish(actor, id)
  const mine = wish.forMemberId === actor.memberId
  if (!mine && wish.takenById && wish.takenById !== actor.memberId) throw new UserError('Quelqu’un d’autre s’en occupe déjà.')
  if (wish.projectId) {
    const known = await getProject(actor, wish.projectId).catch(() => null)
    if (known) return { projectId: known.id, created: false }
  }
  const { members: people } = await getHousehold(actor)
  const target = people.find((m) => m.id === wish.forMemberId)
  const secret = !mine && target?.kind === 'adult'
  const notes = [target && `Pour ${target.name}${secret ? ', c’est une surprise' : ''}.`, wish.price && `Prix : ${wish.price}`, wish.url, wish.notes].filter(Boolean).join('\n')
  const projectId = await createProject(actor, { title: wish.title, scope: secret ? 'personal' : wish.scope, notes })
  // Si quelqu'un prépare déjà ce cadeau en secret, son projet reste relié et rien ne le trahit.
  if (!(mine && wish.takenById && wish.takenById !== actor.memberId)) {
    await db.update(wishes).set({ projectId, ...(!mine && { takenById: actor.memberId }) }).where(eq(wishes.id, id))
  }
  return { projectId, created: true }
}

export async function deleteWish(actor: Actor, id: string) {
  await getWish(actor, id)
  await db.delete(wishes).where(eq(wishes.id, id))
}

/* ---------- Rituels ---------- */

export async function getRitual(actor: Actor, id: string) {
  const [ritual] = await db.select().from(rituals).where(and(eq(rituals.id, id), visible(rituals, actor)))
  if (!ritual) throw new UserError('Rituel introuvable.')
  return ritual
}

export async function createRitual(actor: Actor, input: RitualInput) {
  const id = newId()
  await db.insert(rituals).values({
    id, householdId: actor.householdId, ownerId: actor.memberId, ...input,
    preferences: input.preferences ?? '', template: input.template ?? '',
  })
  return id
}

export async function updateRitual(actor: Actor, id: string, input: RitualInput) {
  const ritual = await getRitual(actor, id)
  if (input.scope !== 'family' && ritual.ownerId !== actor.memberId) throw new UserError('Seule la personne qui a créé le rituel peut le rendre privé.')
  await db.update(rituals).set({ ...input, preferences: input.preferences ?? '', template: input.template ?? '' }).where(eq(rituals.id, id))
}

export async function deleteRitual(actor: Actor, id: string) {
  await getRitual(actor, id)
  await db.batch([
    db.update(events).set({ ritualId: null }).where(eq(events.ritualId, id)),
    db.delete(suggestions).where(eq(suggestions.ritualId, id)),
    db.delete(rituals).where(eq(rituals.id, id)),
  ])
}

export type RitualStatus = Ritual & { periods: (ReturnType<typeof periods>[number] & { planned: Occurrence[]; missing: number })[] }

export async function listRituals(actor: Actor, horizon = 4): Promise<RitualStatus[]> {
  const rows = await db.select().from(rituals).where(visible(rituals, actor)).orderBy(asc(rituals.createdAt))
  if (!rows.length) return []
  const now = today(actor)
  const linked = await db.select().from(events).where(and(visible(events, actor), inArray(events.ritualId, rows.map((r) => r.id))))
  return rows.map((ritual) => {
    const own = linked.filter((e) => e.ritualId === ritual.id)
    return {
      ...ritual,
      periods: periods(ritual.unit, now, horizon).map((p) => {
        const planned = expand(own, p.from, p.to).filter((o) => o.date >= p.from)
        return { ...p, planned, missing: Math.max(0, ritual.count - planned.length) }
      }),
    }
  })
}

export type FreeSlot = { start: string; end: string; conflicts: string[] }

/**
 * Créneaux d'une période, les plus libres d'abord. Les engagements privés des autres
 * comptent, mais n'apparaissent que comme « occupé ».
 */
export async function findSlots(actor: Actor, ritualId: string, periodIndex = 0): Promise<{ period: ReturnType<typeof periods>[number]; slots: FreeSlot[] }> {
  const ritual = await getRitual(actor, ritualId)
  const now = today(actor)
  const period = periods(ritual.unit, now, periodIndex + 1)[periodIndex]
  const options = candidates(ritual.slot, period, now)
  if (!options.length) return { period, slots: [] }
  const rows = await db.select().from(events).where(eq(events.householdId, actor.householdId))
  const { members: people } = await getHousehold(actor)
  const name = (id: string) => people.find((m) => m.id === id)?.name ?? '?'
  const busy = expand(rows, options[0].start, options.at(-1)!.end)
    .filter((o) => ritual.scope === 'family' || o.event.ownerId === actor.memberId || o.event.memberIds.includes(actor.memberId))
  const slots = options.map((slot) => {
    const hits = busy.filter((o) => o.date <= slot.end && o.endDate >= slot.start && (
      ritual.slot !== 'evening' || !o.event.startTime || (o.event.endTime ?? o.event.startTime) > '18:00'))
    return {
      ...slot,
      conflicts: [...new Set(hits.map(({ event }) =>
        event.scope === 'family' || event.ownerId === actor.memberId ? event.title : `${name(event.ownerId)} : occupé`))],
    }
  })
  return { period, slots: slots.sort((a, b) => a.conflicts.length - b.conflicts.length || a.start.localeCompare(b.start)) }
}

export async function listIdeas(actor: Actor, ritualId: string) {
  await getRitual(actor, ritualId)
  return db.select().from(suggestions).where(eq(suggestions.ritualId, ritualId)).orderBy(desc(suggestions.createdAt)).limit(12)
}

export async function saveIdeas(actor: Actor, ritualId: string, ideas: IdeaInput[]) {
  await getRitual(actor, ritualId)
  await db.insert(suggestions).values(ideas.map((idea) => ({ id: newId(), ritualId, ...idea })))
}

export async function deleteIdea(actor: Actor, ritualId: string, id: string) {
  await getRitual(actor, ritualId)
  await db.delete(suggestions).where(and(eq(suggestions.id, id), eq(suggestions.ritualId, ritualId)))
}

/** Pose un rituel au calendrier avec sa liste de préparatifs. */
export async function planRitual(actor: Actor, ritualId: string, input: { title: string; location?: string; notes?: string; startDate: string; endDate: string }, withTemplate = true) {
  const ritual = await getRitual(actor, ritualId)
  const { members: people } = await getHousehold(actor)
  const participants = ritual.scope === 'family' ? people : people.filter((m) => m.id === actor.memberId)
  const evening = ritual.slot === 'evening' ? { startTime: '19:30', endTime: '22:30' } : {}
  const options = await templateOptions(actor, childAges(participants, today(actor)))
  return createEvent(actor, { ...input, ...evening, scope: ritual.scope, memberIds: participants.map((m) => m.id) }, {
    ritualId, steps: withTemplate ? options.find((o) => o.key === ritual.template)?.steps : undefined,
  })
}

export const childAges = (people: Member[], now: string) =>
  people.filter((m) => m.kind === 'child' && m.birthYear).map((m) => Number(now.slice(0, 4)) - m.birthYear!)
