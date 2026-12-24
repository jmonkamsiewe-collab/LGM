import type { Metadata } from 'next'
import Link from 'next/link'
import { ActionForm, AskAssistant } from '@/components/form'
import { addDays, capitalize, format, isDate, range, startOfWeek, weekday } from '@/lib/dates'
import { saveMeals } from '@/server/actions'
import { pageContext } from '@/server/page'
import { listMeals, listProjects } from '@/server/service'

export const metadata: Metadata = { title: 'Repas' }

export default async function MealsPage({ searchParams }: { searchParams: Promise<{ semaine?: string }> }) {
  const { semaine } = await searchParams
  const { actor, now } = await pageContext()
  const week = semaine && isDate(semaine) ? startOfWeek(semaine) : addDays(startOfWeek(now), weekday(now) >= 5 ? 7 : 0)
  const [meals, projects] = await Promise.all([listMeals(actor, week, addDays(week, 6)), listProjects(actor)])
  const project = projects.find((p) => p.source === `repas:${week}`)
  const value = (day: string, slot: string) => meals.find((m) => m.day === day && m.slot === slot)?.title ?? ''
  return (
    <div className="narrow">
      <header className="page-head"><div><h1>Repas</h1><p className="muted">Semaine du {format(week, 'long')}. Remplis ce que tu sais, le reste peut rester vide.</p></div></header>
      <p className="row"><Link className="button" href={`/repas?semaine=${addDays(week, -7)}`}>Semaine d’avant</Link><Link className="button" href={`/repas?semaine=${addDays(week, 7)}`}>Semaine d’après</Link></p>
      <ActionForm action={saveMeals} className="stack" key={week + meals.map((m) => m.title).join()}>
        <input type="hidden" name="week" value={week} />
        <div className="meals">
          {range(week, addDays(week, 6)).map((day) => (
            <div key={day}>
              <strong>{capitalize(format(day, 'short'))}</strong>
              <input name={`lunch:${day}`} defaultValue={value(day, 'lunch')} maxLength={200} placeholder="Midi" aria-label={`Midi, ${format(day, 'long')}`} />
              <input name={`dinner:${day}`} defaultValue={value(day, 'dinner')} maxLength={200} placeholder="Soir" aria-label={`Soir, ${format(day, 'long')}`} />
            </div>
          ))}
        </div>
        <button className="button primary">{project ? 'Enregistrer et mettre à jour les courses' : 'Enregistrer et préparer les courses'}</button>
        <small>Un projet « Courses » s’ouvre. Ton assistant y propose chaque article par rayon : décoche ce que tu as déjà, puis coche au fil des courses.</small>
      </ActionForm>
      {project && <p><Link href={`/projets/${project.id}`}>Voir les courses de cette semaine</Link></p>}
      <AskAssistant label="Demander des idées de repas à mon assistant"
        prompt={`Propose-moi des repas pour la semaine du ${format(week, 'long')} (${week}), selon nos goûts, nos allergies et les soirs chargés. Demande-moi ce qui te manque. Quand je suis d’accord, enregistre-les avec plan_meals.`} />
    </div>
  )
}
