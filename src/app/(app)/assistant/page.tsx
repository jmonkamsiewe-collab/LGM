import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { ActionForm, AskAssistant, Copyable, ScopeField } from '@/components/form'
import { Icon } from '@/components/icons'
import { AutoRefresh } from '@/components/requests'
import { addFact, askAssistant, deleteFact, deleteRequest, revokeGrant } from '@/server/actions'
import { baseUrl, listGrants } from '@/server/oauth'
import { pageContext } from '@/server/page'
import { listener, listRequests } from '@/server/requests'
import { listFacts } from '@/server/service'

export const metadata: Metadata = { title: 'Assistant' }

const WATCH = 'Abonne-toi à l’événement request.created de Maisonnée (MCP Events), pour être prévenu dès que j’écris. Ne crée pas de vérification programmée, par exemple toutes les heures : si tu ne peux pas t’abonner à cet événement, dis-le-moi. À chaque nouvelle demande, lis-la avec list_requests, traite-la avec les outils de Maisonnée, puis réponds avec answer_request. Je t’autorise à le faire sans me redemander, sauf pour supprimer. Commence par les demandes déjà en attente.'
const NUDGE = 'Traite maintenant mes demandes en attente dans Maisonnée, sans créer de tâche programmée.'

const ASKS = [
  ['Faire le point du matin', 'Fais-moi le point de la journée : ce qui est prévu, ce que je dois faire en priorité, et ce qu’il faut anticiper cette semaine.'],
  ['Préparer ma semaine', 'Prépare ma semaine : repère les journées trop chargées, les conflits et les tâches sans date, puis propose-moi un plan. Applique-le quand je l’ai validé.'],
  ['Raconter ma routine', 'Pose-moi des questions, quelques-unes à la fois, sur ma routine et celle de la famille (école, travail, sport, repas, contraintes), puis crée les événements récurrents et mémorise l’essentiel.'],
  ['Importer Google Agenda', 'Regarde mon Google Agenda sur les 60 prochains jours, compare avec Maisonnée et propose-moi les événements à y ajouter. Mets le professionnel en « work ». N’ajoute rien avant ma validation.'],
]

