import type { Metadata } from 'next'
import Link from 'next/link'
import { RitualForm } from '@/components/ritual-form'
import { cadence } from '@/lib/rituals'
import { pageContext } from '@/server/page'
import { listRituals, templateOptions } from '@/server/service'

export const metadata: Metadata = { title: 'Rituels' }

export default async function RitualsPage() {
  const { actor } = await pageContext()
  const [rituals, templates] = await Promise.all([listRituals(actor), templateOptions(actor)])
  return (
    <div className="narrow">
      <header className="page-head"><div><h1>Rituels</h1><p className="muted">Ce que vous voulez faire régulièrement, sans date fixe. L’app repère quand il en manque un.</p></div></header>
      <ul className="plain">
        {rituals.map((r) => (
          <li key={r.id} className={`ritual scope-${r.scope}`}>
            <Link href={`/rituels/${r.id}`}><strong>{r.title}</strong><small>{cadence(r.count, r.unit)}</small></Link>
            <ol className="periods">
              {r.periods.map((p, i) => (
                <li key={p.from}><Link href={`/rituels/${r.id}?p=${i}`} className={p.missing ? '' : 'ok'}><span>{p.label}</span><b>{p.planned.length}/{r.count}</b></Link></li>
              ))}
            </ol>
          </li>
        ))}
      </ul>
      <details className="panel" open={!rituals.length}><summary>Nouveau rituel</summary><RitualForm templates={templates} /></details>
    </div>
  )
}
