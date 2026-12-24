import Link from 'next/link'

export default function NotFound() {
  return <div className="gate"><h1>Introuvable</h1><p>Cet élément a été supprimé ou ne t’est pas partagé.</p><Link className="button primary" href="/">Revenir à aujourd’hui</Link></div>
}
