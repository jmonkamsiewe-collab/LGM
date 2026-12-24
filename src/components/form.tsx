'use client'

import { useRef, useState, useTransition, type ComponentProps, type ReactNode } from 'react'
import type { Result } from '@/server/actions'

type Props = Omit<ComponentProps<'form'>, 'action'> & {
  action: (form: FormData) => Promise<Result>
  /** Vide les champs après réussite. */
  reset?: boolean
  confirm?: string
  onDone?: () => void
  /** Confirmation affichée après réussite, quand rien d'autre ne change à l'écran. */
  done?: string
}

/** Formulaire qui garde la saisie en cas d'erreur et affiche le message du serveur. */
export function ActionForm({ action, reset, confirm: question, onDone, done, children, ...props }: Props) {
  const [error, setError] = useState<string>()
  const [saved, setSaved] = useState(false)
  const [pending, start] = useTransition()
  const ref = useRef<HTMLFormElement>(null)
  return (
    <form
      ref={ref}
      {...props}
      onSubmit={(e) => {
        e.preventDefault()
        if (question && !window.confirm(question)) return
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter)
        setSaved(false)
        start(async () => {
          try {
            const result = await action(data)
            setError(result?.error)
            if (result?.error) return
            if (reset) ref.current?.reset()
            onDone?.()
            setSaved(true)
          } catch (err) {
            if (String((err as { digest?: string }).digest).startsWith('NEXT_REDIRECT')) throw err
            setError('La connexion a échoué. Vérifie le réseau et réessaie.')
          }
        })
      }}
    >
      <fieldset disabled={pending} className="bare">{children}</fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      {done && saved && !error && <p className="ok" role="status">{done}</p>}
    </form>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

export function ScopeField({ value = 'family', name = 'scope' }: { value?: string; name?: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label="Qui peut le voir">
      {[['family', 'Famille'], ['personal', 'Perso'], ['work', 'Pro']].map(([key, label]) => (
        <label key={key} className={`scope-${key}`}>
          <input type="radio" name={name} value={key} defaultChecked={key === value} /><span>{label}</span>
        </label>
      ))}
    </div>
  )
}

export function InviteLink({ action }: { action: () => Promise<Result> }) {
  const [link, setLink] = useState('')
  return link
    ? <Copyable text={link} note="Valable 7 jours, pour une seule personne." />
    : <ActionForm action={async () => { const r = await action(); if (r?.link) setLink(r.link); return r }}><button className="button">Créer un lien d’invitation</button></ActionForm>
}

export function Copyable({ text, note }: { text: string; note?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="copyable">
      <input readOnly value={text} aria-label="Texte à copier" onFocus={(e) => e.target.select()} />
      <button type="button" className="button" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>{copied ? 'Copié' : 'Copier'}</button>
      {note && <small>{note}</small>}
    </div>
  )
}

/** Demande prête à coller dans l'assistant personnel (Claude, ChatGPT…). */
export function AskAssistant({ prompt, label, connected }: { prompt: string; label: string; connected: boolean }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  if (!open) return <button type="button" className="button ask" onClick={() => setOpen(true)}>{label}</button>
  return (
    <div className="ask-panel">
      <p className="ask-prompt">{prompt}</p>
      {connected ? null : <p className="muted">Ton assistant n’est pas encore relié : <a href="/assistant">le connecter</a>.</p>}
      <div className="row">
        <button type="button" className="button primary" onClick={() => navigator.clipboard.writeText(prompt).then(() => setCopied(true), () => {})}>{copied ? 'Copié, colle-la dans ton assistant' : 'Copier la demande'}</button>
        <a className="button" href="https://claude.ai/new" target="_blank" rel="noreferrer">Ouvrir Claude</a>
        <a className="button" href="https://chatgpt.com/" target="_blank" rel="noreferrer">Ouvrir ChatGPT</a>
      </div>
    </div>
  )
}

export function Timezone() {
  return <input type="hidden" name="timezone" ref={(el) => { if (el) el.value = Intl.DateTimeFormat().resolvedOptions().timeZone }} />
}
