'use server'

import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { z, ZodError } from 'zod'
import { addDays, isTimezone, range } from '@/lib/dates'
import { firstDay } from '@/lib/routine'
import * as auth from './auth'
import { parseItems } from '@/lib/checklist'
import * as calendars from './calendars'
import * as context from './context'
import * as oauth from './oauth'
import * as proactive from './proactive'
import * as push from './push'
import * as requests from './requests'
import * as service from './service'
import { UserError, type Actor } from './service'

export type Result = { error?: string; link?: string } | void

async function guard(work: () => Promise<Result>): Promise<Result> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof UserError) return { error: error.message }
    if (error instanceof ZodError) return { error: error.issues[0].message }
    throw error
  }
}

const run = (work: (actor: Actor) => Promise<Result>) => guard(async () => {
  const result = await work(await auth.requireActor())
  revalidatePath('/', 'layout')
  return result
})

const str = (form: FormData, key: string) => String(form.get(key) ?? '').trim()
const orNull = (form: FormData, key: string) => str(form, key) || null

/* Comptes */

const email = z.string().trim().toLowerCase().email('Adresse e-mail invalide')
const safePath = (path: string) => (/^\/(?![/\\])/.test(path) ? path : '/')

export async function logIn(form: FormData) {
  return guard(async () => {
    await auth.logIn(email.parse(str(form, 'email')), String(form.get('password') ?? ''))
    redirect(safePath(str(form, 'next')))
  })
}

export async function signUp(form: FormData) {
  return guard(async () => {
    const timezone = str(form, 'timezone')
    await auth.signUp({
      name: z.string().min(1, 'Donne ton prénom').max(60).parse(str(form, 'name')),
      email: email.parse(str(form, 'email')),
      password: z.string().min(10, 'Mot de passe : 10 caractères minimum').max(200).parse(String(form.get('password') ?? '')),
      household: str(form, 'household').slice(0, 80),
      timezone: isTimezone(timezone) ? timezone : 'Europe/Paris',
      code: str(form, 'code'),
      invite: str(form, 'invite') || undefined,
    })
    redirect('/')
  })
}

export async function logOut() {
  await auth.logOut()
  redirect('/connexion')
}

export async function invite() {
  return run(async (actor) => ({ link: `${oauth.baseUrl(await headers())}/inscription?invite=${await auth.createInvite(actor)}` }))
}

/* Événements */

function eventFrom(form: FormData) {
  const allDay = form.has('allDay')
  const freq = str(form, 'freq')
  return service.eventInput.parse({
    title: str(form, 'title'), scope: str(form, 'scope'),
    startDate: str(form, 'startDate'), endDate: orNull(form, 'endDate'),
    startTime: allDay ? null : orNull(form, 'startTime'), endTime: allDay ? null : orNull(form, 'endTime'),
    location: str(form, 'location'), notes: str(form, 'notes'),
    memberIds: form.getAll('memberIds').map(String),
    recurrence: freq ? {
      freq, interval: Number(str(form, 'interval')) || 1, until: str(form, 'until') || undefined,
      byWeekday: freq === 'weekly' ? form.getAll('byWeekday').map(Number) : undefined,
    } : null,
  })
}

export async function saveEvent(form: FormData) {
  return run(async (actor) => {
    const input = eventFrom(form)
    let id = str(form, 'id')
    if (id) await service.updateEvent(actor, id, input)
    else id = await service.createEvent(actor, input)
    revalidatePath('/', 'layout')
    redirect(`/evenements/${id}`)
  })
}

export async function deleteEvent(form: FormData) {
  return run(async (actor) => {
    await service.deleteEvent(actor, str(form, 'id'))
    revalidatePath('/', 'layout')
    redirect('/calendrier')
  })
}

/** Événement venu de Google : seuls l'espace, les participants et les notes se changent ici. */
export async function saveLinkedEvent(form: FormData) {
  return run(async (actor) => {
    const id = str(form, 'id')
    const event = await service.getEvent(actor, id)
    await service.updateEvent(actor, id, { ...event, ...service.eventInput.pick({ scope: true, notes: true, memberIds: true }).parse({ scope: str(form, 'scope'), notes: str(form, 'notes'), memberIds: form.getAll('memberIds').map(String) }) })
    revalidatePath('/', 'layout')
    redirect(`/evenements/${id}`)
  })
}

/* Google Agenda */

const scopeFrom = (form: FormData) => service.eventInput.shape.scope.parse(str(form, 'scope'))

export async function addCalendar(form: FormData) {
  return run(async (actor) => { await calendars.addCalendar(actor, { url: str(form, 'url'), scope: scopeFrom(form) }) })
}

