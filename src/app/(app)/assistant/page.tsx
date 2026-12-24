import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { ActionForm, AskAssistant, Copyable, ScopeField } from '@/components/form'
import { Icon } from '@/components/icons'
import { Position } from '@/components/position'
import { Thread } from '@/components/thread'
import { addFact, askAssistant, deleteFact, revokeGrant, saveChatUrl, setProactive } from '@/server/actions'
import { baseUrl, listGrants } from '@/server/oauth'
import { pageContext } from '@/server/page'
import { getPosition } from '@/server/context'
import { getProactive } from '@/server/proactive'
import { getChatUrl, listener, listRequests } from '@/server/requests'
import { listFacts } from '@/server/service'

export const metadata: Metadata = { title: 'Assistant' }

const WATCH = 'Abonne-toi à l’événement request.created de Maisonnée (MCP Events), pour être prévenu dès que j’écris. Ne crée pas de vérification programmée, par exemple toutes les heures : si tu ne peux pas t’abonner à cet événement, dis-le-moi. À chaque nouvelle demande, lis-la avec list_requests, traite-la avec les outils de Maisonnée, puis réponds avec answer_request. Je t’autorise à le faire sans me redemander, sauf pour supprimer. Commence par les demandes déjà en attente.'
const since = (at: number) => {
  const minutes = Math.round((Date.now() - at) / 60_000)
  return minutes < 2 ? 'à l’instant' : minutes < 60 ? `il y a ${minutes} min` : minutes < 1440 ? `il y a ${Math.round(minutes / 60)} h` : 'il y a plus d’un jour'
}

const ASKS = [
  ['Faire le point du matin', 'Fais-moi le point de la journée : ce qui est prévu, ce que je dois faire en priorité, et ce qu’il faut anticiper cette semaine.'],
  ['Préparer ma semaine', 'Prépare ma semaine : repère les journées trop chargées, les conflits et les tâches sans date, puis propose-moi un plan. Applique-le quand je l’ai validé.'],
  ['Raconter ma routine', 'Pose-moi des questions, quelques-unes à la fois, sur ma routine et celle de la famille (école, travail, sport, repas, contraintes), puis crée les événements récurrents et mémorise l’essentiel.'],
  ['Importer Google Agenda', 'Regarde mon Google Agenda sur les 60 prochains jours, compare avec Maisonnée et propose-moi les événements à y ajouter. Mets le professionnel en « work ». N’ajoute rien avant ma validation.'],
]

export default async function AssistantPage() {
  const { actor, household } = await pageContext()
  const [grants, facts, requests, watcher, chatUrl, proactive, position, head] = await Promise.all([listGrants(actor), listFacts(actor), listRequests(actor), listener(actor), getChatUrl(actor), getProactive(actor), getPosition(actor), headers()])
  const url = `${baseUrl(head)}/mcp`
  const connected = grants.length > 0
  const day = (ms: number) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: actor.timezone }).format(ms)
  return (
    <div className="narrow">
      <header className="page-head"><div><h1>Assistant</h1><p className="muted">Écris ici, ton propre assistant agit dans Maisonnée et te répond sur cette page.</p></div></header>

      <section>
        <Thread actor={actor} requests={requests.slice(-10)} />
        <ActionForm action={askAssistant} reset className="stack">
          <textarea name="text" rows={3} required maxLength={4000} aria-label="Ta demande" placeholder="Trouve-nous un week-end au calme en février et prépare la liste" />
          <ScopeField />
          <div className="row"><button className="button primary" name="mode" value="project">En faire un projet</button><button className="button" name="mode" value="ask">Juste demander</button></div>
          <small>Un projet s’ouvre tout de suite. Ton assistant propose les étapes, tu valides avant qu’elles soient ajoutées.</small>
        </ActionForm>
      </section>

      {connected && (
        <details className="panel" open={!watcher}>
          <summary>{watcher ? `${watcher} reçoit tes demandes automatiquement` : 'Recevoir les réponses automatiquement'}</summary>
          <p>À faire une seule fois, sur chatgpt.com :</p>
          <ol>
            <li>Dans les réglages, ouvre le connecteur Maisonnée et actualise-le.</li>
            <li>Ouvre « Dot » dans le menu de gauche. Une discussion ordinaire ne suffit pas.</li>
            <li>Envoie-lui ce message :</li>
          </ol>
          <Copyable text={WATCH} />
          <p><a className="button" href="https://chatgpt.com/" target="_blank" rel="noreferrer">Ouvrir ChatGPT</a></p>
          <p className="muted">C’est activé quand le titre de ce bloc devient « … reçoit tes demandes automatiquement ». Si Dot n’apparaît pas, ta formule ne le propose peut-être pas. Avec Claude, crée plutôt une tâche planifiée avec la consigne « Traite mes demandes en attente dans Maisonnée. »</p>
        </details>
      )}

      {watcher && (
        <ActionForm action={setProactive} className="panel">
          <input type="hidden" name="on" value={proactive ? '0' : '1'} />
          <p>{proactive ? `${watcher} prend les devants : une fois par jour au plus, il te pose ses questions sur ce qui n’avance pas.` : `${watcher} attend que tu lui écrives.`}</p>
          <button className="button">{proactive ? 'Ne plus me relancer' : 'Me relancer de lui-même'}</button>
        </ActionForm>
      )}
      {connected && (
        <details className="panel" open={!watcher && !chatUrl}>
          <summary>{chatUrl ? 'Conversation habituelle enregistrée' : 'Toujours utiliser la même conversation'}</summary>
          <p>Utile si ton assistant ne reçoit pas tes demandes automatiquement, par exemple avec ChatGPT gratuit.</p>
          <ol>
            <li>Dans un navigateur, ouvre chatgpt.com et la conversation à garder. Elle doit contenir au moins un message.</li>
            <li>Copie l’adresse affichée en haut, du type https://chatgpt.com/c/…</li>
            <li>Colle-la ici :</li>
          </ol>
          <ActionForm action={saveChatUrl} className="stack" done="C’est enregistré.">
            <input name="url" inputMode="url" maxLength={500} defaultValue={chatUrl} key={chatUrl} aria-label="Adresse de la conversation" placeholder="https://chatgpt.com/c/…" />
            <button className="button">Enregistrer</button>
          </ActionForm>
          <p className="muted">Pour revenir à une nouvelle conversation à chaque fois, vide le champ et enregistre.</p>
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
        <h2>Mon contexte</h2>
        <p className="muted">Joint à chacune de tes demandes, avec la date, les âges et <Link href="/rythme">ton rythme</Link>.</p>
        <p>{household.homeCity ? <>Vous habitez à <strong>{household.homeCity}</strong>. </> : 'La ville du foyer n’est pas renseignée. '}<Link href="/famille">Modifier</Link></p>
        <Position shared={position && since(position.at)} />
        <h3>À savoir sur nous</h3>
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
