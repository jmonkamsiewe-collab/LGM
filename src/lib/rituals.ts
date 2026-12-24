import { addDays, addMonths, capitalize, endOfMonth, format, range, startOfMonth, startOfWeek, weekday } from './dates'

export type Unit = 'week' | 'month' | 'quarter'
export type Slot = 'weekend' | 'day' | 'evening'
export type Period = { from: string; to: string; label: string }

export function periods(unit: Unit, today: string, n: number): Period[] {
  return Array.from({ length: n }, (_, i) => {
    if (unit === 'week') {
      const from = addDays(startOfWeek(today), i * 7)
      return { from, to: addDays(from, 6), label: i === 0 ? 'Cette semaine' : `Sem. du ${format(from, 'day')}` }
    }
    if (unit === 'month') {
      const from = addMonths(startOfMonth(today), i)
      return { from, to: endOfMonth(from), label: capitalize(format(from, 'month')) }
    }
    const quarter = Math.floor((Number(today.slice(5, 7)) - 1) / 3)
    const from = addMonths(`${today.slice(0, 4)}-${String(quarter * 3 + 1).padStart(2, '0')}-01`, i * 3)
    return { from, to: endOfMonth(addMonths(from, 2)), label: `T${Math.floor(Number(from.slice(5, 7)) / 3) + 1} ${from.slice(0, 4)}` }
  })
}

export type Candidate = { start: string; end: string }

/** Créneaux possibles d'un rituel dans une période, à partir de demain. Un week-end compte pour le mois de son samedi. */
export function candidates(slot: Slot, period: Period, today: string): Candidate[] {
  const starts = slot === 'weekend' ? [6] : slot === 'day' ? [6, 7] : [4, 5, 6]
  return range(period.from > today ? period.from : addDays(today, 1), period.to)
    .filter((d) => starts.includes(weekday(d)))
    .map((d) => ({ start: d, end: slot === 'weekend' ? addDays(d, 1) : d }))
}

const UNIT = { week: 'semaine', month: 'mois', quarter: 'trimestre' }
export const cadence = (count: number, unit: Unit) => `${count} fois par ${UNIT[unit]}`

type Idea = { title: string; why: string; slots: Slot[]; months?: number[] }
const IDEAS: Idea[] = [
  { title: 'Week-end à la mer', why: 'Baignade et marché, réserver tôt', slots: ['weekend'], months: [5, 6, 7, 8, 9] },
  { title: 'Bord de mer hors saison', why: 'Grand air, plages vides, tarifs doux', slots: ['weekend'], months: [10, 11, 12, 1, 2, 3, 4] },
  { title: 'Neige et luge', why: 'Un village-station suffit, sans forfait de ski', slots: ['weekend'], months: [12, 1, 2, 3] },
  { title: 'Randonnée et gîte en montagne', why: 'Boucles courtes, nuit au calme', slots: ['weekend'], months: [5, 6, 7, 8, 9, 10] },
  { title: 'Une ville à deux heures de train', why: 'Un musée, un parc, un bon restaurant', slots: ['weekend'] },
  { title: 'Cabane ou ferme pédagogique', why: 'Les enfants adorent, peu de route', slots: ['weekend'], months: [4, 5, 6, 7, 8, 9, 10] },
  { title: 'Chez des amis ou de la famille', why: 'Budget léger, retrouvailles', slots: ['weekend'] },
  { title: 'Marché de Noël', why: 'Une nuit sur place, arriver le matin', slots: ['weekend', 'day'], months: [12] },
  { title: 'Forêt et pique-nique', why: 'Rien à réserver', slots: ['day'], months: [4, 5, 6, 7, 8, 9, 10] },
  { title: 'Musée ou aquarium', why: 'Idéal s’il pleut', slots: ['day'] },
  { title: 'Balade à vélo', why: 'Une voie verte, un goûter à l’arrivée', slots: ['day'], months: [3, 4, 5, 6, 7, 8, 9, 10] },
  { title: 'Atelier cuisine à la maison', why: 'Chacun prépare un plat', slots: ['day', 'evening'] },
  { title: 'Restaurant à deux', why: 'Penser à la garde des enfants', slots: ['evening'] },
  { title: 'Soirée jeux de société', why: 'Zéro logistique', slots: ['evening'] },
  { title: 'Cinéma ou spectacle', why: 'Réserver quelques jours avant', slots: ['evening', 'day'] },
]

/** Idées génériques de saison, disponibles sans assistant. */
export const ideasFor = (slot: Slot, month: number) =>
  IDEAS.filter((i) => i.slots.includes(slot) && (!i.months || i.months.includes(month)))
