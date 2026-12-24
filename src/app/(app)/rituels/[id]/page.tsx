import Link from 'next/link'
import { AgendaList } from '@/components/agenda'
import { ActionForm, AskAssistant } from '@/components/form'
import { Planner } from '@/components/planner'
import { RitualForm } from '@/components/ritual-form'
import { cadence, ideasFor } from '@/lib/rituals'
import { deleteRitual } from '@/server/actions'
import { listGrants } from '@/server/oauth'
import { orNotFound, pageContext } from '@/server/page'
import { findSlots, getRitual, listIdeas, listRituals, templateOptions } from '@/server/service'

export default async function RitualPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ p?: string }> }) {
  const { id } = await params
  const { p } = await searchParams
  const { actor, members } = await pageContext()
  const ritual = await orNotFound(getRitual(actor, id))
  const { periods } = (await listRituals(actor)).find((r) => r.id === id)!
  const firstMissing = Math.max(0, periods.findIndex((x) => x.missing))
  const index = p && /^[0-3]$/.test(p) ? Number(p) : firstMissing
  const [{ period, slots }, saved, grants, templates] = await Promise.all([findSlots(actor, id, index), listIdeas(actor, id), listGrants(actor), templateOptions(actor)])
  const generic = ideasFor(ritual.slot, Number(period.from.slice(5, 7))).map((i) => ({ title: i.title, why: i.why, place: '', budget: '' }))
  const planned = periods[index].planned

  return (
    <div className="narrow">
      <header className="page-head"><div><h1>{ritual.title}</h1><p className="muted">{cadence(ritual.count, ritual.unit)}{ritual.preferences && `. ${ritual.preferences}`}</p></div></header>
      <ol className="periods">
        {periods.map((x, i) => (
          <li key={x.from}><Link href={`/rituels/${id}?p=${i}`} aria-current={i === index || undefined} className={x.missing ? '' : 'ok'}><span>{x.label}</span><b>{x.planned.length}/{ritual.count}</b></Link></li>
        ))}
      </ol>
      {planned.length > 0 && <section><h2>Déjà prévu</h2><AgendaList items={planned} people={members} /></section>}
      {!slots.length && <p className="empty">Plus de créneau possible sur cette période. Choisis la suivante ci-dessus.</p>}
      {slots.length > 0 && <>
        <AskAssistant connected={grants.length > 0} label="Demander des lieux à mon assistant"
          prompt={`Avec Maisonnée, aide-moi à planifier « ${ritual.title} » (ritualId ${id}) pour ${period.label.toLowerCase()}. Regarde nos créneaux libres et ce que tu sais de nous, propose 3 à 5 idées de lieux réels adaptées à la saison et enregistre-les dans le rituel.`} />
        <Planner key={index} ritualId={id} title={ritual.title} slots={slots} ideas={[...saved, ...generic]} />
      </>}
      <details className="panel"><summary>Modifier le rituel</summary><RitualForm ritual={ritual} templates={templates} />
        <ActionForm action={deleteRitual} confirm="Supprimer ce rituel ? Les événements déjà planifiés restent au calendrier."><input type="hidden" name="id" value={id} /><button className="link danger">Supprimer le rituel</button></ActionForm>
      </details>
    </div>
  )
}