export async function refreshCalendar(form: FormData) {
  return run(async (actor) => { await calendars.refreshCalendar(actor, str(form, 'id')) })
}

export async function setCalendarScope(form: FormData) {
  return run((actor) => calendars.setCalendarScope(actor, str(form, 'id'), scopeFrom(form)))
}

export async function unhideCalendar(form: FormData) {
  return run(async (actor) => { await calendars.unhide(actor, str(form, 'id')) })
}

export async function removeCalendar(form: FormData) {
  return run((actor) => calendars.removeCalendar(actor, str(form, 'id'), !form.has('erase')))
}

export async function removeDuplicates(form: FormData) {
  return run((actor) => calendars.removeDuplicates(actor, form.getAll('event').map(String)))
}

export async function skipOccurrence(form: FormData) {
  return run((actor) => service.skipOccurrence(actor, str(form, 'id'), str(form, 'date')))
}

export async function addSteps(form: FormData) {
  return run(async (actor) => {
    const steps = z.array(service.stepInput).min(1, 'Choisis au moins une étape').max(40)
      .parse(form.getAll('step').map((s) => JSON.parse(String(s))))
    await service.addSteps(actor, str(form, 'id'), steps)
  })
}

export async function addStep(form: FormData) {
  return run(async (actor) => {
    const days = Number(str(form, 'days')) * (str(form, 'when') === 'after' ? -1 : 1)
    const step = service.stepInput.parse({ title: str(form, 'title'), daysBefore: days, assigneeId: orNull(form, 'assigneeId') })
    const added = await service.addSteps(actor, str(form, 'id'), [step])
    if (!added) return { error: 'Cette étape est déjà dans la liste.' }
  })
}

export async function removeStep(form: FormData) {
  return run((actor) => service.removeStep(actor, str(form, 'id')))
}

/* Routine et modèles */

export async function addRoutine(form: FormData) {
  return run(async (actor) => {
    const days = form.getAll('byWeekday').map(Number)
    if (!days.length) return { error: 'Choisis au moins un jour.' }
    const input = service.eventInput.parse({
      title: str(form, 'title'), scope: str(form, 'scope'), startDate: firstDay(service.today(actor), days),
      startTime: orNull(form, 'startTime'), endTime: orNull(form, 'endTime'), memberIds: form.getAll('memberIds').map(String),
      recurrence: { freq: 'weekly', interval: Number(str(form, 'interval')) || 1, byWeekday: days },
    })
    const steps = z.array(service.stepInput).max(10, 'Dix préparatifs maximum')
      .parse(str(form, 'eve').split(',').map((s) => s.trim()).filter(Boolean).map((title) => ({ title, daysBefore: 1 })))
    await service.createEvent(actor, input, { steps })
  })
}

export async function pauseRoutines(form: FormData) {
  return run(async (actor) => {
    const ids = form.getAll('ids').map(String)
    if (!ids.length) return { error: 'Choisis au moins une routine.' }
    const { startDate: from, endDate: to } = service.eventInput.pick({ startDate: true }).extend({ endDate: service.eventInput.shape.startDate })
      .parse({ startDate: str(form, 'from'), endDate: str(form, 'to') })
    if (!(await service.pauseRoutines(actor, ids, from, to))) return { error: 'Ces routines n’ont aucune date sur cette période.' }
  })
}

export async function resumeRoutine(form: FormData) {
  return run((actor) => service.resumeRoutine(actor, str(form, 'id')))
}

export async function saveTemplate(form: FormData) {
  return run((actor) => service.saveTemplate(actor, str(form, 'id'), z.string().min(1, 'Donne un nom au modèle').max(60).parse(str(form, 'name'))))
}

export async function deleteTemplate(form: FormData) {
  return run((actor) => service.deleteTemplate(actor, str(form, 'id')))
}

/* Rappels */

export async function keepAlive(endpoint: string | null) {
  const session = await auth.keepSession()
  if (session && endpoint) await push.refreshDevice(session, String(endpoint))
}

export async function enableReminders(device: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  return guard(async () => {
    const session = await auth.keepSession()
    if (!session) redirect('/connexion')
    await push.addDevice(session, device)
    revalidatePath('/famille')
  })
}

export async function disableReminders(endpoint: string) {
  return run(async (actor) => { await push.removeDevice(actor, String(endpoint)) })
}

export async function saveReminders(form: FormData) {
  return run(async (actor) => {
    const time = service.eventInput.shape.startTime
    await push.savePrefs(actor, {
      morningAt: time.parse(orNull(form, 'morningAt')) ?? null, eveningAt: time.parse(orNull(form, 'eveningAt')) ?? null,
      beforeMinutes: z.number().int().min(0).max(1440).parse(Number(str(form, 'beforeMinutes'))),
    })
  })
}

