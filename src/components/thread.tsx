import Link from 'next/link'
import { askAssistant, deleteRequest } from '@/server/actions'
import { listGrants } from '@/server/oauth'
import { getChatUrl, listener, type Request } from '@/server/requests'
import type { Actor } from '@/server/service'
import { ActionForm } from './form'
import { AutoRefresh, OpenChat } from './requests'

const NUDGE = 'Traite maintenant mes demandes en attente dans Maisonnée (list_requests puis answer_request), sans créer de tâche programmée.'

/** Message à envoyer à la main : précis, pour que l'assistant ne parte pas lire tous les projets. */
function nudge(request: Request, project?: { id: string; title: string }) {
  if (!project) return NUDGE
  return `Dans Maisonnée, occupe-toi uniquement de mon projet « ${project.title} » (projectId ${project.id}), pas des autres.

Ma demande : ${request.text.slice(0, 1200)}

Lis-la avec list_requests et ce projectId : elle contient le projet en entier. Traite seulement la demande ${request.id}, puis réponds avec answer_request. Ne crée pas de tâche programmée.`
}

const isOld = (ms: number) => Date.now() - ms > 10 * 60_000

/** Échanges avec l'assistant, et de quoi le relancer à la main s'il n'est pas prévenu automatiquement. */
export async function Thread({ actor, requests, project }: { actor: Actor; requests: Request[]; project?: { id: string; title: string } }) {
  const [grants, watcher, chatUrl] = await Promise.all([listGrants(actor), listener(actor), getChatUrl(actor)])
  // Demande déjà transmise : inutile de proposer de la traiter à la main, sauf si la réponse tarde.
  const stuck = requests.findLast((r) => r.answer === null && (!r.deliveredAt || isOld(r.deliveredAt)))
  const message = stuck && nudge(stuck, project)
  return (
    <>
      {requests.length > 0 && (
        <ul className="thread">
          {requests.map((r) => (
            <li key={r.id}>
              {r.auto && <small>Point automatique</small>}
              <p className="said">{r.text.replace(/ \((project|event|ritual)Id [^)]*\)/g, '')}</p>
              {!project && r.projectId && <Link className="muted" href={`/projets/${r.projectId}`}>Voir le projet</Link>}
              {r.answer !== null ? <p className="answer">{r.answer}</p> : (
                <div className="state">
                  <span>{r.deliveredAt ? `Transmise à ${watcher ?? 'ton assistant'}, réponse en attente` : watcher ? `Envoi à ${watcher}` : 'En attente de ton assistant'}</span>
                  <ActionForm action={deleteRequest}><input type="hidden" name="id" value={r.id} /><button className="link">Annuler</button></ActionForm>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {requests.some((r) => r.answer === null) && <AutoRefresh />}
      {stuck && !grants.length && <p className="muted"><Link href="/assistant">Relie d’abord ton assistant</Link> pour qu’il puisse répondre.</p>}
      {message && grants.length > 0 && (chatUrl
        ? <OpenChat href={chatUrl} text={message} />
        : (
          <p className="row">
            <a className="button" href={`https://chatgpt.com/?q=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">Traiter dans ChatGPT</a>
            <a className="button" href={`https://claude.ai/new?q=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">Traiter dans Claude</a>
          </p>
        ))}
    </>
  )
}

/** Écrire à l'assistant au sujet d'un projet. */
export function ProjectComposer({ projectId, started }: { projectId: string; started: boolean }) {
  return (
    <ActionForm action={askAssistant} reset className="stack">
      <input type="hidden" name="projectId" value={projectId} />
      <textarea name="text" rows={2} required maxLength={4000} aria-label="Message à ton assistant"
        defaultValue={started ? undefined : 'Prépare le plan de ce projet avec moi.'} placeholder="Répondre, préciser ou demander un autre plan" />
      <button className="button">{started ? 'Répondre à mon assistant' : 'Préparer le plan avec mon assistant'}</button>
    </ActionForm>
  )
}
