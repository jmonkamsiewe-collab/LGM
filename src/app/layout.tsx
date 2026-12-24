import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/instrument-sans'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import './globals.css'

export const metadata: Metadata = {
  title: { default: 'Maisonnée', template: '%s · Maisonnée' },
  description: 'L’agenda, les tâches et les rituels du foyer.',
  appleWebApp: { capable: true, title: 'Maisonnée', statusBarStyle: 'default' },
}
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover',
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#eef1f4' }, { media: '(prefers-color-scheme: dark)', color: '#12171d' }],
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="fr"><body>{children}</body></html>
}