export async function testReminder() {
  return run(async (actor) => {
    const sent = await push.notify(actor.userId, { title: 'Maisonnée', body: 'Les rappels fonctionnent sur cet appareil.', url: '/', tag: 'test' })
    if (!sent) return { error: 'Aucun appareil n’a pu être joint. Désactive puis réactive les rappels.' }
  })
}

/* Tâches */

export async function addTask(form: FormData) {
  return run(async (actor) => {
    await service.createTask(actor, service.taskInput.parse({
      title: str(form, 'title'), scope: str(form, 'scope'), due: orNull(form, 'due'), assigneeId: orNull(form, 'assigneeId'),
      projectId: orNull(form, 'projectId'), plannedOn: orNull(form, 'plannedOn'), plannedAt: orNull(form, 'plannedAt'),
    }))
  })
}

export async function editTask(form: FormData) {
  return run(async (actor) => {
    await service.updateTask(actor, str(form, 'id'), service.taskInput.partial().parse({
      title: str(form, 'title'), due: orNull(form, 'due'), assigneeId: form.has('assigneeId') ? orNull(form, 'assigneeId') : undefined, notes: str(form, 'notes'), scope: str(form, 'scope') || undefined,
      projectId: form.has('projectId') ? orNull(form, 'projectId') : undefined,
    }))
  })
}

export async function toggleTask(id: string, done: boolean) {
  return run((actor) => service.setTaskDone(actor, id, done))
}

export async function toggleItem(id: string, done: boolean) {
  return run((actor) => service.setItemDone(actor, id, done))
}

export async function deleteItem(id: string) {
  return run((actor) => service.deleteItem(actor, id))
}

export async function addItems(form: FormData) {
  return run(async (actor) => {
    if (!await service.addItems(actor, str(form, 'id'), parseItems(str(form, 'items')))) return { error: 'C’est déjà dans la liste.' }
  })
}

export async function deleteTask(form: FormData) {
  return run((actor) => service.deleteTask(actor, str(form, 'id')))
}

/* Ma journée */

const planInput = service.taskInput.pick({ plannedOn: true, plannedAt: true, minutes: true, priority: true })

export async function planTask(id: string, plan: z.infer<typeof planInput>) {
  return run((actor) => service.planTask(actor, String(id), planInput.parse(plan)))
}

export async function savePlan(form: FormData) {
  return run((actor) => service.planTask(actor, str(form, 'id'), planInput.parse({
    plannedOn: str(form, 'plannedOn'), plannedAt: orNull(form, 'plannedAt'), minutes: Number(str(form, 'minutes')) || null, priority: form.has('priority'),
  })))
}

export async function checkEvent(id: string, day: string, done: boolean) {
  return run((actor) => service.checkEvent(actor, String(id), String(day), Boolean(done)))
}

/* Projets */

export async function saveProject(form: FormData) {
  return run(async (actor) => {
    const input = service.projectInput.parse({
      title: str(form, 'title'), scope: str(form, 'scope'), notes: str(form, 'notes'), due: orNull(form, 'due'), status: str(form, 'status') || undefined,
    })
    const id = str(form, 'id')
    if (id) return service.updateProject(actor, id, input)
    const created = await service.createProject(actor, input)
    revalidatePath('/', 'layout')
    redirect(`/projets/${created}`)
  })
}

export async function settleProposals(form: FormData) {
  return run(async (actor) => {
    const accepted = str(form, 'decision') === 'refuse' ? [] : form.getAll('step').map(String)
    const kept = str(form, 'decision') === 'refuse' ? [] : form.getAll('item').map(String)
    if (str(form, 'decision') !== 'refuse' && !accepted.length && !kept.length) return { error: 'Coche au moins une ligne, ou refuse tout.' }
    await service.settleProposals(actor, str(form, 'id'), form.getAll('shown').map(String), accepted, kept)
  })
}

export async function deleteProject(form: FormData) {
  return run(async (actor) => {
    await service.deleteProject(actor, str(form, 'id'))
    revalidatePath('/', 'layout')
    redirect('/projets')
  })
}

export async function launchEvent(form: FormData) {
  return run(async (actor) => {
    const text = 'Prépare ce moment avec moi : ce qu’il faut réserver, acheter et organiser.'
    await requests.checkRequest(actor, text)
    const { projectId, created } = await service.launchEvent(actor, str(form, 'id'))
    if (created) await startProject(actor, projectId, text)
    redirect(`/projets/${projectId}`)
  })
}

