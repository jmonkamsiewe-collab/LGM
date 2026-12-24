import Link from 'next/link'
import { answerGap, snoozeGap } from '@/server/actions'
import type { Gap } from '@/server/proactive'
import type { Member } from '@/server/service'
import { ActionForm } from './form'

/** Les questions de l'app, trois à la fois pour rester légères. */
export function Gaps({ gaps, people }: { gaps: Gap[]; people: Member[] }) {
  if (!gaps.length) return null
  return (
    <section className="gaps">
      <h2>J’ai besoin de toi <span className="count">{gaps.length}</span></h2>
      <ul className="plain">
        {gaps.slice(0, 3).map((g) => (
          <li key={g.key}>
            <strong>{g.question}</strong>
            <div className="row">
              {g.href && <Link className="button" href={g.href}>{g.action}</Link>}
              {g.input && (
                <ActionForm action={answerGap} className="answer-gap">
                  <input type="hidden" name="key" value={g.key} />
                  {g.input === 'member'
                    ? <select name="value" required defaultValue="" aria-label={g.question}><option value="" disabled>Choisir</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                    : <input type={g.input} name="value" required maxLength={300} placeholder={g.placeholder} aria-label={g.question} />}
                  <button className="button">Valider</button>
                </ActionForm>
              )}
              <ActionForm action={snoozeGap}><input type="hidden" name="key" value={g.key} /><button className="link">Plus tard</button></ActionForm>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
