/** Découpe un texte en articles : une ligne, une virgule ou un point-virgule par article, sans couper « 1,5 kg ». */
export function parseItems(text: string) {
  const seen = new Set<string>()
  return text.split(/\n|;|,(?!\d)/).map((s) => s.replace(/^\s*(?:[-*•–]|\[ ?\]|☐)\s*/, '').trim().replace(/\.$/, '').slice(0, 200))
    .filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()))
}

type Listed = { status: string; items: { done: boolean }[] }
/** Avancement compté à l'article près. */
export const progress = (tasks: Listed[]) => ({
  total: tasks.reduce((n, t) => n + (t.items.length || 1), 0),
  done: tasks.reduce((n, t) => n + (t.status === 'done' ? t.items.length || 1 : t.items.filter((i) => i.done).length), 0),
})
