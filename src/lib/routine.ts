import { addDays, weekday } from './dates'
import type { Scope } from '@/db/schema'

export type Starter = { label: string; days: number[]; start?: string; end?: string; scope: Scope; eve?: string }

const WORKDAYS = [1, 2, 3, 4, 5]
/** Points de départ à ajuster : la saisie reste entièrement libre. */
export const STARTERS: Starter[] = [
  { label: 'École', days: [1, 2, 4, 5], start: '08:30', end: '16:30', scope: 'family', eve: 'Préparer le cartable' },
  { label: 'Crèche', days: WORKDAYS, start: '08:30', end: '17:30', scope: 'family', eve: 'Préparer le sac' },
  { label: 'Travail', days: WORKDAYS, start: '09:00', end: '18:00', scope: 'work' },
  { label: 'Télétravail', days: [5], start: '09:00', end: '18:00', scope: 'work' },
  { label: 'Sport', days: [2], start: '19:00', end: '20:30', scope: 'personal', eve: 'Préparer le sac de sport' },
  { label: 'Activité enfant', days: [3], start: '14:00', end: '15:00', scope: 'family', eve: 'Préparer le sac et la tenue' },
  { label: 'Courses', days: [6], start: '10:00', end: '11:30', scope: 'family', eve: 'Faire les menus et la liste' },
  { label: 'Ménage', days: [6], start: '09:00', end: '10:00', scope: 'family' },
  { label: 'Dîner en famille', days: [7], start: '19:00', end: '20:00', scope: 'family' },
]

/** Premier jour, à partir d'aujourd'hui, qui tombe sur un des jours choisis. */
export function firstDay(today: string, days: number[]) {
  for (let i = 0; i < 7; i++) if (days.includes(weekday(addDays(today, i)))) return addDays(today, i)
  return today
}
