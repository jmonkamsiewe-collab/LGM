import type { Metadata } from 'next'
import { ActionForm, Field } from '@/components/form'
import { PEAKS } from '@/lib/planning'
import { saveRhythm } from '@/server/actions'
import { pageContext } from '@/server/page'
import { getRhythm } from '@/server/service'

export const metadata: Metadata = { title: 'Mon rythme' }

const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']

export default async function RhythmPage() {
  const { actor } = await pageContext()
  const { rhythm: r } = await getRhythm(actor)
  return (
    <div className="narrow">
      <header className="page-head"><div><h1>Mon rythme</h1><p className="muted">Tes journées sont organisées autour de ces repères. Ton assistant doit les respecter : un plan qui les dépasse est refusé.</p></div></header>
      <ActionForm action={saveRhythm} className="stack" done="C’est enregistré.">
        <div className="grid2">
          <Field label="Je peux m’y mettre à partir de"><input type="time" name="dayStart" required defaultValue={r.dayStart} /></Field>
          <Field label="Je m’arrête à"><input type="time" name="dayEnd" required defaultValue={r.dayEnd} /></Field>
        </div>
        <Field label="Je suis le plus en forme" hint="Les priorités longues y passent d’abord."><select name="peak" defaultValue={r.peak}>{Object.entries(PEAKS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></Field>
        <div className="grid2">
          <Field label="Pause à"><input type="time" name="breakStart" required defaultValue={r.breakStart} /></Field>
          <Field label="Durée de la pause"><select name="breakMinutes" defaultValue={r.breakMinutes}>{[[0, 'Aucune'], [30, '30 min'], [45, '45 min'], [60, '1 h'], [90, '1 h 30'], [120, '2 h']].map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
        </div>
        <div className="field"><span>Mes jours de travail</span>
          <div className="row">{DAYS.map((d, i) => <label key={d} className="check"><input type="checkbox" name="workDays" value={i + 1} defaultChecked={r.workDays.includes(i + 1)} />{d}</label>)}</div>
          <small>Pendant ces horaires, seules les tâches Pro sont placées. Laisse vide si tu n’en as pas.</small></div>
        <div className="grid2">
          <Field label="Travail de"><input type="time" name="workStart" required defaultValue={r.workStart} /></Field>
          <Field label="à"><input type="time" name="workEnd" required defaultValue={r.workEnd} /></Field>
        </div>
        <Field label="Remplissage des journées" hint="Le temps non rempli absorbe les imprévus, la fatigue et les enfants."><select name="fill" defaultValue={r.fill}>
          <option value="40">Léger : 40 % du temps libre</option><option value="60">Équilibré : 60 %</option><option value="75">Soutenu : 75 %</option></select></Field>
        <Field label="Marge entre deux choses"><select name="margin" defaultValue={r.margin}>{[5, 10, 15, 30].map((m) => <option key={m} value={m}>{m} min</option>)}</select></Field>
        <button className="button primary">Enregistrer mon rythme</button>
      </ActionForm>
    </div>
  )
}
