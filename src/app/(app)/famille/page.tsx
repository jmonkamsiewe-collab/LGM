import type { Metadata } from 'next'
import { ActionForm, Field, InviteLink } from '@/components/form'
import { Reminders } from '@/components/reminders'
import { Avatar } from '@/components/tasks'
import { offsetLabel } from '@/lib/prep'
import { addChild, deleteTemplate, editHousehold, editMember, invite, logOut } from '@/server/actions'
import { COLORS } from '@/server/auth'
import { pageContext } from '@/server/page'
import { getPrefs, publicKey } from '@/server/push'
import { listTemplates, type Member } from '@/server/service'

export const metadata: Metadata = { title: 'Foyer' }

function MemberFields({ member, color }: { member?: Member; color: string }) {
  return <>
    {member && <input type="hidden" name="id" value={member.id} />}
    <div className="grid2">
      <Field label="Prénom"><input name="name" required maxLength={60} defaultValue={member?.name} /></Field>
      <Field label="Année de naissance" hint="Adapte les préparatifs aux petits."><input type="number" name="birthYear" min={1900} max={2100} defaultValue={member?.birthYear ?? ''} /></Field>
    </div>
    <div className="colors" role="radiogroup" aria-label="Couleur">
      {[...new Set([color, ...COLORS])].map((c) => <label key={c} style={{ '--c': c } as React.CSSProperties}><input type="radio" name="color" value={c} defaultChecked={c === color} aria-label={`Couleur ${c}`} /><span /></label>)}
    </div>
  </>
}

export default async function FamilyPage() {
  const { actor, household, members } = await pageContext()
  const [prefs, vapid, templates] = await Promise.all([getPrefs(actor), publicKey(), listTemplates(actor)])
  return (
    <div className="narrow">
      <header className="page-head"><h1>{household.name}</h1><ActionForm action={logOut}><button className="button">Se déconnecter</button></ActionForm></header>
      <section>
        <h2>Mes rappels</h2>
        <Reminders prefs={prefs} vapid={vapid} />
      </section>
      <section>
        <h2>Membres</h2>
        {members.map((m) => (
          <details className="panel" key={m.id}>
            <summary><Avatar person={m} /> {m.name} <small>{m.kind === 'child' ? 'Enfant' : 'Adulte'}</small></summary>
            <ActionForm action={editMember} className="stack"><MemberFields member={m} color={m.color} /><button className="button primary">Enregistrer</button></ActionForm>
          </details>
        ))}
        <details className="panel"><summary>Ajouter un enfant</summary>
          <ActionForm action={addChild} reset className="stack"><MemberFields color={COLORS[members.length % COLORS.length]} /><button className="button primary">Ajouter</button></ActionForm>
        </details>
      </section>
      <section>
        <h2>Inviter un adulte</h2>
        <p className="muted">Il aura son compte, son espace privé, et partagera l’espace famille.</p>
        <InviteLink action={invite} />
      </section>
      <section>
        <h2>Nos modèles de préparatifs</h2>
        {!templates.length && <p className="muted">Aucun pour l’instant. Depuis un événement, « Gérer les étapes » permet de garder sa liste comme modèle.</p>}
        {templates.map((t) => (
          <details className="panel" key={t.id}>
            <summary>{t.name} <small>{t.steps.length} étape{t.steps.length > 1 ? 's' : ''}</small></summary>
            <ul className="picks">{t.steps.map((s) => <li key={s.title}><span>{s.title}</span> <em>{offsetLabel(s.daysBefore)}</em></li>)}</ul>
            <ActionForm action={deleteTemplate} confirm={`Supprimer le modèle « ${t.name} » ?`}><input type="hidden" name="id" value={t.id} /><button className="link danger">Supprimer le modèle</button></ActionForm>
          </details>
        ))}
      </section>
      <section>
        <h2>Réglages</h2>
        <ActionForm action={editHousehold} className="stack">
          <Field label="Nom du foyer"><input name="name" required maxLength={80} defaultValue={household.name} /></Field>
          <div className="grid2">
            <Field label="Ville" hint="Point de départ pour les idées de sorties."><input name="homeCity" maxLength={120} defaultValue={household.homeCity} /></Field>
            <Field label="Fuseau horaire"><input name="timezone" required defaultValue={household.timezone} /></Field>
          </div>
          <button className="button primary">Enregistrer</button>
        </ActionForm>
      </section>
    </div>
  )
}