export async function saveMeals(form: FormData) {
  return run(async (actor) => {
    const week = service.eventInput.shape.startDate.parse(str(form, 'week'))
    const input = range(week, addDays(week, 6)).flatMap((day) => (['lunch', 'dinner'] as const).map((slot) => service.mealInput.parse({ date: day, slot, title: str(form, `${slot}:${day}`) })))
    const text = 'Voici nos repas de la semaine. Prépare la liste de courses complète : chaque article avec sa quantité pour nous tous, rangé par rayon.'
    await requests.checkRequest(actor, text)
    const [shopping] = await service.planMeals(actor, input)
    if (!shopping) return { error: 'Note au moins un repas.' }
    revalidatePath('/', 'layout')
    if (shopping.changed) await startProject(actor, shopping.projectId, text)
    redirect(`/projets/${shopping.projectId}`)
  })
}

export async function saveRhythm(form: FormData) {
  return run(async (actor) => {
    const input = service.rhythmInput.parse({
      ...Object.fromEntries(['dayStart', 'dayEnd', 'peak', 'breakStart', 'workStart', 'workEnd'].map((key) => [key, str(form, key)])),
      ...Object.fromEntries(['breakMinutes', 'fill', 'margin'].map((key) => [key, Number(str(form, key))])),
      workDays: form.getAll('workDays').map(Number),
    })
    await service.saveRhythm(actor, input)
  })
}

/* Position */

export async function savePosition(lat: number, lon: number, quiet = false) {
  // Mise à jour discrète : la page affichée n'a pas à se recharger.
  const save = (actor: Actor) => context.savePosition(actor, Number(lat), Number(lon))
  return quiet ? guard(async () => save(await auth.requireActor())) : run(save)
}

export async function forgetPosition() {
  return run((actor) => context.forgetPosition(actor))
}

/* Questions de l'app */

export async function answerGap(form: FormData) {
  return run(async (actor) => { await proactive.answerGap(actor, str(form, 'key'), str(form, 'value')) })
}

export async function snoozeGap(form: FormData) {
  return run((actor) => proactive.snoozeGap(actor, str(form, 'key')))
}

export async function setProactive(form: FormData) {
  return run(async (actor) => { await proactive.setProactive(actor, str(form, 'on') === '1') })
}

/* Wishlist */

export async function saveWish(form: FormData) {
  return run(async (actor) => {
    const url = str(form, 'url')
    const input = service.wishInput.parse({
      title: str(form, 'title'), scope: str(form, 'scope'), kind: str(form, 'kind'), forMemberId: orNull(form, 'forMemberId'),
      url: url && !/^[a-z]+:/i.test(url) ? `https://${url}` : url, price: str(form, 'price'), notes: str(form, 'notes'),
    })
    const id = str(form, 'id')
    if (id) await service.updateWish(actor, id, input)
    else await service.createWish(actor, input)
  })
}

export async function setWishDone(id: string, done: boolean) {
  return run((actor) => service.updateWish(actor, id, { done: Boolean(done) }))
}

export async function launchWish(form: FormData) {
  return run(async (actor) => {
    const text = 'Prépare le plan de ce projet, issu de ma wishlist.'
    await requests.checkRequest(actor, text)
    const { projectId, created } = await service.launchWish(actor, str(form, 'id'))
    if (created) await startProject(actor, projectId, text)
    redirect(`/projets/${projectId}`)
  })
}

export async function takeWish(form: FormData) {
  return run((actor) => service.takeWish(actor, str(form, 'id'), str(form, 'take') === '1'))
}

export async function deleteWish(form: FormData) {
  return run((actor) => service.deleteWish(actor, str(form, 'id')))
}

/* Rituels */

export async function saveRitual(form: FormData) {
  return run(async (actor) => {
    const input = service.ritualInput.parse({
      title: str(form, 'title'), scope: str(form, 'scope'), slot: str(form, 'slot'), unit: str(form, 'unit'),
      count: Number(str(form, 'count')), preferences: str(form, 'preferences'), template: str(form, 'template'),
    })
    let id = str(form, 'id')
    if (id) await service.updateRitual(actor, id, input)
    else id = await service.createRitual(actor, input)
    revalidatePath('/', 'layout')
    redirect(`/rituels/${id}`)
  })
}

export async function deleteRitual(form: FormData) {
  return run(async (actor) => {
    await service.deleteRitual(actor, str(form, 'id'))
    revalidatePath('/', 'layout')
    redirect('/rituels')
  })
}

