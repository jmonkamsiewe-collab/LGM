import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { ActionForm, Field, Timezone } from '@/components/form'
import { signUp } from '@/server/actions'
import { inviteHousehold } from '@/server/auth'

export const metadata: Metadata = { title: 'Créer un compte' }

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  await connection()
  const { invite } = await searchParams
  const household = invite ? await inviteHousehold(invite) : null
  if (invite && !household) {
    return <div className="gate"><h1>Invitation expirée</h1><p>Ce lien a expiré ou a déjà servi. Demande-en un nouveau depuis la page Foyer.</p><Link className="button" href="/connexion">Se connecter</Link></div>
  }
  return (
    <div className="gate">
      <p className="brand">Maisonnée</p>
      <h1>{household ? `Rejoindre ${household}` : 'Créer votre foyer'}</h1>
      <ActionForm action={signUp} className="stack">
        <Timezone />
        {household ? <input type="hidden" name="invite" value={invite} /> : <Field label="Nom du foyer"><input name="household" placeholder="Chez nous" maxLength={80} /></Field>}
        <Field label="Ton prénom"><input name="name" autoComplete="given-name" required maxLength={60} /></Field>
        <Field label="E-mail"><input type="email" name="email" autoComplete="email" required /></Field>
        <Field label="Mot de passe" hint="10 caractères minimum"><input type="password" name="password" autoComplete="new-password" minLength={10} required /></Field>
        {!household && process.env.SIGNUP_CODE && <Field label="Code d’inscription"><input name="code" required /></Field>}
        <button className="button primary">{household ? 'Rejoindre' : 'Créer le foyer'}</button>
      </ActionForm>
      <p>Déjà un compte ? <Link href="/connexion">Se connecter</Link></p>
    </div>
  )
}
