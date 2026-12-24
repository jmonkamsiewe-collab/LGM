'use client'

import { useOptimistic, useState, useTransition } from 'react'
import Link from 'next/link'
import { deleteWish, launchWish, saveWish, setWishDone, takeWish } from '@/server/actions'
import type { Member, Wish } from '@/server/service'
import { ActionForm, Field, ScopeField } from './form'
import { ScopeTag } from './scope'

export const KINDS = { buy: 'À acheter', gift: 'Idée cadeau', place: 'Lieu à découvrir', do: 'À faire' } as const

export function WishForm({ people, wish, onDone }: { people: Member[]; wish?: Wish; onDone?: () => void }) {
  return (
    <ActionForm action={saveWish} reset={!wish} onDone={onDone} className="stack" done={wish ? undefined : 'C’est noté.'}>
      {wish && <input type="hidden" name="id" value={wish.id} />}
      <Field label="Envie"><input name="title" required maxLength={200} defaultValue={wish?.title} placeholder="Un vélo pour Léo" /></Field>
      <div className="grid2">
        <Field label="Type"><select name="kind" defaultValue={wish?.kind ?? 'buy'}>{Object.entries(KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></Field>
        <Field label="Pour"><select name="forMemberId" defaultValue={wish?.forMemberId ?? ''}><option value="">Tout le foyer</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Lien"><input name="url" inputMode="url" maxLength={1000} defaultValue={wish?.url} placeholder="https://" /></Field>
        <Field label="Prix"><input name="price" maxLength={60} defaultValue={wish?.price} placeholder="environ 120 €" /></Field>
      </div>
      <Field label="Notes"><textarea name="notes" rows={2} maxLength={1000} defaultValue={wish?.notes} placeholder="Taille, couleur, occasion" /></Field>
      <div className="field"><span>Visible par</span><ScopeField value={wish?.scope} /><small>Pour une surprise, choisis Perso.</small></div>
      <button className="button primary">{wish ? 'Enregistrer' : 'Ajouter à la wishlist'}</button>
    </ActionForm>
  )
}

export function WishItem({ wish, people, me }: { wish: Wish; people: Member[]; me: string }) {
  const [, start] = useTransition()
  const [done, setDone] = useOptimistic(wish.done)
  const [open, setOpen] = useState(false)
  const name = (id: string | null) => people.find((p) => p.id === id)?.name
  const mine = wish.takenById === me
  return (
    <li className={`task scope-${wish.scope} ${done ? 'done' : ''}`}>
      <div className="task-line">
        <input type="checkbox" checked={done} aria-label={`C’est fait : ${wish.title}`}
          onChange={(e) => { const next = e.target.checked; start(async () => { setDone(next); await setWishDone(wish.id, next) }) }} />
        <button type="button" className="task-body" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="task-title">{wish.title}</span>
          <span className="task-meta">
            <ScopeTag scope={wish.scope} /><span>{KINDS[wish.kind]}</span>{wish.forMemberId && <span>Pour {name(wish.forMemberId)}</span>}{wish.price && <span>{wish.price}</span>}
            {wish.takenById && !done && <span className="taken">{mine ? 'Tu t’en occupes' : `${name(wish.takenById)} s’en occupe`}</span>}
          </span>
        </button>
        {wish.url && <a href={wish.url} target="_blank" rel="noreferrer">Voir</a>}
      </div>
      {!done && (wish.projectId ? <div className="launch"><Link className="button" href={`/projets/${wish.projectId}`}>Voir le projet</Link></div>
        : (!wish.takenById || mine) && <ActionForm action={launchWish} className="launch"><input type="hidden" name="id" value={wish.id} /><button className="button">Lancer le projet</button></ActionForm>)}
      {open && (
        <div className="task-edit">
          {wish.scope === 'family' && wish.forMemberId !== me && !done && (!wish.takenById || mine) && (
            <ActionForm action={takeWish}><input type="hidden" name="id" value={wish.id} /><input type="hidden" name="take" value={mine ? '0' : '1'} />
              <button className="button">{mine ? 'Je ne m’en occupe plus' : 'Je m’en occupe'}</button></ActionForm>
          )}
          <WishForm people={people} wish={wish} onDone={() => setOpen(false)} />
          <ActionForm action={deleteWish}><input type="hidden" name="id" value={wish.id} /><button className="link danger">Retirer de la wishlist</button></ActionForm>
        </div>
      )}
    </li>
  )
}