export async function planRitual(form: FormData) {
  return run(async (actor) => {
    const [startDate, endDate] = str(form, 'slot').split('/')
    if (!endDate) return { error: 'Choisis une date.' }
    const input = service.eventInput.pick({ title: true, location: true, notes: true, startDate: true }).parse({
      title: str(form, 'title'), location: str(form, 'location'), notes: str(form, 'notes'), startDate,
    })
    // Avec un assistant relié, il prépare un plan sur mesure ; sinon, les préparatifs types servent de base.
    const assisted = (await oauth.listGrants(actor)).length > 0
    const id = await service.planRitual(actor, str(form, 'id'), { ...input, endDate }, !assisted)
    if (assisted) await startProject(actor, (await service.launchEvent(actor, id)).projectId, 'Prépare ce moment avec moi : ce qu’il faut réserver, acheter et organiser.')
    revalidatePath('/', 'layout')
    redirect(`/evenements/${id}`)
  })
}

export async function deleteIdea(form: FormData) {
  return run((actor) => service.deleteIdea(actor, str(form, 'ritualId'), str(form, 'id')))
}

/* Foyer et assistant */

const memberFrom = (form: FormData) => service.memberInput.parse({
  name: str(form, 'name'), color: str(form, 'color'), birthYear: Number(str(form, 'birthYear')) || null,
})

export async function addChild(form: FormData) {
  return run((actor) => service.addChild(actor, memberFrom(form)))
}

export async function editMember(form: FormData) {
  return run((actor) => service.updateMember(actor, str(form, 'id'), memberFrom(form)))
}

export async function editHousehold(form: FormData) {
  return run(async (actor) => {
    const timezone = str(form, 'timezone')
    if (!isTimezone(timezone)) return { error: 'Fuseau horaire inconnu, ex. Europe/Paris.' }
    await service.updateHousehold(actor, {
      name: z.string().min(1, 'Donne un nom au foyer').max(80).parse(str(form, 'name')), homeCity: str(form, 'homeCity').slice(0, 120), timezone,
    })
  })
}

export async function addFact(form: FormData) {
  return run(async (actor) => {
    const input = z.object({ text: z.string().min(1, 'Écris quelque chose').max(500), scope: service.eventInput.shape.scope })
      .parse({ text: str(form, 'text'), scope: str(form, 'scope') })
    await service.addFact(actor, input)
  })
}

export async function deleteFact(form: FormData) {
  return run(async (actor) => { await service.deleteFact(actor, str(form, 'id')) })
}

const deliver = (actor: Actor) => after(() => requests.deliverRequests(actor.userId).catch((error) => console.error('demande', error)))

/** Confie un nouveau projet à l'assistant, puis l'ouvre. */
async function startProject(actor: Actor, projectId: string, text: string) {
  await requests.createRequest(actor, text, projectId)
  deliver(actor)
  revalidatePath('/', 'layout')
  redirect(`/projets/${projectId}`)
}

export async function saveChatUrl(form: FormData) {
  return run((actor) => requests.saveChatUrl(actor, str(form, 'url')))
}

export async function askAssistant(form: FormData) {
  return run(async (actor) => {
    const text = str(form, 'text')
    if (str(form, 'mode') === 'project') {
      await requests.checkRequest(actor, text)
      const first = text.split('\n')[0]
      const title = first.length > 80 ? `${first.slice(0, 80).replace(/\s+\S*$/, '')}…` : first
      return startProject(actor, await service.createProject(actor, { title, scope: service.eventInput.shape.scope.parse(str(form, 'scope')), notes: text }), text)
    }
    await requests.createRequest(actor, text, orNull(form, 'projectId'))
    deliver(actor)
    if (str(form, 'open')) {
      revalidatePath('/', 'layout')
      redirect('/assistant')
    }
  })
}

export async function deleteRequest(form: FormData) {
  return run((actor) => requests.deleteRequest(actor, str(form, 'id')))
}

export async function revokeGrant(form: FormData) {
  return run(async (actor) => { await oauth.revokeGrant(actor, str(form, 'id')) })
}

export async function approveAssistant(form: FormData) {
  return guard(async () => {
    const actor = await auth.requireActor()
    const query = Object.fromEntries(new URLSearchParams(str(form, 'query'))) as oauth.AuthRequest
    const request = await oauth.checkAuthRequest(query, oauth.baseUrl(await headers()))
    if (str(form, 'decision') !== 'allow') redirect(oauth.redirectWith(request.redirectUri, { error: 'access_denied', state: query.state }))
    redirect(oauth.redirectWith(request.redirectUri, { code: await oauth.issueCode(actor, request), state: query.state }))
  })
}
