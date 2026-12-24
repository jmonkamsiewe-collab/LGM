import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { ActionForm, AskAssistant, Copyable, ScopeField } from '@/components/form'
import { Icon } from '@/components/icons'
import { addFact, deleteFact, revokeGrant } from '@/server/actions'
import { baseUrl, listGrants } from '@/server/oauth'
import { pageContext } from '@/server/page'
import { listFacts } from '@/server/service'

export const metadata: Metadata = { title: 'Assistant' }

const ASKS = [
  ['Faire le point du matin', 'Avec Maisonnée, fais-moi le point de la journée : ce qui est prévu, ce que je dois faire en priorité, et ce qu’il faut anticiper cette semaine.'],
  ['Préparer ma semaine', 'Avec Maisonnée, prépare ma semaine : repère les journées trop chargées, les conflits et les tâches sans date, puis propose-moi un plan. Applique-le quand je l’ai validé.'],
  ['Raconter ma routine', 'Avec Maisonnée, pose-moi des questions une par une sur ma routine et celle de la famille (école, travail, sport, repas, contraintes), puis crée les événements récurrents et mémorise l’essentiel.'],
  ['Importer Google Agenda', 'Regarde mon Google Agenda sur les 60 prochains jours, compare avec Maisonnée et propose-moi les événements à y ajouter. Mets le professionnel en « work ». N’ajoute rien avant ma validation.'],
]

export default async function AssistantPage() {
  const { actor } = await pageContext()
  const [grants, facts, head] = await Promise.all([listGrants(actor), listFacts(actor), headers()])
  const url = `${baseUrl(head)}/mcp`
  const connected = grants.length > 0
  const day = (ms: number) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: actor.timezone }).format(ms)
  return (
    <div className="narrow">
      <header className="page-head"><div><h1>Assistant</h1><p className="muted">Chacun relie son propre Claude, ChatGPT ou autre. L’assistant lit et complète Maisonnée à ta demande, avec ton abonnement.</p></div></header>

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
        <div className="asks">{ASKS.map(([label, prompt]) => <AskAssistant key={label} label={label} prompt={prompt} connected={connected} />)}</div>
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
