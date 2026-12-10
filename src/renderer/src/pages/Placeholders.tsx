import { it } from '@shared/i18n/it'

interface PlaceholderProps {
  title: string
  description: string
}

function PlaceholderPage({ title, description }: PlaceholderProps): JSX.Element {
  return (
    <section className="mx-auto max-w-4xl">
      <h1 className="mb-4 text-3xl font-bold text-text-primary">{title}</h1>
      <p className="text-lg text-text-muted">{description}</p>
    </section>
  )
}

export function HomePage(): JSX.Element {
  return <PlaceholderPage title={it.nav.home} description={it.placeholders.home} />
}

export function SearchPage(): JSX.Element {
  return <PlaceholderPage title={it.nav.search} description={it.placeholders.search} />
}

export function LibraryPage(): JSX.Element {
  return <PlaceholderPage title={it.nav.library} description={it.placeholders.library} />
}

export function SettingsPage(): JSX.Element {
  return <PlaceholderPage title={it.nav.settings} description={it.placeholders.settings} />
}

export function PlayerOverlayPlaceholder(): JSX.Element {
  return <div className="min-h-screen bg-transparent" />
}
