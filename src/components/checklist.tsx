'use client'

import { useOptimistic, useTransition } from 'react'
import { addItems, deleteItem, toggleItem } from '@/server/actions'
import type { TaskRow } from '@/server/service'
import { parseItems } from '@/lib/checklist'
import { ActionForm } from './form'
import { Icon } from './icons'

/** Articles à cocher un par un. En modification, on peut aussi en ajouter et en retirer. */
export function Checklist({ task, editing }: { task: TaskRow; editing: boolean }) {
  const [, start] = useTransition()
  const [items, change] = useOptimistic(task.items, (list, next: { id: string; done: boolean }) => list.map((i) => (i.id === next.id ? { ...i, done: next.done } : i)))
  const fromNotes = task.items.length ? [] : parseItems(task.notes)
  return (
    <div className="checklist">
      {items.length > 0 && (
        <ul className="plain">{items.map((i) => (
          <li key={i.id}>
            <label className={i.done ? 'done' : ''}>
              <input type="checkbox" checked={i.done} onChange={(e) => { const done = e.target.checked; start(async () => { change({ id: i.id, done }); await toggleItem(i.id, done) }) }} />
              <span>{i.title}</span>
            </label>
            {editing && <button type="button" className="button icon" aria-label={`Retirer ${i.title}`} onClick={() => start(async () => { await deleteItem(i.id) })}><Icon name="close" /></button>}
          </li>
        ))}</ul>
      )}
      {editing && (
        <>
          <ActionForm action={addItems} reset className="quick-line">
            <input type="hidden" name="id" value={task.id} />
            <input name="items" required maxLength={2000} aria-label="Articles à ajouter" placeholder="Ajouter à la liste : lait, 6 œufs, beurre" />
            <button className="button">Ajouter</button>
          </ActionForm>
          {fromNotes.length > 1 && (
            <ActionForm action={addItems}><input type="hidden" name="id" value={task.id} /><input type="hidden" name="items" value={task.notes} />
              <button className="link">Transformer les notes en liste à cocher ({fromNotes.length})</button></ActionForm>
          )}
        </>
      )}
    </div>
  )
}
