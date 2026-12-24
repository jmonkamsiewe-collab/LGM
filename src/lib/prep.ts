import { addDays, diffDays } from './dates'

export type Step = { title: string; daysBefore: number }

/**
 * Date à laquelle faire une étape. S'il reste moins de temps que prévu, les étapes
 * sont resserrées plutôt qu'empilées sur aujourd'hui.
 */
export function dueDate(eventDate: string, daysBefore: number, today: string, longest: number) {
  if (daysBefore <= 0) return addDays(eventDate, -daysBefore)
  const lead = Math.max(0, diffDays(today, eventDate))
  // Les derniers jours gardent leur rythme ; seules les étapes lointaines sont rapprochées.
  const kept = longest <= lead ? longest : Math.min(7, Math.floor(lead / 2))
  const days = daysBefore <= kept
    ? daysBefore
    : Math.max(Math.min(1, lead), Math.round(kept + ((daysBefore - kept) * (lead - kept)) / (longest - kept)))
  return addDays(eventDate, -days)
}

type Template = { label: string; match: RegExp; steps: Step[]; young?: Step[] }
const s = (daysBefore: number, title: string): Step => ({ daysBefore, title })

export const TEMPLATES: Record<string, Template> = {
  voyage: {
    label: 'Voyage ou week-end',
    match: /voyage|week-?end|vacances|séjour|escapade|camping/i,
    steps: [
      s(28, 'Choisir la destination et fixer le budget'),
      s(21, 'Réserver l’hébergement'),
      s(21, 'Réserver le transport ou vérifier la voiture'),
      s(14, 'Vérifier les papiers d’identité'),
      s(10, 'Organiser la garde des animaux et l’arrosage des plantes'),
      s(7, 'Repérer et réserver deux ou trois activités'),
      s(4, 'Regarder la météo et faire la liste des valises'),
      s(3, 'Lancer les lessives'),
      s(2, 'Acheter ce qui manque : pharmacie, encas'),
      s(1, 'Boucler les valises et charger les appareils'),
      s(0, 'Avant de partir : poubelles, chauffage, fenêtres'),
      s(-1, 'Défaire les valises et relancer une lessive'),
    ],
    young: [
      s(5, 'Prévoir couches, change et repas des petits'),
      s(1, 'Préparer doudou, jeux de route et poussette'),
    ],
  },
  anniversaire: {
    label: 'Anniversaire ou fête',
    match: /anniversaire|fête|baptême|mariage/i,
    steps: [
      s(28, 'Fixer le lieu, le budget et la liste des invités'),
      s(21, 'Envoyer les invitations'),
      s(14, 'Choisir et commander le cadeau'),
      s(7, 'Relancer les invités sans réponse'),
      s(7, 'Commander le gâteau ou choisir la recette'),
      s(3, 'Acheter décoration, bougies et boissons'),
      s(1, 'Installer la décoration et emballer le cadeau'),
      s(-2, 'Envoyer les remerciements'),
    ],
  },
  repas: {
    label: 'Repas à la maison',
    match: /dîner|déjeuner|repas|invités|apéro|barbecue/i,
    steps: [
      s(7, 'Demander allergies et régimes aux invités'),
      s(4, 'Décider du menu'),
      s(2, 'Faire les courses'),
      s(1, 'Préparer ce qui peut l’être à l’avance'),
      s(0, 'Ranger, dresser la table, mettre au frais'),
    ],
  },
  activite: {
    label: 'Sport ou activité',
    match: /sport|piscine|foot|danse|judo|tennis|musique|cours|match|entraînement/i,
    steps: [s(1, 'Préparer le sac et la tenue')],
  },
  sante: {
    label: 'Rendez-vous médical',
    match: /médecin|dentiste|pédiatre|docteur|vaccin|ophtalmo|rdv médical|hôpital/i,
    steps: [
      s(3, 'Noter les questions à poser'),
      s(1, 'Réunir carte Vitale, ordonnances et carnet de santé'),
      s(-1, 'Envoyer la feuille de soins et passer à la pharmacie'),
    ],
  },
  reunion: {
    label: 'Réunion ou présentation',
    match: /réunion|présentation|comité|entretien|soutenance|client/i,
    steps: [
      s(5, 'Clarifier l’objectif et l’ordre du jour'),
      s(3, 'Préparer le support'),
      s(1, 'Relire, répéter, vérifier le lien ou la salle'),
      s(-1, 'Envoyer le compte rendu et les actions'),
    ],
  },
  deplacement: {
    label: 'Déplacement professionnel',
    match: /déplacement|séminaire|salon|conférence|formation/i,
    steps: [
      s(21, 'Faire valider et réserver transport et hôtel'),
      s(7, 'Organiser les trajets et la garde des enfants'),
      s(3, 'Préparer documents et rendez-vous sur place'),
      s(1, 'Faire la valise et charger les appareils'),
      s(-2, 'Saisir la note de frais'),
    ],
  },
  rentree: {
    label: 'Rentrée scolaire',
    match: /rentrée|école|crèche|collège/i,
    steps: [
      s(28, 'Vérifier inscriptions, cantine et garderie'),
      s(21, 'Acheter les fournitures'),
      s(14, 'Faire le point sur vêtements et chaussures'),
      s(7, 'Reprendre le rythme du coucher'),
      s(2, 'Étiqueter les affaires'),
      s(1, 'Préparer le cartable et les tenues'),
    ],
  },
}

export const guessTemplate = (title: string) =>
  Object.keys(TEMPLATES).find((key) => TEMPLATES[key].match.test(title)) ?? ''

/** `ages` : âges connus des enfants concernés ; ajoute les étapes « petits » avant 4 ans. */
export function templateSteps(key: string, ages: number[] = []): Step[] {
  const template = TEMPLATES[key]
  if (!template) return []
  const extra = ages.some((age) => age < 4) ? template.young ?? [] : []
  return [...template.steps, ...extra].sort((a, b) => b.daysBefore - a.daysBefore)
}

export const offsetLabel = (days: number) => (days === 0 ? 'Le jour même' : days > 0 ? `J-${days}` : `J+${-days}`)
