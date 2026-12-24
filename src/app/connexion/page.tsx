import type { Metadata } from 'next'
import Link from 'next/link'
import { ActionForm, Field } from '@/components/form'
import { logIn } from '@/server/actions'

export const metadata: Metadata = { title: 'Connexion' }

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams
  return (
    <div className="gate">
      <p className="brand">Maisonnée</p>
      <h1>Connexion</h1>
      <ActionForm action={logIn} className="stack">
        <input type="hidden" name="next" value={next ?? '/'} />
        <Field label="E-mail"><input type="email" name="email" autoComplete="email" required /></Field>
        <Field label="Mot de passe"><input type="password" name="password" autoComplete="current-password" required /></Field>
        <button className="button primary">Se connecter</button>
      </ActionForm>
      <p>Pas encore de foyer ? <Link href="/inscription">En créer un</Link></p>
    </div>
  )
}
