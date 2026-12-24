import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { ActionForm } from '@/components/form'
import { approveAssistant } from '@/server/actions'
import { currentActor } from '@/server/auth'
import { baseUrl, checkAuthRequest, OAuthError, type AuthRequest } from '@/server/oauth'

export const metadata: Metadata = { title: 'Relier un assistant' }

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  const query = new URLSearchParams(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]))
  const base = baseUrl(await headers())
  const request = await checkAuthRequest(Object.fromEntries(query) as AuthRequest, base).catch((error) => {
    if (error instanceof OAuthError) return error
    throw error
  })
  if (request instanceof OAuthError) return <div className="gate"><h1>Connexion impossible</h1><p>{request.message} Recommence depuis ton assistant.</p></div>

  const actor = await currentActor()
  if (!actor) redirect(`/connexion?next=${encodeURIComponent(`/oauth/authorize?${query}`)}`)
  const host = new URL(request.redirectUri).host
  return (
    <div className="gate">
      <p className="brand">Maisonnée</p>
      <h1>Relier « {request.client.name} » ?</h1>
      <p>Cet assistant agira en ton nom, {actor.name}. Il pourra lire, ajouter, modifier et supprimer :</p>
      <ul><li>l’agenda, les tâches et les rituels de la famille</li><li>ton espace perso et ton espace pro</li></ul>
      <p>Tu seras renvoyé vers <strong>{host}</strong>. N’accepte que si tu viens de lancer cette connexion depuis cette adresse.</p>
      <ActionForm action={approveAssistant}>
        <input type="hidden" name="query" value={query.toString()} />
        <div className="row"><button className="button primary" name="decision" value="allow">Autoriser</button><button className="button" name="decision" value="deny">Refuser</button></div>
      </ActionForm>
    </div>
  )
}
