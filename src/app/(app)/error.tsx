'use client'

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="empty">
      <h1>Cette page n’a pas pu s’afficher</h1>
      <p>Tes données ne sont pas touchées.</p>
      <button className="button primary" onClick={reset}>Réessayer</button>
    </div>
  )
}