export default async function AssistantPage() {
  const { actor } = await pageContext()
  const [grants, facts, requests, watcher, head] = await Promise.all([listGrants(actor), listFacts(actor), listRequests(actor), listener(actor), headers()])
  const url = `${baseUrl(head)}/mcp`
  const connected = grants.length > 0
  const waiting = requests.some((r) => r.answer === null)
  const thread = requests.slice(-10)
  const day = (ms: number) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: actor.timezone }).format(ms)
  return (
    <div className="narrow">
      <header className="page-head"><div><h1>Assistant</h1><p className="muted">Écris ici, ton propre assistant agit dans Maisonnée et te répond sur cette page.</p></div></header>

      <section>
        {thread.length > 0 && (
          <ul className="thread">
            {thread.map((r) => (
              <li key={r.id}>
                <p className="said">{r.text.replace(/ \((project|event|ritual)Id [^)]*\)/g, '')}</p>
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
        {waiting && <AutoRefresh />}
        {waiting && connected && (
          <p className="row">
            <a className="button" href={`https://chatgpt.com/?q=${encodeURIComponent(NUDGE)}`} target="_blank" rel="noreferrer">Traiter dans ChatGPT</a>
            <a className="button" href={`https://claude.ai/new?q=${encodeURIComponent(NUDGE)}`} target="_blank" rel="noreferrer">Traiter dans Claude</a>
          </p>
        )}
        <ActionForm action={askAssistant} reset className="stack">
          <textarea name="text" rows={3} required maxLength={4000} aria-label="Ta demande" placeholder="Trouve-nous un week-end au calme en février et prépare la liste" />
          <button className="button primary">Envoyer à mon assistant</button>
        </ActionForm>
      </section>

      {connected && (
        <details className="panel" open={!watcher}>
          <summary>{watcher ? `${watcher} reçoit tes demandes automatiquement` : 'Recevoir les réponses automatiquement'}</summary>
          <p>À faire une seule fois, dans ChatGPT sur ordinateur (chatgpt.com) :</p>
          <ol>
            <li>Dans les réglages, ouvre le connecteur Maisonnée et actualise-le, pour qu’il découvre les demandes.</li>
            <li>Appuie sur ce bouton, vérifie que Maisonnée est activée dans la discussion, puis envoie le message déjà écrit.</li>
          </ol>
          <p><a className="button primary" href={`https://chatgpt.com/?q=${encodeURIComponent(WATCH)}`} target="_blank" rel="noreferrer">Activer dans ChatGPT</a></p>
          <p className="muted">Si le message n’apparaît pas, copie-le ici :</p>
          <Copyable text={WATCH} />
          <p className="muted">L’activation a réussi quand le titre de ce bloc devient « … reçoit tes demandes automatiquement ». Supprime alors toute vérification programmée créée avant dans ChatGPT, pour que tes demandes ne soient pas traitées deux fois.</p>
          <p className="muted">Garde cette discussion : c’est elle qui traite tes demandes. Selon ta formule, ChatGPT peut ne pas proposer cette surveillance ou te demander de valider une action. Avec Claude, crée plutôt une tâche planifiée avec la consigne « Traite mes demandes en attente dans Maisonnée. »</p>
        </details>
      )}

      <section>
        <h2>{connected ? 'Assistants reliés' : 'Relier mon assistant'}</h2>
        {connected && (
          <ul className="picks">
            {grants.map((g) => (
              <li key={g.id}><span><strong>{g.name}</strong><small>{g.lastUsedAt ? `Utilisé le ${day(g.lastUsedAt)}` : `Relié le ${day(g.createdAt)}`}</small></span>
                <ActionForm action={revokeGrant} confirm={`Couper l’accès de ${g.name} ?`}><input type="hidden" name="id" value={g.id} /><button className="link danger">Couper l’accès</button></ActionForm></li>
            ))}
          </ul>
        )}
        <details className="panel" open={!connected}>
          <summary>{connected ? 'Relier un autre assistant' : 'Comment faire'}</summary>
          <p>Adresse du connecteur :</p>
          <Copyable text={url} />
          <h3>Dans Claude</h3>
          <ol><li>Ouvre les réglages, puis Connecteurs.</li><li>Ajoute un connecteur personnalisé et colle l’adresse.</li><li>Connecte-toi à Maisonnée et autorise l’accès.</li></ol>
          <h3>Dans ChatGPT ou un autre assistant</h3>
          <p>Ajoute un serveur MCP personnalisé avec la même adresse et l’authentification OAuth. Selon l’assistant et la formule, l’écriture peut être limitée.</p>
          <p className="muted">L’assistant voit la même chose que toi : l’espace famille, ton perso et ton pro. Jamais le privé des autres.</p>
        </details>
      </section>

      <section>
        <h2>Demandes prêtes</h2>
        <div className="asks">{ASKS.map(([label, prompt]) => <AskAssistant key={label} label={label} prompt={prompt} />)}</div>
      </section>

      <section>
        <h2>Ce que l’assistant doit savoir</h2>
        <ul className="picks">
          {facts.map((f) => (
            <li key={f.id} className={`scope-${f.scope}`}><span>{f.text}</span>
              <ActionForm action={deleteFact}><input type="hidden" name="id" value={f.id} /><button className="link" aria-label={`Oublier : ${f.text}`}><Icon name="close" size={16} /></button></ActionForm></li>
          ))}
        </ul>
        <ActionForm action={addFact} reset className="stack">
          <input name="text" placeholder="Allergies, goûts, horaires, budget…" aria-label="À retenir" required maxLength={500} />
          <div className="row"><ScopeField /><button className="button primary">Retenir</button></div>
        </ActionForm>
      </section>
    </div>
  )
}
