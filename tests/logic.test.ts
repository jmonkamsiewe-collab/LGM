import { describe as suite, expect, test } from 'vitest'
import { addMonths, formatTime, nowIn } from '@/lib/dates'
import { dueDate, guessTemplate, templateSteps } from '@/lib/prep'
import { occurrences, type Recurrence } from '@/lib/recurrence'
import { candidates, periods } from '@/lib/rituals'

const event = (startDate: string, recurrence: Recurrence | null, extra = {}) => ({ startDate, endDate: startDate, recurrence, exdates: [], ...extra })

suite('récurrences', () => {
  test('hebdomadaire, plusieurs jours, une semaine sur deux', () => {
    const e = event('2027-01-05', { freq: 'weekly', interval: 2, byWeekday: [2, 4] })
    expect(occurrences(e, '2027-01-01', '2027-01-31')).toEqual(['2027-01-05', '2027-01-07', '2027-01-19', '2027-01-21'])
  })
  test('mensuel le 31 : dernier jour des mois courts, sans dérive', () => {
    const e = event('2027-01-31', { freq: 'monthly', interval: 1 })
    expect(occurrences(e, '2027-01-01', '2027-04-30')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
  })
  test('fin de série et date annulée', () => {
    const e = event('2027-01-01', { freq: 'daily', interval: 1, until: '2027-01-04' }, { exdates: ['2027-01-02'] })
    expect(occurrences(e, '2027-01-01', '2027-02-01')).toEqual(['2027-01-01', '2027-01-03', '2027-01-04'])
  })
  test('un séjour commencé avant la période y apparaît', () => {
    expect(occurrences({ ...event('2027-01-01', null), endDate: '2027-01-10' }, '2027-01-05', '2027-01-06')).toEqual(['2027-01-01'])
    expect(occurrences({ ...event('2027-01-01', { freq: 'weekly', interval: 1 }), endDate: '2027-01-03' }, '2027-01-10', '2027-01-10')).toEqual(['2027-01-08'])
  })
})

suite('préparatifs', () => {
  test('délai suffisant : date prévue', () => expect(dueDate('2027-03-01', 21, '2027-01-01', 28)).toBe('2027-02-08'))
  test('délai court : étapes resserrées, dans l’ordre, jamais avant aujourd’hui', () => {
    const dues = [28, 21, 7, 3, 2, 1, 0].map((d) => dueDate('2027-01-11', d, '2027-01-01', 28))
    expect(dues).toEqual(['2027-01-01', '2027-01-03', '2027-01-06', '2027-01-08', '2027-01-09', '2027-01-10', '2027-01-11'])
  })
  test('la veille ou le jour même', () => {
    expect(dueDate('2027-01-02', 28, '2027-01-01', 28)).toBe('2027-01-01')
    expect(dueDate('2027-01-02', 1, '2027-01-01', 28)).toBe('2027-01-01')
    expect(dueDate('2027-01-01', 5, '2027-01-01', 28)).toBe('2027-01-01')
  })
  test('après l’événement', () => expect(dueDate('2027-01-11', -2, '2027-01-10', 28)).toBe('2027-01-13'))
  test('modèle deviné et adapté aux petits', () => {
    expect(guessTemplate('Week-end à la mer')).toBe('voyage')
    expect(templateSteps('voyage', [2]).length).toBeGreaterThan(templateSteps('voyage', [9]).length)
  })
})

suite('rituels et dates', () => {
  test('périodes', () => {
    expect(periods('month', '2026-12-24', 2).map((p) => [p.from, p.to])).toEqual([['2026-12-01', '2026-12-31'], ['2027-01-01', '2027-01-31']])
    expect(periods('quarter', '2026-12-24', 2).map((p) => p.label)).toEqual(['T4 2026', 'T1 2027'])
  })
  test('week-ends restants seulement', () => {
    expect(candidates('weekend', periods('month', '2026-12-24', 1)[0], '2026-12-24')).toEqual([{ start: '2026-12-26', end: '2026-12-27' }])
  })
  test('fuseau et formats', () => {
    expect(nowIn('Europe/Paris', new Date('2026-12-24T23:30:00Z'))).toEqual({ date: '2026-12-25', time: '00:30' })
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(formatTime('09:00')).toBe('9 h')
    expect(formatTime('18:30')).toBe('18 h 30')
  })
})

test('ma journée : moments libres, chevauchements et heure actuelle', async () => {
  const { buildDay } = await import('@/lib/day')
  const { DEFAULT_RHYTHM } = await import('@/lib/planning')
  const day = '2027-01-12'
  const ev = (id: string, startTime: string | null, endTime: string | null) => ({ date: day, endDate: day, done: false, event: { id, startTime, endTime } }) as never
  const task = (id: string, plannedAt: string | null, minutes: number | null, status = 'open') => ({ id, plannedOn: day, plannedAt, minutes, status }) as never
  const show = (time: string, date = day) => {
    const { rows, allDay, toPlace } = buildDay(day, [ev('a', '09:00', '10:00'), ev('fete', null, null), ev('b', '19:00', null)], [task('t', '09:30', 60), task('x', null, null), task('y', null, null, 'done')], { date, time }, { ...DEFAULT_RHYTHM, breakMinutes: 0 })
    expect([allDay.length, toPlace.length]).toEqual([1, 1])
    return rows.map((r) => (r.kind === 'now' ? `maintenant ${r.from}` : r.kind === 'break' ? 'pause' : r.kind === 'free' ? `libre ${r.from}-${r.to}` : `${r.item && 'event' in r.item ? r.item.event.id : (r.item as { id: string }).id} ${r.from}-${r.to}${r.clash ? ' !' : ''}`))
  }
  const base = ['a 09:00-10:00', 't 09:30-10:30 !']
  expect(show('12:00', '2027-01-11')).toEqual(['libre 08:00-09:00', ...base, 'libre 10:30-19:00', 'b 19:00-20:00', 'libre 20:00-21:00'])
  expect(show('12:05')).toEqual([...base, 'maintenant 12:05', 'libre 12:15-19:00', 'b 19:00-20:00', 'libre 20:00-21:00'])
  expect(show('22:00')).toEqual([...base, 'b 19:00-20:00', 'maintenant 22:00'])
  expect(show('12:00', '2027-01-13')).toEqual([...base, 'b 19:00-20:00'])
})

test('un plan est contrôlé comme par un professionnel', async () => {
  const { DEFAULT_RHYTHM, dayLoad, reviewPlan } = await import('@/lib/planning')
  const day = '2027-01-12' // mardi
  const now = { date: '2027-01-11', time: '12:00' }
  const rhythm = { ...DEFAULT_RHYTHM, workDays: [1, 2, 3, 4, 5], workStart: '09:00', workEnd: '17:00' }
  const events = [{ date: day, endDate: day, event: { title: 'Réunion', startTime: '10:00', endTime: '11:00' } }] as never
  const task = (id: string, plannedAt: string | null, minutes: number | null, more = {}) => ({ id, title: id, plannedOn: day, plannedAt, minutes, status: 'open', scope: 'work', priority: false, ...more })
  const review = (...tasks: ReturnType<typeof task>[]) => reviewPlan(day, events, tasks as never, tasks.map((t) => t.id), rhythm, now).join('\n')
  expect(review(task('a', '09:00', 45), task('b', '11:10', 60, { priority: true }), task('c', '18:00', 30, { scope: 'family' }))).toBe('')
  expect(review(task('a', '09:30', 45))).toContain('en même temps que « Réunion »')
  expect(review(task('a', '11:05', 30))).toContain('10 min de marge')
  expect(review(task('a', '14:00', 15), task('b', '14:15', 15))).toBe('')
  expect(review(task('a', '12:40', 30))).toContain('pause')
  expect(review(task('a', '18:00', 30))).toContain('horaires de travail')
  expect(review(task('a', '14:00', 30, { scope: 'family' }))).toContain('réservés au travail')
  expect(review(task('a', '07:00', 30, { scope: 'family' }))).toContain('hors de la journée')
  expect(review(task('a', '14:00', 120))).toContain('découpe')
  expect(review(task('a', '14:00', null))).toContain('durée')
  expect(review(task('a', '14:00', 60, { priority: true }))).toContain('heures de forme')
  expect(review(...[1, 2, 3, 4].map((n) => task(`p${n}`, null, 10, { priority: true })))).toContain('Trois priorités')
  expect(review(...Array.from({ length: 9 }, (_, n) => task(`t${n}`, null, 90)))).toContain('trop chargée')
  // 13 h, moins une réunion et la pause : 11 h libres, dont 60 %.
  expect(dayLoad(day, events, [], rhythm, now)).toEqual({ free: 660, budget: 396, planned: 0 })
})
