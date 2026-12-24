import { saveRitual } from '@/server/actions'
import type { Ritual, TemplateOption } from '@/server/service'
import { ActionForm, Field, ScopeField } from './form'

export function RitualForm({ ritual, templates }: { ritual?: Ritual; templates: TemplateOption[] }) {
  return (
    <ActionForm action={saveRitual} className="stack">
      {ritual && <input type="hidden" name="id" value={ritual.id} />}
      <Field label="Nom"><input name="title" required maxLength={200} defaultValue={ritual?.title} placeholder="Week-end en famille" /></Field>
      <div className="grid2">
        <Field label="Combien de fois"><input type="number" name="count" min={1} max={7} defaultValue={ritual?.count ?? 1} required /></Field>
        <Field label="Par"><select name="unit" defaultValue={ritual?.unit ?? 'month'}><option value="week">semaine</option><option value="month">mois</option><option value="quarter">trimestre</option></select></Field>
        <Field label="Format"><select name="slot" defaultValue={ritual?.slot ?? 'weekend'}><option value="weekend">Un week-end</option><option value="day">Une journée (sam. ou dim.)</option><option value="evening">Une soirée (jeu. à sam.)</option></select></Field>
        <Field label="Préparatifs types"><select name="template" defaultValue={ritual?.template ?? 'voyage'}><option value="">Aucun</option>{templates.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></Field>
      </div>
      <Field label="Envies et contraintes" hint="Ton assistant s’en sert pour proposer des lieux."><textarea name="preferences" rows={3} maxLength={2000} defaultValue={ritual?.preferences} placeholder="Moins de 3 h de route, 300 € maximum, nature, avec piscine l’été" /></Field>
      <div className="field"><span>Visible par</span><ScopeField value={ritual?.scope} /></div>
      <button className="button primary">{ritual ? 'Enregistrer' : 'Créer le rituel'}</button>
    </ActionForm>
  )
}
